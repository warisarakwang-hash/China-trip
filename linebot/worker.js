// บอทเงิน (LINE) — Cloudflare Worker + D1
// จดรายรับรายจ่าย ตั้งบิลรายเดือน และเตือนตอนเช้าเมื่อมีบิลใกล้ถึงกำหนด
// Secrets (ตั้งใน Cloudflare เอง): LINE_CHANNEL_SECRET, LINE_CHANNEL_ACCESS_TOKEN
// Binding: DB (D1)

import { APP_HTML, JOIN_HTML } from './app.js';
import { readImage, clean as cleanOcr } from './ocr.js';
import { understand } from './ai.js';
import { FORECAST_SQL, enough, shortWarn, kvSet, kvGet, parseDay } from './forecast.js';
import { SETTINGS_SQL, getSettings, settingsCard, welcomeCard, analyze } from './settings.js';

const TZ_OFFSET = 7 * 3600 * 1000; // Asia/Bangkok
const REMIND_DAYS = 3;

const SCHEMA = [
  `CREATE TABLE IF NOT EXISTS users (id TEXT PRIMARY KEY, created INTEGER)`,
  `CREATE TABLE IF NOT EXISTS tx (id INTEGER PRIMARY KEY AUTOINCREMENT, user TEXT, ts INTEGER, date TEXT, kind TEXT, amt REAL, note TEXT, cat TEXT, bill INTEGER)`,
  `CREATE INDEX IF NOT EXISTS tx_user_date ON tx (user, date)`,
  `CREATE TABLE IF NOT EXISTS bills (id INTEGER PRIMARY KEY AUTOINCREMENT, user TEXT, name TEXT, amt REAL, day INTEGER, active INTEGER DEFAULT 1)`,
  `CREATE TABLE IF NOT EXISTS paid (bill INTEGER, ym TEXT, PRIMARY KEY (bill, ym))`,
  `CREATE TABLE IF NOT EXISTS kv (k TEXT PRIMARY KEY, v TEXT, exp INTEGER)`,
  `CREATE TABLE IF NOT EXISTS members (user TEXT PRIMARY KEY, hh TEXT, name TEXT, line INTEGER, created INTEGER)`,
  `CREATE TABLE IF NOT EXISTS debts (id INTEGER PRIMARY KEY AUTOINCREMENT, hh TEXT, name TEXT, bal REAL, start REAL, minpay REAL, day INTEGER, active INTEGER DEFAULT 1)`,
];
SCHEMA.push(`CREATE TABLE IF NOT EXISTS reminders (id INTEGER PRIMARY KEY AUTOINCREMENT, hh TEXT, user TEXT, date TEXT, day INTEGER, hour INTEGER, text TEXT, active INTEGER DEFAULT 1)`);
SCHEMA.push(SETTINGS_SQL, ...FORECAST_SQL);
const MIGRATE = [`ALTER TABLE tx ADD COLUMN debt INTEGER`, `ALTER TABLE tx ADD COLUMN ref TEXT`];
const M = `user IN (SELECT user FROM members WHERE hh=?)`;

const CATS = [
  ['กิน', ['ข้าว', 'อาหาร', 'กาแฟ', 'ชา', 'ขนม', 'ก๋วยเตี๋ยว', 'ส้มตำ', 'ยำ', 'หมูกระทะ', 'ชาบู', 'สุกี้', 'น้ำดื่ม', 'น้ำเปล่า', 'เซเว่น', '7-11', 'linemen', 'line man', 'ไลน์แมน', 'grabfood', 'แกร็บฟู้ด', 'shopeefood', 'ช้อปปี้ฟู้ด', 'robinhood', 'บุฟเฟ่', 'มื้อ', 'กับข้าว']],
  ['เดินทาง', ['น้ำมัน', 'bts', 'mrt', 'รถไฟฟ้า', 'รถเมล์', 'แท็กซี่', 'taxi', 'วิน', 'ทางด่วน', 'bolt', 'grab', 'แกร็บ', 'ค่ารถ', 'จอดรถ', 'ล้างรถ']],
  ['บ้าน', ['ค่าน้ำ', 'ค่าไฟ', 'เน็ต', 'ค่าเช่า', 'ผ่อนบ้าน', 'ของใช้', 'ทิชชู่', 'ผงซักฟอก', 'ส่วนกลาง']],
  ['สัตว์เลี้ยง', ['แมว', 'หมา', 'ทราย', 'อาหารแมว', 'อาหารหมา', 'สัตวแพทย์', 'วัคซีน']],
  ['สุขภาพ', ['ยา', 'หมอ', 'โรงพยาบาล', 'คลินิก', 'ทำฟัน', 'แว่น']],
  ['บันเทิง', ['หนัง', 'เกม', 'คอนเสิร์ต', 'เที่ยว', 'netflix', 'spotify', 'youtube']],
  ['หนี้/ผ่อน', ['หนี้', 'ผ่อน', 'บัตร', 'คืนเงิน', 'งวด']],
];

// ---------- helpers ----------
const bkk = (ms = Date.now()) => new Date(ms + TZ_OFFSET);
const ymd = (d) => d.toISOString().slice(0, 10);
const ym = (d) => d.toISOString().slice(0, 7);
const baht = (n) => '฿' + Number(n).toLocaleString('th-TH', { maximumFractionDigits: 2 });
const TH_M = ['ม.ค.', 'ก.พ.', 'มี.ค.', 'เม.ย.', 'พ.ค.', 'มิ.ย.', 'ก.ค.', 'ส.ค.', 'ก.ย.', 'ต.ค.', 'พ.ย.', 'ธ.ค.'];
const thDate = (s) => { const [, m, d] = s.split('-').map(Number); return d + ' ' + TH_M[m - 1]; };

export function guessCat(note) {
  const n = note.toLowerCase().replace(/\s+/g, '');
  for (const [cat, words] of CATS) if (words.some((w) => n.includes(w.replace(/\s+/g, '')))) return cat;
  return 'อื่นๆ';
}

const NUM = String.raw`([0-9][0-9,]*(?:\.[0-9]+)?)`;
const num = (s) => parseFloat(s.replace(/,/g, ''));
const clean = (s) => s.replace(/(บาท|฿)/g, ' ').replace(/\s+/g, ' ').trim();

// แปลงข้อความเป็นคำสั่ง
export function parse(text) {
  let t = clean(text.normalize('NFC')), tag = null;
  const h = t.match(/\s#(\S+)\s*$/);
  if (h) { tag = h[1]; t = t.slice(0, h.index).trim(); }
  const r = parse1(t);
  if (tag && r.cmd === 'add' && r.kind === 'out') r.cat = tag;
  return r;
}
function parse1(t) {
  const low = t.toLowerCase();
  if (/^(ช่วย|help|วิธีใช้|เมนู|\?)$/.test(low)) return { cmd: 'help' };
  if (/^(ตั้งค่า|ตั้งค่าเตือน|setting|settings)$/.test(low)) return { cmd: 'settings' };
  if (/^(เดือนนี้)?(เงิน)?พอ(ไหม|มั้ย|มั๊ย|ป่าว|ปะ)\??$/.test(low)) return { cmd: 'enough' };
  let mm;
  if ((mm = t.match(/^(?:เงินตอนนี้|ยอดเงิน|มีเงิน|เงินคงเหลือ|เงินที่มี)\s*([\d,]+(?:\.\d+)?)\s*(?:บาท)?$/))) return { cmd: 'setbal', amt: num(mm[1]) };
  if ((mm = t.match(/^งบ(?:ต่อ)?วันละ\s*([\d,]+)\s*(?:บาท)?$/))) return { cmd: 'budget', amt: num(mm[1]) };
  if (/^(ยกเลิกงบวันละ|ลบงบวันละ)$/.test(low)) return { cmd: 'budget', amt: 0 };
  if ((mm = t.match(/^(?:รายได้|รายรับ)(?:ไม่ประจำ)?(?:เฉลี่ย)?วันละ\s*([\d,]+)\s*(?:บาท)?$/))) return { cmd: 'extra', amt: num(mm[1]) };
  if (/^(ยกเลิกรายได้วันละ|ยกเลิกรายรับวันละ)$/.test(low)) return { cmd: 'extra', amt: null };
  if ((mm = t.match(/^(เงินเดือน)\s*([\d,]+(?:\.\d+)?)\s*(?:บาท)?\s*(?:เข้า)?\s*(?:ทุก)?วันที่\s*(\d{1,2})$/)) || (mm = t.match(/^(?:รายรับประจำ|รายได้ประจำ)\s+(.+?)\s+([\d,]+(?:\.\d+)?)\s*(?:บาท)?\s*(?:เข้า)?\s*(?:ทุก)?วันที่\s*(\d{1,2})$/))) return { cmd: 'addincome', name: mm[1], amt: num(mm[2]), day: Math.min(31, Math.max(1, +mm[3])) };
  if ((mm = t.match(/^ลบรายรับประจำ\s+(.+)$/))) return { cmd: 'delincome', name: mm[1] };
  if (/^(แผน|แผนจ่าย)$/.test(low)) return { cmd: 'plans' };
  if ((mm = t.match(/^ลบแผน\s*(\d+)$/))) return { cmd: 'delplan', n: +mm[1] };
  if ((mm = t.match(/^(?:แผน|แผนจ่าย|วางแผน)\s+(\S+(?:\s*(?:ม\.?ค\.?|ก\.?พ\.?|มี\.?ค\.?|เม\.?ย\.?|พ\.?ค\.?|มิ\.?ย\.?|ก\.?ค\.?|ส\.?ค\.?|ก\.?ย\.?|ต\.?ค\.?|พ\.?ย\.?|ธ\.?ค\.?))?)\s+(.+?)\s+(\+?)([\d,]+(?:\.\d+)?)\s*(?:บาท)?$/))) return { cmd: 'addplan', when: mm[1], name: mm[2], amt: num(mm[4]) * (mm[3] ? -1 : 1) };
  if ((mm = t.match(/^เลื่อน\s*(.+?)\s+(?:ไป|เป็น)\s*(?:วันที่\s*)?(.+)$/))) return { cmd: 'move', name: mm[1], when: mm[2] };
  if (/^ลบข้อมูลทั้งหมด$/.test(low)) return { cmd: 'wipeask' };
  if (/^ยืนยันลบข้อมูลทั้งหมด$/.test(low)) return { cmd: 'wipe' };
  if (/^(รีเซ็ตลิงก์|รีเซ็ตลิงค์|เปลี่ยนลิงก์)$/.test(low)) return { cmd: 'relink' };
  if (/^(นโยบาย|ความเป็นส่วนตัว|privacy|ข้อมูลของฉัน)$/.test(low)) return { cmd: 'privacy' };
  if (/^(แอป|แอพ|แดชบอร์ด|dashboard|app)$/.test(low)) return { cmd: 'app' };
  if (/^(ปิด|หยุด)(การ)?เตือน(ทั้งหมด)?$/.test(low)) return { cmd: 'mute', on: 0 };
  if (/^เปิด(การ)?เตือน(ทั้งหมด)?$/.test(low)) return { cmd: 'mute', on: 1 };
  if (/^(เริ่ม|เริ่มต้น|start|สวัสดี|หวัดดี)$/.test(low)) return { cmd: 'welcome' };
  if (/^ตั้งค่าเสร็จแล้ว$/.test(low)) return { cmd: 'setdone' };
  if (/^(วิเคราะห์|วิเคราะห์การใช้เงิน|สรุปสัปดาห์|วิเคราะห์\s*สัปดาห์)$/.test(low)) return { cmd: 'analyze', days: 7 };
  if (/^(วิเคราะห์\s*เดือน|สรุปวิเคราะห์เดือน)$/.test(low)) return { cmd: 'analyze', days: 30 };
  if (/^(วันนี้|today)$/.test(low)) return { cmd: 'today' };
  if (/^(สรุป|เดือนนี้|summary)$/.test(low)) return { cmd: 'summary' };
  if (/^(บิล|bills?)$/.test(low)) return { cmd: 'bills' };
  if (/^(ลบ|ลบล่าสุด|undo|ยกเลิก)$/.test(low)) return { cmd: 'undo' };
  if (/^(จด|บันทึก)$/.test(low)) return { cmd: 'howlog' };
  if (/^(ตั้งบิล|เพิ่มบิล)$/.test(low)) return { cmd: 'howbill' };
  if (/^(รายการ|ล่าสุด|list)$/.test(low)) return { cmd: 'list' };
  let m;
  if (/^(หนี้|debts?)$/.test(low)) return { cmd: 'debts' };
  if (/^(เตือน|การเตือน|reminders?)$/.test(low)) return { cmd: 'reminders' };
  if (/^เตือนจด(ตอนเย็น)?\s*(เปิด|ปิด)$/.test(low)) return { cmd: 'nudge', on: /เปิด$/.test(low) };
  if ((m = t.match(/^ลบเตือน\s*([0-9]+)$/))) return { cmd: 'delrem', n: +m[1] };
  if ((m = t.match(/^เตือน\s*(.+)$/))) return parseReminder(m[1]);
  if ((m = t.match(/^(?:ชื่อ|เปลี่ยนชื่อ)\s+(.{1,20})$/))) return { cmd: 'rename', name: m[1].trim() };
  if (/^(เชิญ|invite|ชวน)$/.test(low)) return { cmd: 'invite' };
  if (/^(สมาชิก|บ้าน)$/.test(low)) return { cmd: 'members' };
  if (/^(ตั้งหนี้|เพิ่มหนี้)$/.test(low)) return { cmd: 'howdebt' };
  if ((m = t.match(/^ลบบิล\s+(.+)$/))) return { cmd: 'delbill', name: m[1].trim() };
  if ((m = t.match(/^ลบหนี้\s+(.+)$/))) return { cmd: 'deldebt', name: m[1].trim() };
  if ((m = t.match(new RegExp(`^จ่ายหนี้\\s+(.+?)\\s+${NUM}$`)))) return { cmd: 'paydebt', name: m[1].trim(), amt: num(m[2]) };
  if ((m = t.match(new RegExp(`^หนี้\\s+(.+?)\\s+${NUM}(?:\\s+ขั้นต่ำ\\s*${NUM})?(?:\\s*(?:ทุก)?\\s*(?:วันที่|วัน|ที่)\\s*([0-9]{1,2}))?$`)))) {
    const day = m[4] ? +m[4] : null;
    if (day !== null && (day < 1 || day > 31)) return { cmd: 'error', msg: 'วันที่ต้องอยู่ระหว่าง 1–31' };
    return { cmd: 'adddebt', name: m[1].trim(), bal: num(m[2]), minpay: m[3] ? num(m[3]) : 0, day };
  }
  if ((m = t.match(new RegExp(`^บิล\\s+(.+?)\\s+${NUM}\\s*(?:ทุก)?\\s*(?:วันที่|วัน|ที่)\\s*([0-9]{1,2})$`)))) {
    const day = +m[3];
    if (day < 1 || day > 31) return { cmd: 'error', msg: 'วันที่ต้องอยู่ระหว่าง 1–31' };
    return { cmd: 'addbill', name: m[1].trim(), amt: num(m[2]), day };
  }
  if ((m = t.match(/^จ่าย(?:แล้ว)?\s+(.+)$/)) && !/[0-9]/.test(m[1])) return { cmd: 'paybill', name: m[1].trim() };
  // รายรับ: +3000 เงินเดือน / รับ 3000 / รายได้ 3000 วิ่งรถ
  if ((m = t.match(new RegExp(`^(?:\\+|รับ|รายรับ|รายได้|ได้)\\s*${NUM}\\s*(.*)$`)))) return { cmd: 'add', kind: 'in', amt: num(m[1]), note: m[2].trim() || 'รายรับ', cat: 'รายรับ' };
  if ((m = t.match(new RegExp(`^(?:รายรับ|รายได้|รับ)\\s+(.+?)\\s+${NUM}$`)))) return { cmd: 'add', kind: 'in', amt: num(m[2]), note: m[1].trim(), cat: 'รายรับ' };
  // รายจ่าย: ข้าว 55 / 55 ข้าว / -55 ข้าว
  if ((m = t.match(new RegExp(`^(.+?)\\s*${NUM}$`))) && !/^[-+]?$/.test(m[1].trim())) return expense(m[2], m[1]);
  if ((m = t.match(new RegExp(`^-?\\s*${NUM}\\s*(.*)$`)))) return expense(m[1], m[2]);
  return { cmd: 'unknown' };
}
const TH_MON = ['ม.ค.', 'ก.พ.', 'มี.ค.', 'เม.ย.', 'พ.ค.', 'มิ.ย.', 'ก.ค.', 'ส.ค.', 'ก.ย.', 'ต.ค.', 'พ.ย.', 'ธ.ค.'];
export function parseReminder(src, now = bkk()) {
  let t = ' ' + src.trim() + ' ', hour = 9, date = null, day = null;
  let m;
  if ((m = t.match(/\s([0-2]?[0-9])[:.]([0-5][0-9])\s*(น\.?)?\s/))) { hour = +m[1]; t = t.replace(m[0], ' '); }
  else if ((m = t.match(/\s(?:ตอน)?(บ่าย|เย็น)?\s*([0-9]{1,2})\s*โมง(?:เช้า|เย็น)?\s/))) { hour = +m[2] + (m[1] && +m[2] < 12 ? 12 : 0); t = t.replace(m[0], ' '); }
  else if ((m = t.match(/\s(ตอนเช้า|เช้า)\s/))) { hour = 8; t = t.replace(m[0], ' '); }
  else if ((m = t.match(/\s(ตอนเย็น|เย็น)\s/))) { hour = 18; t = t.replace(m[0], ' '); }
  else if ((m = t.match(/\s(ตอนกลางคืน|คืนนี้|ก่อนนอน)\s/))) { hour = 21; t = t.replace(m[0], ' '); }
  const today = new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), now.getUTCDate()));
  const add = (n) => ymd(new Date(today.getTime() + n * 864e5));
  if ((m = t.match(/\sทุก\s*(?:วันที่|ที่)\s*([0-9]{1,2})\s/))) { day = +m[1]; t = t.replace(m[0], ' '); }
  else if ((m = t.match(/\s(วันนี้)\s/))) { date = add(0); t = t.replace(m[0], ' '); }
  else if ((m = t.match(/\s(พรุ่งนี้)\s/))) { date = add(1); t = t.replace(m[0], ' '); }
  else if ((m = t.match(/\s(มะรืน(?:นี้)?)\s/))) { date = add(2); t = t.replace(m[0], ' '); }
  else if ((m = t.match(/\s(?:อีก\s*)([0-9]{1,3})\s*วัน\s/))) { date = add(+m[1]); t = t.replace(m[0], ' '); }
  else if ((m = t.match(/\s([0-9]{1,2})\/([0-9]{1,2})(?:\/([0-9]{2,4}))?\s/))) {
    let y = m[3] ? +m[3] : now.getUTCFullYear(); if (y > 2400) y -= 543; if (y < 100) y += y > 50 ? 1957 : 2000;
    date = ymd(new Date(Date.UTC(y, +m[2] - 1, +m[1]))); if (!m[3] && date < add(0)) date = ymd(new Date(Date.UTC(y + 1, +m[2] - 1, +m[1]))); t = t.replace(m[0], ' ');
  } else if ((m = t.match(new RegExp('\\s(?:วันที่\\s*)?([0-9]{1,2})\\s*(' + TH_MON.map((x) => x.replace(/\./g, '\\.?')).join('|') + ')\\s')))) {
    const mi = TH_MON.findIndex((x) => new RegExp('^' + x.replace(/\./g, '\\.?') + '$').test(m[2]));
    let y = now.getUTCFullYear(); date = ymd(new Date(Date.UTC(y, mi, +m[1]))); if (date < add(0)) date = ymd(new Date(Date.UTC(y + 1, mi, +m[1]))); t = t.replace(m[0], ' ');
  } else if ((m = t.match(/\s(?:วันที่)\s*([0-9]{1,2})\s/))) {
    const d = +m[1]; let dt = new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), d)); if (ymd(dt) < add(0)) dt = new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth() + 1, d));
    date = ymd(dt); t = t.replace(m[0], ' ');
  }
  const text = t.replace(/\s+/g, ' ').trim();
  if (!text) return { cmd: 'error', msg: 'เตือนเรื่องอะไรดี ลองพิมพ์ เช่น "เตือน พรุ่งนี้ 9:00 จ่ายพี่ไบร์ท 2000"' };
  if (hour > 23) return { cmd: 'error', msg: 'เวลาไม่ถูกต้อง' };
  if (!date && !day) date = add(hour <= now.getUTCHours() ? 1 : 0);
  if (day !== null && (day < 1 || day > 31)) return { cmd: 'error', msg: 'วันที่ต้องอยู่ระหว่าง 1–31' };
  return { cmd: 'addrem', text, date, day, hour };
}
function expense(a, note) {
  note = note.replace(/^[-–]\s*/, '').trim();
  note = note || 'รายจ่าย';
  return { cmd: 'add', kind: 'out', amt: num(a), note, cat: guessCat(note) };
}

const HELP = [
  'วิธีใช้บอทเงิน 💸',
  '',
  '• จดรายจ่าย: ข้าว 55',
  '• จดรายรับ: +3000 เงินเดือน',
  '• ระบุหมวดเอง: ของขวัญ 300 #ให้คนอื่น',
  '• ดูวันนี้: วันนี้',
  '• สรุปเดือนนี้: สรุป',
  '• ลบรายการล่าสุด: ลบ',
  '• 10 รายการล่าสุด: รายการ',
  '• ส่งรูปสลิป/ใบเสร็จ/บิล 📷 บอทอ่านและบันทึกให้ (กดแก้ได้)',
  '• พิมพ์แบบพูดธรรมดาก็ได้ เช่น "เมื่อเช้าโอนให้พี่ไบร์ทไปครึ่งนึง" 🤖',
  '',
  'เงินพอไหม 💰',
  '• บอกเงินที่มี: เงินตอนนี้ 3500',
  '• ตั้งรายรับประจำ: เงินเดือน 25000 วันที่ 25',
  '• ตั้งงบ: งบวันละ 300',
  '• รายได้ไม่ประจำ: รายได้วันละ 2500',
  '• ดูว่าพอไหม: พอไหม',
  '• แผนจ่ายครั้งเดียว: แผน 27/12 วัคซีนแมว 700',
  '• เลื่อนจ่าย: เลื่อน ค่าเน็ต ไป 10/1',
  '• เปิดแดชบอร์ด: แอป',
  '• วิเคราะห์การใช้เงิน: วิเคราะห์ (หรือ วิเคราะห์ เดือน)',
  '',
  'บิลรายเดือน',
  '• ตั้งบิล: บิล ค่าเน็ต 590 วันที่ 5',
  '• จ่ายแล้ว: จ่าย ค่าเน็ต',
  '• ดูบิล: บิล',
  '• ลบบิล: ลบบิล ค่าเน็ต',
  '',
  'หนี้',
  '• เพิ่มหนี้: หนี้ บัตร UOB 55000 ขั้นต่ำ 2000 วันที่ 5',
  '• จ่ายหนี้: จ่ายหนี้ บัตร UOB 2000',
  '• ดูหนี้: หนี้',
  '',
  'ใช้ด้วยกันทั้งบ้าน',
  '• ชวนคนในบ้าน: เชิญ',
  '• ดูสมาชิก: สมาชิก',
  '• ตั้งชื่อตัวเอง: ชื่อ กวาง',
  '',
  'การเตือน',
  '• เตือน พรุ่งนี้ 9:00 จ่ายพี่ไบร์ท 2000',
  '• เตือน ทุกวันที่ 5 จ่ายค่าเน็ต',
  '• ตั้งเวลาเตือนบิล/เตือนจด/สรุป: ตั้งค่า',
  '• ดู/ลบการเตือน: เตือน',
  '',
  'ทุกเช้า 7 โมง บอทจะเตือนบิลและหนี้ที่ถึงกำหนดภายใน 3 วัน',
  '',
  'ความเป็นส่วนตัว 🔒',
  '• อ่านนโยบาย: ความเป็นส่วนตัว',
  '• เปลี่ยนลิงก์แอป: รีเซ็ตลิงก์',
  '• ลบทุกอย่าง: ลบข้อมูลทั้งหมด',
].join('\n');

// ---------- cards ----------
const C = { ink: '#10233F', muted: '#6B7A90', out: '#2D6FD6', in: '#1E9E7A', line: '#E3EAF3' };
const kv = (k, v) => ({ type: 'box', layout: 'horizontal', contents: [
  { type: 'text', text: k, size: 'sm', color: C.muted, flex: 2 },
  { type: 'text', text: v, size: 'sm', color: C.ink, align: 'end', flex: 5, wrap: true }] });
export function txCard(t, todayOut, opt = {}) {
  const isIn = t.kind === 'in', col = isIn ? C.in : C.out;
  const d = bkk(t.ts);
  const when = `${d.getUTCDate()} ${TH_M[d.getUTCMonth()]} ${d.getUTCFullYear() + 543} ${String(d.getUTCHours()).padStart(2, '0')}:${String(d.getUTCMinutes()).padStart(2, '0')}`;
  return { type: 'flex', altText: `จดแล้ว ${isIn ? 'รับ' : 'จ่าย'} ${baht(t.amt)} ${t.note}`, contents: {
    type: 'bubble', size: 'kilo',
    body: { type: 'box', layout: 'vertical', spacing: 'md', paddingAll: '18px', contents: [
      { type: 'box', layout: 'horizontal', alignItems: 'center', contents: [
        { type: 'text', text: opt.title || '✅ จดแล้ว', weight: 'bold', color: C.in, size: 'md', flex: 1 },
        { type: 'box', layout: 'vertical', backgroundColor: col, cornerRadius: '12px', paddingStart: '10px', paddingEnd: '10px', paddingTop: '3px', paddingBottom: '3px', flex: 0,
          contents: [{ type: 'text', text: isIn ? 'รายรับ' : 'รายจ่าย', color: '#FFFFFF', size: 'xs', weight: 'bold' }] }] },
      { type: 'box', layout: 'horizontal', contents: [
        { type: 'text', text: t.note, weight: 'bold', size: 'lg', color: C.ink, wrap: true, flex: 3 },
        { type: 'text', text: baht(t.amt), weight: 'bold', size: 'lg', color: col, align: 'end', flex: 2 }] },
      { type: 'separator', color: C.line },
      kv('หมวด', t.cat), kv('วันที่', when),
      ...(todayOut != null ? [kv('วันนี้ใช้ไป', baht(todayOut))] : []),
      ...(opt.warn ? [{ type: 'text', text: opt.warn, size: 'xs', color: '#B4540A', wrap: true }] : []) ] },
    footer: opt.edit ? { type: 'box', layout: 'vertical', spacing: 'sm', paddingAll: '10px', contents: [
      { type: 'box', layout: 'horizontal', spacing: 'sm', contents: [
        { type: 'button', style: 'secondary', height: 'sm', action: { type: 'postback', label: '✏️ แก้ยอด', data: 'edit=amt:' + t.id, displayText: 'แก้ยอด' } },
        { type: 'button', style: 'secondary', height: 'sm', action: { type: 'postback', label: '✏️ แก้ชื่อ', data: 'edit=note:' + t.id, displayText: 'แก้ชื่อ' } }] },
      { type: 'box', layout: 'horizontal', spacing: 'sm', contents: [
        { type: 'button', style: 'secondary', height: 'sm', action: { type: 'postback', label: isIn ? '↔ เป็นรายจ่าย' : '↔ เป็นรายรับ', data: 'flip=' + t.id, displayText: isIn ? 'เปลี่ยนเป็นรายจ่าย' : 'เปลี่ยนเป็นรายรับ' } },
        { type: 'button', style: 'secondary', height: 'sm', action: { type: 'postback', label: '🗑 ลบ', data: 'del=' + t.id, displayText: 'ลบ ' + t.note + ' ' + t.amt } }] }] }
    : { type: 'box', layout: 'horizontal', paddingAll: '10px', contents: [
      { type: 'button', style: 'secondary', height: 'sm', action: { type: 'postback', label: '🗑 ลบรายการนี้', data: 'del=' + t.id, displayText: 'ลบ ' + t.note + ' ' + t.amt } }] } },
    ...(opt.edit && !isIn ? { quickReply: { items: ['กิน', 'เดินทาง', 'บ้าน', 'สัตว์เลี้ยง', 'สุขภาพ', 'บันเทิง', 'ช้อปปิ้ง', 'หนี้/ผ่อน', 'อื่นๆ'].filter((c) => c !== t.cat).map((c) => ({ type: 'action', action: { type: 'postback', label: 'หมวด' + c, data: 'cat=' + t.id + ':' + c, displayText: 'เปลี่ยนหมวดเป็น ' + c } })) } } : {}) };
}

// ---------- data ----------
async function ensure(env) {
  if (env.__ready) return;
  await env.DB.batch(SCHEMA.map((s) => env.DB.prepare(s)));
  for (const q of MIGRATE) { try { await env.DB.prepare(q).run(); } catch (e) { /* มีคอลัมน์แล้ว */ } }
  env.__ready = true;
}
const all = async (env, sql, ...a) => (await env.DB.prepare(sql).bind(...a).all()).results || [];
const run = (env, sql, ...a) => env.DB.prepare(sql).bind(...a).run();

export async function member(env, user, name) {
  await ensure(env);
  let [m] = await all(env, `SELECT * FROM members WHERE user=?`, user);
  if (!m) {
    await run(env, `INSERT OR IGNORE INTO members (user, hh, name, line, created) VALUES (?,?,?,?,?)`, user, user, name || 'ฉัน', user.startsWith('w_') ? 0 : 1, Date.now());
    [m] = await all(env, `SELECT * FROM members WHERE user=?`, user);
  }
  return m;
}
const membersOf = (env, hh) => all(env, `SELECT user, name, line FROM members WHERE hh=? ORDER BY created`, hh);
const findBy = (rows, name) => { const n = name.replace(/\s+/g, '').toLowerCase(); const k = (r) => r.name.replace(/\s+/g, '').toLowerCase(); return rows.find((r) => k(r) === n) || rows.find((r) => k(r).includes(n)); };

export async function debtStatus(env, hh, now = bkk()) {
  const debts = await all(env, `SELECT * FROM debts WHERE hh=? AND active=1 ORDER BY bal DESC`, hh);
  const k = ym(now), today = Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), now.getUTCDate());
  const out = [];
  for (const d of debts) {
    const [p] = await all(env, `SELECT COALESCE(SUM(amt),0) s FROM tx WHERE debt=? AND substr(date,1,7)=?`, d.id, k);
    const due = d.day ? dueDate(d, now) : null;
    out.push({ ...d, paidMonth: p.s, done: !d.minpay || p.s >= d.minpay, due: due && ymd(due), left: due ? Math.round((due - today) / 864e5) : null,
      months: d.minpay > 0 ? Math.ceil(d.bal / d.minpay) : null });
  }
  return out;
}

async function findBill(env, hh, name) { return findBy(await all(env, `SELECT * FROM bills WHERE user=? AND active=1`, hh), name); }
async function findDebt(env, hh, name) { return findBy(await all(env, `SELECT * FROM debts WHERE hh=? AND active=1`, hh), name); }

function dueDate(bill, now) { // วันครบกำหนดของเดือนนี้
  const y = now.getUTCFullYear(), m = now.getUTCMonth();
  const last = new Date(Date.UTC(y, m + 1, 0)).getUTCDate();
  return new Date(Date.UTC(y, m, Math.min(bill.day, last)));
}

export async function billStatus(env, user, now = bkk()) {
  const bills = await all(env, `SELECT * FROM bills WHERE user=? AND active=1 ORDER BY day`, user);
  const k = ym(now), today = Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), now.getUTCDate());
  const paid = new Set((await all(env, `SELECT bill FROM paid WHERE ym=? AND bill IN (SELECT id FROM bills WHERE user=?)`, k, user)).map((r) => r.bill));
  return bills.map((b) => { const d = dueDate(b, now); return { ...b, due: ymd(d), left: Math.round((d - today) / 864e5), paid: paid.has(b.id) }; });
}
const whenText = (left) => left === 0 ? 'วันนี้' : left === 1 ? 'พรุ่งนี้' : left > 0 ? `อีก ${left} วัน` : `เลยมา ${-left} วัน`;

// ---------- commands ----------
export async function handle(env, user, text, now = bkk(), name, opt = {}) {
  const me = await member(env, user, name), hh = me.hh;
  const c = parse(text);
  const date = ymd(now);
  const many = (await membersOf(env, hh)).length > 1;
  const nm = async (u) => { if (!many) return ''; const [m] = await all(env, `SELECT name FROM members WHERE user=?`, u); return m ? ` (${m.name})` : ''; };
  switch (c.cmd) {
    case 'help': return HELP;
    case 'welcome': return [welcomeCard(me.name)];
    case 'app': return { app: true };
    case 'mute': {
      await getSettings(env, all, run, hh);
      await run(env, `UPDATE settings SET bill_on=?, nudge_on=?, report_on=? WHERE user=?`, c.on, c.on, c.on, hh);
      if (!c.on) await run(env, `UPDATE reminders SET active=0 WHERE hh=?`, hh);
      return c.on ? '🔔 เปิดเตือนบิล/หนี้ เตือนจด และสรุปรายสัปดาห์แล้ว (ปรับเวลาได้ที่ "ตั้งค่า")' : '🔕 ปิดการเตือนทั้งหมดแล้ว บอทจะไม่ทักเอง แต่ยังพิมพ์ถามหรือจดได้ตามปกติ\nจะเปิดใหม่พิมพ์ "เปิดเตือน"';
    }
    case 'enough': return await enough(env, all, M, hh, now);
    case 'setbal': {
      await kvSet(env, run, 'bal:' + hh, JSON.stringify({ amt: c.amt, ts: Date.now() }));
      return `✅ บันทึกเงินที่มีตอนนี้ ${baht(c.amt)}\nต่อจากนี้รายการที่จดจะบวก/ลบจากยอดนี้ให้เอง\n\nพิมพ์ "พอไหม" ดูว่าใช้ได้วันละเท่าไร`;
    }
    case 'budget': {
      await kvSet(env, run, 'daily:' + hh, c.amt);
      return c.amt ? `👍 ตั้งงบใช้จ่ายทั่วไปวันละ ${baht(c.amt)} (ไม่รวมบิล/หนี้)` : 'ยกเลิกงบวันละแล้ว บอทจะใช้ค่าเฉลี่ยจากที่จดแทน';
    }
    case 'extra': {
      if (c.amt === null) { await run(env, `DELETE FROM kv WHERE k=?`, 'extra:' + hh); return 'ยกเลิกแล้ว บอทจะใช้รายรับไม่ประจำเฉลี่ยจากที่จดแทน'; }
      await kvSet(env, run, 'extra:' + hh, c.amt);
      return `👍 คาดรายรับไม่ประจำ (เช่น ขับรถ ขายของ) วันละ ${baht(c.amt)}\nบอทจะเทียบกับที่ได้จริงให้ใน "พอไหม"`;
    }
    case 'addincome': {
      const [ex] = await all(env, `SELECT id FROM incomes WHERE hh=? AND active=1 AND name=?`, hh, c.name);
      if (ex) await run(env, `UPDATE incomes SET amt=?, day=? WHERE id=?`, c.amt, c.day, ex.id);
      else await run(env, `INSERT INTO incomes (hh, name, amt, day) VALUES (?,?,?,?)`, hh, c.name, c.amt, c.day);
      return `💵 ตั้งรายรับประจำ: ${c.name} ${baht(c.amt)} ทุกวันที่ ${c.day}\n\nพิมพ์ "พอไหม" ดูว่าใช้ได้วันละเท่าไร` + ((await all(env, `SELECT 1 FROM kv WHERE k=?`, 'bal:' + hh)).length ? '' : '\nแต่บอกเงินที่มีตอนนี้ก่อน เช่น "เงินตอนนี้ 3500"');
    }
    case 'delincome': {
      const r = findBy(await all(env, `SELECT * FROM incomes WHERE hh=? AND active=1`, hh), c.name);
      if (!r) return 'ไม่เจอรายรับประจำชื่อนี้';
      await run(env, `UPDATE incomes SET active=0 WHERE id=?`, r.id);
      return `🗑️ ลบรายรับประจำ "${r.name}" แล้ว`;
    }
    case 'wipeask': return hh === user
      ? '⚠️ ลบข้อมูลทั้งหมดของบ้านนี้\nรายการ บิล หนี้ การเตือน และสมาชิกที่ชวนมา จะถูกลบถาวร กู้คืนไม่ได้\n\nถ้าแน่ใจ พิมพ์: ยืนยันลบข้อมูลทั้งหมด'
      : '⚠️ ลบข้อมูลของคุณ\nรายการที่คุณจด และการเป็นสมาชิกบ้านนี้ จะถูกลบถาวร (ข้อมูลของคนอื่นในบ้านยังอยู่)\n\nถ้าแน่ใจ พิมพ์: ยืนยันลบข้อมูลทั้งหมด';
    case 'wipe': {
      if (hh === user) {
        await run(env, `DELETE FROM tx WHERE ${M}`, hh);
        await run(env, `DELETE FROM paid WHERE bill IN (SELECT id FROM bills WHERE user=?)`, hh);
        for (const q of ['DELETE FROM plans WHERE hh=?', 'DELETE FROM bills WHERE user=?', 'DELETE FROM debts WHERE hh=?', 'DELETE FROM reminders WHERE hh=?', 'DELETE FROM settings WHERE user=?', 'DELETE FROM incomes WHERE hh=?', 'DELETE FROM members WHERE hh=?']) await run(env, q, hh);
        for (const k of ['bal:', 'daily:', 'extra:', 'move:', 'nudge:', 'lv:', 'lv:join:']) await run(env, `DELETE FROM kv WHERE k=?`, k + hh);
        return '🗑️ ลบข้อมูลทั้งหมดแล้ว\nลิงก์แอปและลิงก์ชวนเดิมใช้ไม่ได้อีก ถ้าจะเริ่มใหม่พิมพ์ "เริ่ม" ได้เลย';
      }
      await run(env, `DELETE FROM tx WHERE user=?`, user);
      await run(env, `DELETE FROM members WHERE user=?`, user);
      return '🗑️ ลบข้อมูลของคุณแล้ว และออกจากบ้านเดิมแล้ว';
    }
    case 'relink': {
      await kvSet(env, run, 'lv:' + user, crypto.getRandomValues(new Uint32Array(1))[0].toString(36));
      if (hh === user) await kvSet(env, run, 'lv:join:' + hh, crypto.getRandomValues(new Uint32Array(1))[0].toString(36));
      return { app: true, note: '🔒 เปลี่ยนลิงก์แล้ว ลิงก์เก่าที่เคยส่งหรือบันทึกไว้จะเปิดไม่ได้' + (hh === user ? ' (รวมลิงก์ชวน ถ้าจะชวนใครใหม่ พิมพ์ "เชิญ")' : '') };
    }
    case 'privacy': return { privacy: true };
    case 'addplan': {
      const d = parseDay(c.when, now);
      if (!d) return 'ไม่เข้าใจวันที่ ลองแบบนี้: แผน 27/12 วัคซีนแมว 700';
      await run(env, `INSERT INTO plans (hh, name, amt, date) VALUES (?,?,?,?)`, hh, c.name, c.amt, d);
      return `🗓️ ใส่แผนแล้ว: ${thDate(d)} ${c.name} ${c.amt < 0 ? 'รับ ' + baht(-c.amt) : baht(c.amt)}\nพิมพ์ "พอไหม" ดูผลกับเงินที่มี`;
    }
    case 'plans': {
      const ps = await all(env, `SELECT * FROM plans WHERE hh=? AND active=1 AND date>=? ORDER BY date, id`, hh, date);
      if (!ps.length) return '🗓️ ยังไม่มีแผนจ่ายครั้งเดียว\nเพิ่มแบบนี้: แผน 27/12 วัคซีนแมว 700\nเงินที่จะได้รับ ใส่ + เช่น: แผน 28/12 เบิกค่าเดินทาง +1171';
      return ['🗓️ แผนจ่าย/รับครั้งเดียว', '', ...ps.slice(0, 40).map((p, i) => `${i + 1}. ${thDate(p.date)} ${p.name} ${p.amt < 0 ? '+' + baht(-p.amt) : baht(p.amt)}`), ...(ps.length > 40 ? [`…และอีก ${ps.length - 40} รายการ`] : []), '', 'ลบพิมพ์ "ลบแผน 1"'].join('\n');
    }
    case 'delplan': {
      const ps = await all(env, `SELECT * FROM plans WHERE hh=? AND active=1 AND date>=? ORDER BY date, id`, hh, date);
      const p = ps[c.n - 1];
      if (!p) return 'ไม่เจอแผนลำดับนี้ พิมพ์ "แผน" เพื่อดูรายการ';
      await run(env, `UPDATE plans SET active=0 WHERE id=?`, p.id);
      return `🗑️ ลบแผน "${p.name}" แล้ว`;
    }
    case 'move': {
      const d = parseDay(c.when, now);
      if (!d) return 'ไม่เข้าใจวันที่ ลองแบบนี้: เลื่อน ค่าเน็ต ไป 10/1';
      const b = await findBill(env, hh, c.name), dbt = b ? null : await findDebt(env, hh, c.name);
      const inc = b || dbt ? null : findBy(await all(env, `SELECT * FROM incomes WHERE hh=? AND active=1`, hh), c.name);
      const it = b || dbt || inc;
      if (!it) return `ไม่เจอบิล หนี้ หรือรายรับชื่อ "${c.name}"`;
      // เลื่อนงวดที่ยังไม่จ่ายงวดถัดไป (เดือนนี้ถ้ายังไม่จ่าย ไม่งั้นเดือนหน้า)
      const st = b ? (await billStatus(env, hh, now)).find((x) => x.id === b.id) : null;
      const nx = new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth() + 1, 1));
      const k = b && st.paid ? ym(nx) : (inc && it.day < now.getUTCDate() ? ym(nx) : ym(now));
      const mv = JSON.parse((await kvGet(env, all, 'move:' + hh)) || '{}');
      mv[(b ? 'b' : dbt ? 'd' : 'i') + it.id + '|' + k] = d;
      await kvSet(env, run, 'move:' + hh, JSON.stringify(mv));
      return `📆 เลื่อน "${it.name}" งวด ${thDate(k + '-01').split(' ')[1]} ไปวันที่ ${thDate(d)} แล้ว\nพิมพ์ "พอไหม" ดูผล`;
    }
    case 'settings': { const st = await getSettings(env, all, run, hh); return [settingsCard(st)]; }
    case 'setdone': {
      const st = await getSettings(env, all, run, hh); await run(env, `UPDATE settings SET onboarded=1 WHERE user=?`, hh);
      const h2 = (h) => String(h).padStart(2, '0') + ':00';
      return ['✅ ตั้งค่าเรียบร้อย', '', `🧾 เตือนบิล/หนี้: ${st.bill_on ? h2(st.bill_hour) : 'ปิด'}`, `✍️ เตือนจด: ${st.nudge_on ? h2(st.nudge_hour) : 'ปิด'}`, `📊 สรุปวิเคราะห์: ${st.report_on ? 'วันอาทิตย์ ' + h2(st.report_hour) : 'ปิด'}`, '', 'เริ่มจดรายการแรกได้เลย เช่น "ข้าว 55"', 'เปลี่ยนทีหลังพิมพ์ "ตั้งค่า"'].join('\n');
    }
    case 'analyze': return await analyze(env, all, M, hh, now, { days: c.days, label: c.days === 7 ? '7 วันที่ผ่านมา' : '30 วันที่ผ่านมา' });
    case 'howlog': return '✍️ พิมพ์ชื่อรายการตามด้วยยอดได้เลย\n\nรายจ่าย: ข้าว 55\nรายรับ: +3000 เงินเดือน\nระบุหมวดเอง: ของขวัญ 300 #ให้คนอื่น';
    case 'howbill': return '🧾 ตั้งบิลรายเดือน พิมพ์แบบนี้\n\nบิล ค่าเน็ต 590 วันที่ 5\n\nบอทจะเตือนตอน 7 โมงเช้าเมื่อใกล้ถึงวัน จ่ายแล้วพิมพ์ "จ่าย ค่าเน็ต"';
    case 'list': {
      const rows = await all(env, `SELECT * FROM tx WHERE ${M} ORDER BY id DESC LIMIT 10`, hh);
      if (!rows.length) return 'ยังไม่มีรายการ ลองพิมพ์ "ข้าว 55"';
      const out = ['🧾 10 รายการล่าสุด'];
      for (const r of rows) out.push(`${thDate(r.date)}  ${r.kind === 'in' ? '＋' : '－'}${baht(r.amt)}  ${r.note}${await nm(r.user)}`);
      return out.join('\n');
    }
    case 'error': return c.msg;
    case 'unknown': {
      const li = await kvGet(env, all, 'lastimg:' + user);
      const v = text.trim();
      if (li && v.length <= 40 && !/\d/.test(v)) {
        const a = JSON.parse(li);
        const [t] = a.exp > Date.now() ? await all(env, `SELECT * FROM tx WHERE id=? AND ${M}`, a.id, hh) : [];
        if (t) { await run(env, `UPDATE tx SET note=?, cat=? WHERE id=?`, v, t.kind === 'in' ? t.cat : guessCat(v) === 'อื่นๆ' ? t.cat : guessCat(v), t.id); const [u] = await all(env, `SELECT * FROM tx WHERE id=?`, t.id); return txCard(u, null, { title: '✏️ ตั้งชื่อรายการจากรูปแล้ว', edit: true }); }
      }
      if (!opt.noAI) {
        const bl = await all(env, `SELECT name, amt, day FROM bills WHERE user=? AND active=1`, hh);
        const dl = await all(env, `SELECT name, bal, minpay FROM debts WHERE hh=? AND active=1 AND bal>0`, hh);
        const r = await understand(env, all, run, hh, text, { date, bills: bl.slice(0, 40).map((b) => `${b.name} ${b.amt} (day ${b.day})`).join('; '), debts: dl.slice(0, 40).map((d) => `${d.name} ${d.bal}${d.minpay ? ' min ' + d.minpay : ''}`).join('; ') });
        if (r && r.cmd) {
          const c2 = parse(r.cmd);
          const blocked = ['unknown', 'error', 'undo', 'wipe', 'wipeask', 'relink', 'delbill', 'deldebt', 'delrem', 'delplan', 'delincome'];
          if (!blocked.includes(c2.cmd)) {
            const out = await handle(env, user, r.cmd, now, name, { noAI: true });
            const note = `🤖 เข้าใจว่า "${r.cmd}"` + (r.reply ? '\n' + r.reply : '') + '\nถ้าไม่ใช่ กดลบหรือพิมพ์ใหม่ได้';
            if (out && typeof out === 'object' && !Array.isArray(out) && (out.app || out.invite || out.privacy)) return out;
            return typeof out === 'string' ? note + '\n\n' + out : [note, ...(Array.isArray(out) ? out : [out])];
          }
        }
        if (r && r.reply) return r.reply;
      }
      return 'ไม่เข้าใจข้อความนี้ 🙏 ลองพิมพ์ เช่น "ข้าว 55" หรือพิมพ์ "ช่วย" เพื่อดูวิธีใช้';
    }
    case 'add': {
      if (!(c.amt > 0)) return 'จำนวนเงินต้องมากกว่า 0';
      const ts = now.getTime() - TZ_OFFSET;
      await run(env, `INSERT INTO tx (user, ts, date, kind, amt, note, cat) VALUES (?,?,?,?,?,?,?)`, user, ts, date, c.kind, c.amt, c.note, c.cat);
      const [t] = await all(env, `SELECT * FROM tx WHERE user=? ORDER BY id DESC LIMIT 1`, user);
      const [s] = await all(env, `SELECT COALESCE(SUM(CASE WHEN kind='out' THEN amt END),0) o FROM tx WHERE ${M} AND date=?`, hh, date);
      return txCard(t, s.o);
    }
    case 'undo': {
      const [last] = await all(env, `SELECT * FROM tx WHERE user=? ORDER BY id DESC LIMIT 1`, user);
      if (!last) return 'ยังไม่มีรายการให้ลบ';
      await undoTx(env, last);
      return `🗑️ ลบแล้ว: ${last.kind === 'in' ? 'รับ' : 'จ่าย'} ${baht(last.amt)} · ${last.note} (${thDate(last.date)})`;
    }
    case 'today': {
      const rows = await all(env, `SELECT * FROM tx WHERE ${M} AND date=? ORDER BY id`, hh, date);
      const o = rows.filter((r) => r.kind === 'out').reduce((a, r) => a + r.amt, 0), i = rows.filter((r) => r.kind === 'in').reduce((a, r) => a + r.amt, 0);
      const due = await dueSoon(env, hh, now);
      const lines = [`📅 วันนี้ ${thDate(date)}`];
      if (!rows.length) lines.push('ยังไม่มีรายการ');
      for (const r of rows) lines.push(`${r.kind === 'in' ? '＋' : '－'} ${baht(r.amt)} ${r.note}${await nm(r.user)}`);
      lines.push(`รวมจ่าย ${baht(o)}` + (i ? ` · รับ ${baht(i)}` : ''));
      if (due.length) lines.push('', '⏰ ต้องจ่ายเร็ว ๆ นี้', ...due.map((b) => `• ${b.name} ${baht(b.amt)} · ${whenText(b.left)}`));
      return lines.join('\n');
    }
    case 'summary': {
      const k = ym(now);
      const rows = await all(env, `SELECT kind, cat, SUM(amt) s FROM tx WHERE ${M} AND substr(date,1,7)=? GROUP BY kind, cat ORDER BY s DESC`, hh, k);
      const out = rows.filter((r) => r.kind === 'out'), inn = rows.filter((r) => r.kind === 'in');
      const O = out.reduce((a, r) => a + r.s, 0), I = inn.reduce((a, r) => a + r.s, 0);
      const bills = await billStatus(env, hh, now), left = bills.filter((b) => !b.paid), debts = await debtStatus(env, hh, now);
      const lines = [`📊 สรุป ${TH_M[now.getUTCMonth()]} ${now.getUTCFullYear() + 543}`, `รับ ${baht(I)} · จ่าย ${baht(O)}`, `คงเหลือ ${baht(I - O)}`];
      if (out.length) lines.push('', 'จ่ายตามหมวด', ...out.map((r) => `• ${r.cat} ${baht(r.s)} (${Math.round((r.s / O) * 100)}%)`));
      if (bills.length) lines.push('', `บิลเดือนนี้ จ่ายแล้ว ${bills.length - left.length}/${bills.length}` + (left.length ? ` · ยังเหลือ ${baht(left.reduce((a, b) => a + b.amt, 0))}` : ' ✅'));
      if (debts.length) lines.push(`หนี้คงเหลือ ${baht(debts.reduce((a, d) => a + d.bal, 0))} (${debts.length} ก้อน)`);
      return lines.join('\n');
    }
    case 'bills': {
      const bills = await billStatus(env, hh, now);
      if (!bills.length) return 'ยังไม่มีบิล ลองพิมพ์ "บิล ค่าเน็ต 590 วันที่ 5"';
      return ['🧾 บิลรายเดือน', ...bills.map((b) => `${b.paid ? '✅' : '⬜'} ${b.name} ${baht(b.amt)} · วันที่ ${b.day}` + (b.paid ? '' : ` (${whenText(b.left)})`))].join('\n');
    }
    case 'addbill': {
      const old = await findBill(env, hh, c.name);
      if (old && old.name === c.name) { await run(env, `UPDATE bills SET amt=?, day=? WHERE id=?`, c.amt, c.day, old.id); return `✏️ แก้บิล ${c.name} เป็น ${baht(c.amt)} วันที่ ${c.day}`; }
      await run(env, `INSERT INTO bills (user, name, amt, day) VALUES (?,?,?,?)`, hh, c.name, c.amt, c.day);
      const passed = c.day < now.getUTCDate();
      if (passed) { const [nb] = await all(env, `SELECT id FROM bills WHERE user=? ORDER BY id DESC LIMIT 1`, hh); await run(env, `INSERT OR IGNORE INTO paid (bill, ym) VALUES (?, ?)`, nb.id, ym(now)); }
      return `🧾 ตั้งบิลแล้ว: ${c.name} ${baht(c.amt)} ทุกวันที่ ${c.day}` + (passed ? '\nเดือนนี้เลยวันแล้ว เริ่มเตือนเดือนหน้า' : '') + `\nจ่ายแล้วพิมพ์ "จ่าย ${c.name}"`;
    }
    case 'paybill': {
      const b = await findBill(env, hh, c.name);
      if (b) return payBill(env, user, b, now);
      const d = await findDebt(env, hh, c.name);
      if (d && d.minpay) return payDebt(env, user, d, d.minpay, now);
      return `ไม่เจอบิล "${c.name}" พิมพ์ "บิล" เพื่อดูรายการ`;
    }
    case 'delbill': {
      const b = await findBill(env, hh, c.name);
      if (!b) return `ไม่เจอบิล "${c.name}"`;
      await run(env, `UPDATE bills SET active=0 WHERE id=?`, b.id);
      return `🗑️ ลบบิล ${b.name} แล้ว`;
    }
    case 'howdebt': return '💳 เพิ่มหนี้ พิมพ์แบบนี้\n\nหนี้ บัตร UOB 55000 ขั้นต่ำ 2000 วันที่ 5\n(ขั้นต่ำกับวันที่ไม่ใส่ก็ได้)\n\nจ่ายแล้วพิมพ์\nจ่ายหนี้ บัตร UOB 2000\nดูทั้งหมดพิมพ์ "หนี้"';
    case 'adddebt': {
      const old = await findDebt(env, hh, c.name);
      if (old && old.name === c.name) {
        await run(env, `UPDATE debts SET bal=?, minpay=?, day=? WHERE id=?`, c.bal, c.minpay || old.minpay, c.day || old.day, old.id);
        return `✏️ แก้หนี้ ${c.name} เป็นคงเหลือ ${baht(c.bal)}`;
      }
      await run(env, `INSERT INTO debts (hh, name, bal, start, minpay, day) VALUES (?,?,?,?,?,?)`, hh, c.name, c.bal, c.bal, c.minpay, c.day);
      return `💳 เพิ่มหนี้แล้ว: ${c.name} ${baht(c.bal)}` + (c.minpay ? `\nขั้นต่ำ ${baht(c.minpay)}` : '') + (c.day ? ` ทุกวันที่ ${c.day}` : '') + (c.minpay ? `\nถ้าจ่ายขั้นต่ำ จะหมดในประมาณ ${Math.ceil(c.bal / c.minpay)} เดือน` : '') + `\n\nจ่ายแล้วพิมพ์ "จ่ายหนี้ ${c.name} ${c.minpay || 1000}"`;
    }
    case 'paydebt': {
      const d = await findDebt(env, hh, c.name);
      if (!d) return `ไม่เจอหนี้ "${c.name}" พิมพ์ "หนี้" เพื่อดูรายการ`;
      return payDebt(env, user, d, c.amt, now);
    }
    case 'deldebt': {
      const d = await findDebt(env, hh, c.name);
      if (!d) return `ไม่เจอหนี้ "${c.name}"`;
      await run(env, `UPDATE debts SET active=0 WHERE id=?`, d.id);
      return `🗑️ ลบหนี้ ${d.name} แล้ว`;
    }
    case 'debts': {
      const ds = await debtStatus(env, hh, now);
      if (!ds.length) return 'ยังไม่มีหนี้ในระบบ 🎉\nเพิ่มได้ เช่น "หนี้ บัตร UOB 55000 ขั้นต่ำ 2000 วันที่ 5"';
      const tot = ds.reduce((a, d) => a + d.bal, 0), st = ds.reduce((a, d) => a + Math.max(d.start, d.bal), 0);
      return ['💳 หนี้คงเหลือ ' + baht(tot) + (st > tot ? ` (จ่ายไปแล้ว ${Math.round((1 - tot / st) * 100)}%)` : ''), '',
        ...ds.map((d) => `${!d.minpay ? '•' : d.done ? '✅' : '⬜'} ${d.name} ${baht(d.bal)}` + (d.minpay ? ` · ขั้นต่ำ ${baht(d.minpay)}` : '') + (d.day ? ` · วันที่ ${d.day}` : '') + (d.months ? ` · อีก ~${d.months} เดือน` : ''))].join('\n');
    }
    case 'invite': {
      return { invite: true };
    }
    case 'addrem': {
      await run(env, `INSERT INTO reminders (hh, user, date, day, hour, text) VALUES (?,?,?,?,?,?)`, hh, user, c.date, c.day, c.hour, c.text);
      const when = c.day ? `ทุกวันที่ ${c.day}` : (c.date === date ? 'วันนี้' : thDate(c.date) + (c.date.slice(0, 4) !== date.slice(0, 4) ? ' ' + (+c.date.slice(0, 4) + 543) : ''));
      return `⏰ ตั้งเตือนแล้ว: ${c.text}\n${when} เวลา ${String(c.hour).padStart(2, '0')}:00\n\nดูการเตือนทั้งหมดพิมพ์ "เตือน"`;
    }
    case 'reminders': {
      const rs = await all(env, `SELECT * FROM reminders WHERE hh=? AND active=1 AND (day IS NOT NULL OR date>=?) ORDER BY COALESCE(date,'9999'), day, hour`, hh, date);
      const st = await getSettings(env, all, run, hh), h2 = (h) => String(h).padStart(2, '0') + ':00';
      const lines = ['⏰ การเตือน', '', `• บิลและหนี้ (ก่อนถึงกำหนด 3 วัน): ${st.bill_on ? h2(st.bill_hour) : 'ปิด'}`, `• เตือนจดรายการ: ${st.nudge_on ? h2(st.nudge_hour) : 'ปิด'}`, `• สรุปวิเคราะห์ทุกวันอาทิตย์: ${st.report_on ? h2(st.report_hour) : 'ปิด'}`, 'เปลี่ยนเวลา/เปิดปิด พิมพ์ "ตั้งค่า"'];
      if (rs.length) lines.push('', 'ที่ตั้งไว้เอง', ...rs.map((r, i) => `${i + 1}. ${r.text} · ${r.day ? 'ทุกวันที่ ' + r.day : thDate(r.date)} ${String(r.hour).padStart(2, '0')}:00`), '', 'ลบพิมพ์ "ลบเตือน 1"');
      lines.push('', 'ตั้งเตือนเอง เช่น', 'เตือน พรุ่งนี้ 9:00 จ่ายพี่ไบร์ท 2000', 'เตือน 27/12 โอนค่าบ้าน', 'เตือน ทุกวันที่ 5 จ่ายค่าเน็ต');
      return lines.join('\n');
    }
    case 'delrem': {
      const rs = await all(env, `SELECT * FROM reminders WHERE hh=? AND active=1 AND (day IS NOT NULL OR date>=?) ORDER BY COALESCE(date,'9999'), day, hour`, hh, date);
      const r = rs[c.n - 1];
      if (!r) return 'ไม่เจอการเตือนลำดับนี้ พิมพ์ "เตือน" เพื่อดูรายการ';
      await run(env, `UPDATE reminders SET active=0 WHERE id=?`, r.id);
      return `🗑️ ลบการเตือน "${r.text}" แล้ว`;
    }
    case 'nudge': {
      const st = await getSettings(env, all, run, hh); await run(env, `UPDATE settings SET nudge_on=? WHERE user=?`, c.on ? 1 : 0, hh);
      return c.on ? `🔔 เปิดแล้ว ถ้าวันไหนยังไม่ได้จดรายการ บอทจะทักตอน ${String(st.nudge_hour).padStart(2, '0')}:00` : '🔕 ปิดเตือนจดแล้ว';
    }
    case 'rename': {
      await run(env, `UPDATE members SET name=? WHERE user=?`, c.name, user);
      return `✏️ เปลี่ยนชื่อเป็น "${c.name}" แล้ว`;
    }
    case 'members': {
      const ms = await membersOf(env, hh);
      return ['👥 สมาชิกในบ้าน', ...ms.map((m) => `• ${m.name}${m.user === user ? ' (คุณ)' : ''}${m.line ? '' : ' · ใช้ผ่านเว็บ'}`), '', 'ชวนคนในบ้านพิมพ์ "เชิญ"'].join('\n');
    }
  }
  return 'ไม่เข้าใจข้อความนี้ 🙏';
}

export async function payBill(env, user, b, now = bkk()) {
  const r = await run(env, `INSERT OR IGNORE INTO paid (bill, ym) VALUES (?, ?)`, b.id, ym(now));
  if (!(r.meta && r.meta.changes)) return `บิล ${b.name} เดือนนี้จ่ายไปแล้ว ✅`;
  await run(env, `INSERT INTO tx (user, ts, date, kind, amt, note, cat, bill) VALUES (?,?,?,?,?,?,?,?)`, user, now.getTime() - TZ_OFFSET, ymd(now), 'out', b.amt, b.name, guessCat(b.name) === 'อื่นๆ' ? 'บิล' : guessCat(b.name), b.id);
  return `✅ จ่ายบิล ${b.name} ${baht(b.amt)} แล้ว (จดเป็นรายจ่ายให้ด้วย)`;
}
export async function payDebt(env, user, d, amt, now = bkk()) {
  if (!(amt > 0)) return 'จำนวนเงินต้องมากกว่า 0';
  const nb = Math.max(0, Math.round((d.bal - amt) * 100) / 100);
  await run(env, `UPDATE debts SET bal=? WHERE id=?`, nb, d.id);
  await run(env, `INSERT INTO tx (user, ts, date, kind, amt, note, cat, debt) VALUES (?,?,?,?,?,?,?,?)`, user, now.getTime() - TZ_OFFSET, ymd(now), 'out', amt, 'จ่ายหนี้ ' + d.name, 'หนี้/ผ่อน', d.id);
  return nb === 0 ? `🎉 ปิดหนี้ ${d.name} แล้ว! จ่ายครั้งสุดท้าย ${baht(amt)}` : `✅ จ่ายหนี้ ${d.name} ${baht(amt)}\nคงเหลือ ${baht(nb)}` + (d.minpay ? ` · อีก ~${Math.ceil(nb / d.minpay)} เดือน` : '');
}
async function undoTx(env, t) {
  await run(env, `DELETE FROM tx WHERE id=?`, t.id);
  if (t.bill) await run(env, `DELETE FROM paid WHERE bill=? AND ym=?`, t.bill, t.date.slice(0, 7));
  if (t.debt) await run(env, `UPDATE debts SET bal=bal+? WHERE id=?`, t.amt, t.debt);
}
async function dueSoon(env, hh, now) {
  const b = (await billStatus(env, hh, now)).filter((x) => !x.paid && x.left <= REMIND_DAYS).map((x) => ({ name: x.name, amt: x.amt, left: x.left }));
  const d = (await debtStatus(env, hh, now)).filter((x) => x.day && x.minpay && !x.done && x.left <= REMIND_DAYS).map((x) => ({ name: x.name, amt: x.minpay - x.paidMonth, left: x.left }));
  return [...b, ...d].sort((a, z) => a.left - z.left);
}
export async function delTx(env, user, id) {
  const me = await member(env, user);
  const [t] = await all(env, `SELECT * FROM tx WHERE id=? AND ${M}`, +id, me.hh);
  if (!t) return 'รายการนี้ถูกลบไปแล้ว';
  await undoTx(env, t);
  return `🗑️ ลบแล้ว: ${t.kind === 'in' ? 'รับ' : 'จ่าย'} ${baht(t.amt)} · ${t.note}`;
}

// ข้อความเตือนตอนเช้า (null = ไม่ต้องส่ง เพื่อประหยัดโควตาข้อความ)
export async function morning(env, hh, now = bkk()) {
  const due = await dueSoon(env, hh, now);
  if (!due.length) return null;
  const total = due.reduce((a, b) => a + b.amt, 0);
  // แสดงละเอียดแค่ไม่กี่รายการ ที่เหลือสรุปเป็นกลุ่มตามวัน ข้อความจะได้ไม่ยาวเกิน
  const sorted = [...due].sort((a, b) => a.left - b.left || b.amt - a.amt);
  const shown = sorted.slice(0, 6), rest = sorted.slice(6);
  const groups = {}; for (const b of rest) { const k = whenText(b.left); groups[k] = groups[k] || { n: 0, amt: 0 }; groups[k].n++; groups[k].amt += b.amt; }
  const L = ['☀️ อรุณสวัสดิ์ ต้องจ่ายเร็ว ๆ นี้', ...shown.map((b) => `• ${b.name} ${baht(b.amt)} · ${whenText(b.left)}`)];
  for (const [k, g] of Object.entries(groups)) L.push(`• และอีก ${g.n} รายการ ${k} รวม ${baht(g.amt)}`);
  L.push(`รวมทั้งหมด ${baht(total)}`, '', 'ดูครบพิมพ์ "บิล" หรือ "หนี้" · จ่ายแล้วพิมพ์ "จ่าย ชื่อรายการ"');
  const [bk] = await all(env, `SELECT v FROM kv WHERE k=?`, 'bal:' + hh);
  if (bk) { const days = Math.floor((Date.now() - JSON.parse(bk.v).ts) / 864e5); if (days >= 2) L.push(`ℹ️ ยอดเงินที่มีอัปเดตล่าสุด ${days} วันก่อน พิมพ์ "เงินตอนนี้ …" ให้คาดการณ์แม่นขึ้น`); }
  return L.join('\n');
}

// ---------- LINE ----------
// บอทขอ token อายุสั้น (30 วัน) เองจาก Channel ID + Channel secret แล้วเก็บไว้ใช้ซ้ำ
let tokenCache = null;
async function token(env) {
  if (tokenCache && tokenCache.exp > Date.now() + 864e5) return tokenCache.v;
  await ensure(env);
  const [row] = await all(env, `SELECT v, exp FROM kv WHERE k='token'`);
  if (row && row.exp > Date.now() + 864e5) { tokenCache = row; return row.v; }
  const r = await fetch('https://api.line.me/v2/oauth/accessToken', { method: 'POST', headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
    body: new URLSearchParams({ grant_type: 'client_credentials', client_id: env.LINE_CHANNEL_ID, client_secret: env.LINE_CHANNEL_SECRET }) });
  if (!r.ok) { console.log('token', r.status, await r.text()); return env.LINE_CHANNEL_ACCESS_TOKEN; }
  const j = await r.json();
  tokenCache = { v: j.access_token, exp: Date.now() + j.expires_in * 1000 };
  await run(env, `INSERT OR REPLACE INTO kv (k, v, exp) VALUES ('token', ?, ?)`, tokenCache.v, tokenCache.exp);
  return tokenCache.v;
}
async function verify(secret, body, sig) {
  if (!secret || !sig) return false;
  const key = await crypto.subtle.importKey('raw', new TextEncoder().encode(secret), { name: 'HMAC', hash: 'SHA-256' }, false, ['sign']);
  const mac = await crypto.subtle.sign('HMAC', key, new TextEncoder().encode(body));
  const b64 = btoa(String.fromCharCode(...new Uint8Array(mac)));
  if (b64.length !== sig.length) return false;
  let d = 0; for (let i = 0; i < b64.length; i++) d |= b64.charCodeAt(i) ^ sig.charCodeAt(i);
  return d === 0;
}
async function line(env, path, payload) {
  const r = await fetch('https://api.line.me/v2/bot/message/' + path, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', Authorization: 'Bearer ' + (await token(env)) },
    body: JSON.stringify(payload),
  });
  if (!r.ok) console.log('LINE', path, r.status, await r.text());
  return r.ok;
}
// ตอบกลับ ถ้า reply token หมดอายุแล้วให้ส่งแบบ push แทน
async function replyOrPush(env, tok, user, m) {
  const msgs = (Array.isArray(m) ? m : [m]).slice(0, 5).map(asMsg);
  if (await line(env, 'reply', { replyToken: tok, messages: msgs })) return;
  await line(env, 'push', { to: user, messages: msgs });
}
// ย่อรูปก่อนส่งให้ AI (รูปจากกล้องใหญ่มาก อ่านช้าและเปลือง) ถ้าย่อไม่ได้ใช้รูปเดิม
async function shrink(env, buf) {
  if (!env.IMAGES || buf.byteLength < 400000) return { buf, mime: null };
  try {
    const out = await env.IMAGES.input(new Response(buf).body).transform({ width: 1280, fit: 'scale-down' }).output({ format: 'image/jpeg', quality: 82 });
    const b = await out.response().arrayBuffer();
    console.log('img shrink', buf.byteLength, '->', b.byteLength);
    return b.byteLength < buf.byteLength ? { buf: b, mime: 'image/jpeg' } : { buf, mime: null };
  } catch (e) { console.log('img shrink failed', e && e.message); return { buf, mime: null }; }
}
const asMsg = (m) => typeof m === 'string' ? { type: 'text', text: m.slice(0, 4900) } : m;
const reply = (env, token, m) => line(env, 'reply', { replyToken: token, messages: (Array.isArray(m) ? m : [m]).slice(0, 5).map(asMsg) });

// ---------- รูปสลิป / ใบเสร็จ / บิล ----------
export async function handleImage(env, user, msg, now) {
  const me = await member(env, user), hh = me.hh, todayS = ymd(now);
  let buf, mime = 'image/jpeg';
  try {
    const src = msg.contentProvider && msg.contentProvider.type === 'external' ? msg.contentProvider.originalContentUrl : `https://api-data.line.me/v2/bot/message/${msg.id}/content`;
    const r = await fetch(src, { headers: src.includes('api-data.line.me') ? { Authorization: 'Bearer ' + (await token(env)) } : {} });
    if (!r.ok) throw new Error('content ' + r.status);
    mime = (r.headers.get('content-type') || mime).split(';')[0];
    buf = await r.arrayBuffer();
    console.log('img bytes', buf.byteLength, mime);
    if (buf.byteLength > 6e6) return 'รูปใหญ่เกินไป ลองแคปหน้าจอสลิปแล้วส่งใหม่นะ';
  } catch (e) { console.log('img', e && e.message); return 'โหลดรูปไม่สำเร็จ ลองส่งใหม่อีกครั้งนะ'; }
  const sh = await shrink(env, buf); buf = sh.buf; if (sh.mime) mime = sh.mime;
  let x;
  const slow = new Promise((_, rej) => setTimeout(() => rej(new Error('timeout')), 24000));
  try { x = cleanOcr(await Promise.race([readImage(env, buf, mime, todayS), slow]), todayS); }
  catch (e) { console.log('ocr', e && e.message); if (e && e.message === 'timeout') return 'รูปนี้อ่านนานเกินไป 🙏 ลองครอปให้เห็นแค่ส่วนยอดเงินแล้วส่งใหม่ หรือพิมพ์ยอดแทน เช่น "น้ำมัน 300"'; return 'ตอนนี้อ่านรูปไม่ได้ 🙏 พิมพ์ยอดแทนก่อนนะ เช่น "ข้าว 55"'; }
  if (x.type === 'other' || !(x.amount > 0)) return 'อ่านยอดเงินจากรูปนี้ไม่ออก 🙏 ลองส่งรูปที่ชัดขึ้น หรือพิมพ์ยอดแทน เช่น "ข้าว 55"';
  if (x.ref) { const [dup] = await all(env, `SELECT id FROM tx WHERE ${M} AND ref=?`, hh, x.ref); if (dup) return 'สลิปนี้บันทึกไปแล้ว ✅ (เลขอ้างอิงเดียวกัน)'; }
  const name = (x.payee || x.items || (x.type === 'bill' ? 'บิล' : 'รายการจากรูป')).slice(0, 40);
  if (x.type === 'bill' && x.due && x.due >= todayS) {
    await run(env, `INSERT INTO plans (hh, name, amt, date) VALUES (?,?,?,?)`, hh, name, x.amount, x.due);
    const [p] = await all(env, `SELECT * FROM plans WHERE hh=? ORDER BY id DESC LIMIT 1`, hh);
    return { type: 'flex', altText: `บิล ${name} ${baht(x.amount)} ครบกำหนด ${thDate(x.due)}`, contents: { type: 'bubble', size: 'kilo',
      body: { type: 'box', layout: 'vertical', spacing: 'sm', paddingAll: '18px', contents: [
        { type: 'text', text: '🧾 ใส่บิลในแผนจ่ายแล้ว', weight: 'bold', color: C.in },
        { type: 'box', layout: 'horizontal', contents: [{ type: 'text', text: name, weight: 'bold', size: 'lg', color: C.ink, wrap: true, flex: 3 }, { type: 'text', text: baht(x.amount), weight: 'bold', size: 'lg', color: C.out, align: 'end', flex: 2 }] },
        { type: 'text', text: `ครบกำหนด ${thDate(x.due)} · บอทจะนับรวมใน "พอไหม"`, size: 'sm', color: '#6B7A90', wrap: true }] },
      footer: { type: 'box', layout: 'horizontal', spacing: 'sm', paddingAll: '10px', contents: [
        { type: 'button', style: 'primary', color: '#2D6FD6', height: 'sm', action: { type: 'postback', label: '✅ จ่ายแล้ว', data: 'billpaid=' + p.id, displayText: 'จ่ายบิล ' + name + ' แล้ว' } },
        { type: 'button', style: 'secondary', height: 'sm', action: { type: 'postback', label: '🗑 ลบ', data: 'billdel=' + p.id, displayText: 'ลบบิล ' + name } }] } } };
  }
  const kind = x.incoming ? 'in' : 'out', cat = kind === 'in' ? 'รายรับ' : x.category;
  const ts = Date.parse(`${x.date}T${x.time ? x.time.padStart(5, '0') : '12:00'}:00+07:00`) || Date.now();
  const [same] = await all(env, `SELECT note FROM tx WHERE ${M} AND date=? AND amt=? AND kind=?`, hh, x.date, x.amount, kind);
  await run(env, `INSERT INTO tx (user, ts, date, kind, amt, note, cat, ref) VALUES (?,?,?,?,?,?,?,?)`, user, ts, x.date, kind, x.amount, name, cat, x.ref);
  const [t] = await all(env, `SELECT * FROM tx WHERE user=? ORDER BY id DESC LIMIT 1`, user);
  await kvSet(env, run, 'lastimg:' + user, JSON.stringify({ id: t.id, exp: Date.now() + 10 * 60000 }));
  return txCard(t, null, { title: '📷 บันทึกจากรูปแล้ว', edit: true, warn: same ? `⚠️ วันนั้นมี "${same.note}" ยอดเท่ากันอยู่แล้ว ถ้าซ้ำกดลบได้เลย` : 'อ่านผิดตรงไหน กดแก้ได้ · เปลี่ยนหมวดกดปุ่มด้านล่าง' });
}

export async function editPostback(env, user, data, now) {
  const me = await member(env, user), hh = me.hh;
  let m;
  if ((m = data.match(/^billpaid=(\d+)$/))) {
    const [p] = await all(env, `SELECT * FROM plans WHERE id=? AND hh=? AND active=1`, +m[1], hh);
    if (!p) return 'บิลนี้จัดการไปแล้ว';
    await run(env, `UPDATE plans SET active=0 WHERE id=?`, p.id);
    await run(env, `INSERT INTO tx (user, ts, date, kind, amt, note, cat) VALUES (?,?,?,?,?,?,?)`, user, Date.now(), ymd(now), 'out', p.amt, p.name, guessCat(p.name));
    const [t] = await all(env, `SELECT * FROM tx WHERE user=? ORDER BY id DESC LIMIT 1`, user);
    return txCard(t, null, { title: '✅ จ่ายบิลแล้ว', edit: true });
  }
  if ((m = data.match(/^billdel=(\d+)$/))) { await run(env, `UPDATE plans SET active=0 WHERE id=? AND hh=?`, +m[1], hh); return '🗑️ ลบบิลออกจากแผนแล้ว'; }
  const id = +(data.match(/=(?:\w+:)?(\d+)/) || [])[1];
  const [t] = await all(env, `SELECT * FROM tx WHERE id=? AND ${M}`, id, hh);
  if (!t) return 'รายการนี้ถูกลบไปแล้ว';
  if ((m = data.match(/^edit=(amt|note):/))) {
    await kvSet(env, run, 'await:' + user, JSON.stringify({ id, f: m[1], exp: Date.now() + 10 * 60000 }));
    return m[1] === 'amt' ? `พิมพ์ยอดที่ถูกต้องมาได้เลย (ตอนนี้ ${baht(t.amt)})` : `พิมพ์ชื่อรายการใหม่มาได้เลย (ตอนนี้ "${t.note}")`;
  }
  if (data.startsWith('flip=')) {
    const kind = t.kind === 'in' ? 'out' : 'in';
    await run(env, `UPDATE tx SET kind=?, cat=? WHERE id=?`, kind, kind === 'in' ? 'รายรับ' : guessCat(t.note), id);
  }
  if ((m = data.match(/^cat=\d+:(.+)$/))) await run(env, `UPDATE tx SET cat=? WHERE id=?`, m[1].slice(0, 20), id);
  const [u] = await all(env, `SELECT * FROM tx WHERE id=?`, id);
  return txCard(u, null, { title: '✏️ แก้แล้ว', edit: true });
}

export async function awaitedEdit(env, user, text, now) {
  const raw = await kvGet(env, all, 'await:' + user);
  if (!raw) return null;
  const a = JSON.parse(raw);
  await run(env, `DELETE FROM kv WHERE k=?`, 'await:' + user);
  if (a.exp < Date.now()) return null;
  const me = await member(env, user);
  const [t] = await all(env, `SELECT * FROM tx WHERE id=? AND ${M}`, a.id, me.hh);
  if (!t) return null;
  const v = text.trim();
  if (a.f === 'amt') {
    const n = parseFloat(v.replace(/[,฿บาท\s]/g, ''));
    if (!(n > 0) || !/^[\d,.\s฿บาท]+$/.test(v)) return null; // ไม่ใช่ตัวเลข ถือว่าเป็นคำสั่งปกติ
    await run(env, `UPDATE tx SET amt=? WHERE id=?`, n, t.id);
  } else {
    if (!v || v.length > 60) return null;
    await run(env, `UPDATE tx SET note=? WHERE id=?`, v, t.id);
  }
  const [u] = await all(env, `SELECT * FROM tx WHERE id=?`, t.id);
  return txCard(u, null, { title: '✏️ แก้แล้ว', edit: true });
}

export async function setPostback(env, user, pb) {
  const me = await member(env, user), hh = me.hh;
  await getSettings(env, all, run, hh);
  const ok = ['bill', 'nudge', 'report'];
  let m;
  if ((m = pb.data.match(/^set=(\w+)_on:([01])$/)) && ok.includes(m[1])) await run(env, `UPDATE settings SET ${m[1]}_on=? WHERE user=?`, +m[2], hh);
  else if ((m = pb.data.match(/^time=(\w+)$/)) && ok.includes(m[1]) && pb.params && pb.params.time) {
    const h = +pb.params.time.slice(0, 2);
    await run(env, `UPDATE settings SET ${m[1]}_hour=?, ${m[1]}_on=1 WHERE user=?`, h, hh);
  }
  const st = await getSettings(env, all, run, hh);
  return [settingsCard(st)];
}

async function sign(env, user) {
  const [lv] = await all(env, `SELECT v FROM kv WHERE k=?`, 'lv:' + user);
  if (lv) user = user + ':' + lv.v;
  const key = await crypto.subtle.importKey('raw', new TextEncoder().encode(env.LINE_CHANNEL_SECRET + ':app'), { name: 'HMAC', hash: 'SHA-256' }, false, ['sign']);
  const mac = new Uint8Array(await crypto.subtle.sign('HMAC', key, new TextEncoder().encode(user)));
  return btoa(String.fromCharCode(...mac.slice(0, 18))).replace(/\+/g, '-').replace(/\//g, '_');
}
async function appLink(env, user, origin) { return `${origin}/app?u=${encodeURIComponent(user)}&s=${await sign(env, user)}`; }
async function authed(env, url) {
  const u = url.searchParams.get('u'), s = url.searchParams.get('s');
  return u && s && s === (await sign(env, u)) ? u : null;
}
async function apiData(env, user, m) {
  const me = await member(env, user), hh = me.hh;
  const now = bkk(), cur = ym(now), k = /^\d{4}-\d{2}$/.test(m || '') ? m : cur;
  const members = await membersOf(env, hh), names = Object.fromEntries(members.map((x) => [x.user, x.name]));
  const tx = (await all(env, `SELECT id, user, date, kind, amt, note, cat FROM tx WHERE ${M} AND substr(date,1,7)=? ORDER BY date DESC, id DESC`, hh, k)).map(({ user: u, ...t }) => ({ ...t, who: names[u] || '' }));
  const out = tx.filter((t) => t.kind === 'out').reduce((a, t) => a + t.amt, 0), inn = tx.filter((t) => t.kind === 'in').reduce((a, t) => a + t.amt, 0);
  const cm = {}; for (const t of tx) if (t.kind === 'out') cm[t.cat] = (cm[t.cat] || 0) + t.amt;
  const [y, mo] = k.split('-').map(Number), last6 = [];
  for (let i = 5; i >= 0; i--) {
    const d = new Date(Date.UTC(y, mo - 1 - i, 1)), kk = ym(d);
    const [r] = await all(env, `SELECT COALESCE(SUM(CASE WHEN kind='out' THEN amt END),0) o, COALESCE(SUM(CASE WHEN kind='in' THEN amt END),0) i FROM tx WHERE ${M} AND substr(date,1,7)=?`, hh, kk);
    last6.push({ ym: kk, out: r.o, in: r.i });
  }
  const days = k === cur ? now.getUTCDate() : new Date(Date.UTC(y, mo, 0)).getUTCDate();
  const bills = (await billStatus(env, hh, now)).map((b) => ({ id: b.id, name: b.name, amt: b.amt, day: b.day, paid: b.paid, left: b.left }));
  const debts = (await debtStatus(env, hh, now)).map((d) => ({ id: d.id, name: d.name, bal: d.bal, start: Math.max(d.start, d.bal), minpay: d.minpay, day: d.day, done: d.done, paidMonth: d.paidMonth, months: d.months }));
  const enoughText = k === cur ? await enough(env, all, M, hh, now) : null;
  return { enough: enoughText, ym: k, now: cur, days, me: me.name, members: members.map((x) => ({ name: x.name, line: !!x.line, me: x.user === user })), totals: { out, in: inn },
    cats: Object.entries(cm).map(([cat, s]) => ({ cat, s })).sort((a, b) => b.s - a.s), last6, tx, bills, debts };
}
async function inviteLink(env, hh, origin) { return `${origin}/join?h=${encodeURIComponent(hh)}&s=${await sign(env, 'join:' + hh)}`; }
async function apiPost(env, user, path, q, body) {
  const me = await member(env, user), hh = me.hh, now = bkk();
  if (path === '/api/add') {
    const amt = +body.amt, note = String(body.note || '').trim().slice(0, 60) || (body.kind === 'in' ? 'รายรับ' : 'รายจ่าย');
    if (!(amt > 0)) return { error: 'จำนวนเงินต้องมากกว่า 0' };
    const kind = body.kind === 'in' ? 'in' : 'out', cat = kind === 'in' ? 'รายรับ' : (String(body.cat || '').trim().slice(0, 20) || guessCat(note));
    await run(env, `INSERT INTO tx (user, ts, date, kind, amt, note, cat) VALUES (?,?,?,?,?,?,?)`, user, Date.now(), ymd(now), kind, amt, note, cat);
    return { msg: `จดแล้ว ${kind === 'in' ? 'รับ' : 'จ่าย'} ${baht(amt)} ${note}` };
  }
  if (path === '/api/paybill') { const [b] = await all(env, `SELECT * FROM bills WHERE id=? AND user=? AND active=1`, +q.get('id'), hh); return { msg: b ? await payBill(env, user, b, now) : 'ไม่เจอบิล' }; }
  if (path === '/api/paydebt') { const [d] = await all(env, `SELECT * FROM debts WHERE id=? AND hh=? AND active=1`, +q.get('id'), hh); return { msg: d ? await payDebt(env, user, d, +body.amt, now) : 'ไม่เจอหนี้' }; }
  if (path === '/api/del') return { msg: await delTx(env, user, q.get('id')) };
  return null;
}
function appButton(link, label = '📱 เปิดแอป Ngern Rao') {
  return { type: 'button', style: 'primary', color: '#2D6FD6', height: 'sm', action: { type: 'uri', label, uri: link } };
}

const hits = new Map();
function limited(ip) { // จำกัด 120 ครั้งต่อนาทีต่อ IP (ต่อ instance)
  const m = Math.floor(Date.now() / 60000), k = ip + ':' + m, n = (hits.get(k) || 0) + 1;
  hits.set(k, n); if (hits.size > 5000) hits.clear();
  return n > 120;
}
const PRIVACY_HTML = `<!doctype html><html lang="th"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>นโยบายความเป็นส่วนตัว · Ngern Rao</title>
<style>body{font-family:-apple-system,system-ui,sans-serif;max-width:680px;margin:0 auto;padding:24px 20px 60px;color:#10233F;line-height:1.7}h1{font-size:24px}h2{font-size:18px;margin-top:28px}li{margin:4px 0}.s{color:#6B7A90;font-size:14px}</style></head><body>
<h1>นโยบายความเป็นส่วนตัว Ngern Rao</h1><p class="s">ปรับปรุงล่าสุด 23 ธันวาคม 2569 (เพิ่มการอ่านรูป) · ผู้ให้บริการ: วริศรา (ผู้พัฒนา Ngern Rao)</p>
<h2>เราเก็บอะไร</h2><ul><li>รหัสผู้ใช้ LINE และชื่อที่แสดงใน LINE (เพื่อรู้ว่าข้อความมาจากใคร)</li><li>สิ่งที่คุณพิมพ์ให้บอทบันทึก: รายรับรายจ่าย บิล หนี้ รายรับประจำ เงินที่มีตอนนี้ แผนจ่าย การเตือน และการตั้งค่า</li><li>ข้อมูลที่อ่านได้จากรูปสลิป ใบเสร็จ หรือบิลที่คุณส่งมา: ยอดเงิน วันที่ เวลา ชื่อร้านหรือผู้รับ และเลขอ้างอิงรายการ (ใช้กันบันทึกซ้ำ)</li><li>ชื่อที่สมาชิกในบ้านใส่ตอนเข้าร่วมผ่านลิงก์ชวน</li></ul>
<h2>เราไม่เก็บ</h2><ul><li>รหัสผ่าน เลขบัญชี หรือข้อมูลเข้าแอปธนาคาร</li><li>ตัวรูปภาพ: รูปที่ส่งมาถูกส่งให้ระบบ AI ของ Cloudflare (Workers AI) อ่านตัวเลข แล้วไม่เก็บรูปไว้ ข้อความที่บอทไม่เข้าใจจะถูกส่งให้ AI เดียวกันช่วยแปล พร้อมชื่อบิลและหนี้ของคุณ เพื่อให้แปลได้ถูก</li><li>เลขบัญชีที่อยู่ในสลิป และอีเมลของคุณ</li><li>เบอร์โทรหรือเลขบัตรประชาชน</li></ul>
<h2>ใช้ข้อมูลทำอะไร</h2><p>เพื่อแสดงสรุป คำนวณว่าเงินพอไหม ส่งการเตือนที่คุณตั้ง และวิเคราะห์การใช้เงินให้คุณเท่านั้น เราไม่ขาย ไม่แชร์ให้บุคคลอื่น และไม่ใช้ยิงโฆษณาหรือเสนอสินเชื่อ</p>
<h2>ใครเห็นข้อมูล</h2><p>คุณและคนที่คุณชวนเข้าบ้านเดียวกันเท่านั้น ลิงก์แอปมีรหัสเฉพาะตัว ถ้าคิดว่าลิงก์หลุด พิมพ์ "รีเซ็ตลิงก์" ในแชทเพื่อเปลี่ยนใหม่</p>
<h2>เก็บที่ไหน</h2><p>ฐานข้อมูล Cloudflare D1 ผ่านการเชื่อมต่อแบบเข้ารหัส (HTTPS) ข้อความรับส่งผ่านระบบของ LINE</p>
<h2>ลบข้อมูล</h2><p>พิมพ์ "ลบข้อมูลทั้งหมด" ในแชท แล้วยืนยัน ข้อมูลจะถูกลบทันทีและกู้คืนไม่ได้ ถ้าบล็อกบอทโดยไม่ลบ ข้อมูลจะยังอยู่จนกว่าคุณจะขอลบ</p>
<h2>สิทธิของคุณ</h2><p>คุณขอดู แก้ไข หรือลบข้อมูลของตัวเองได้ตลอดตามพ.ร.บ.คุ้มครองข้อมูลส่วนบุคคล (PDPA) ติดต่อผู้พัฒนาได้ผ่านแชท Ngern Rao</p>
</body></html>`;

const LIFF_HTML = `<!doctype html><html lang="th"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>Ngern Rao</title>
<style>body{margin:0;font-family:-apple-system,system-ui,sans-serif;background:#2D6FD6;color:#fff;display:flex;align-items:center;justify-content:center;height:100vh;text-align:center}p{opacity:.85}</style></head>
<body><div><h2>Ngern Rao</h2><p id="m">กำลังเปิดแดชบอร์ด…</p></div>
<script src="https://static.line-scdn.net/liff/edge/2/sdk.js"></script>
<script>
const m=document.getElementById('m');
liff.init({liffId:'__LIFF_ID__'}).then(async()=>{
  if(!liff.isLoggedIn()){liff.login({redirectUri:location.href});return}
  const r=await fetch('/api/liff',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({t:liff.getIDToken()})});
  const j=await r.json(); if(j.link) location.replace(j.link); else m.textContent=j.error||'เปิดไม่ได้ ลองใหม่อีกครั้ง';
}).catch(e=>{m.textContent='เปิดไม่ได้: '+e.message});
</script></body></html>`;

const MENU_IMG = 'https://raw.githubusercontent.com/warisarakwang-hash/China-trip/main/linebot/richmenu.png?v=2';
const area = (x, y, w, h, text) => ({ bounds: { x, y, width: w, height: h }, action: { type: 'message', text } });
const uriArea = (x, y, w, h, uri) => ({ bounds: { x, y, width: w, height: h }, action: { type: 'uri', uri } });
async function setupMenu(env) {
  const H = { Authorization: 'Bearer ' + (await token(env)) };
  const old = await (await fetch('https://api.line.me/v2/bot/richmenu/list', { headers: H })).json();
  const body = { size: { width: 2500, height: 1686 }, selected: true, name: 'ngern-rao-main', chatBarText: 'เมนู', areas: [
    area(0, 0, 1250, 1027, 'จด'), area(1250, 0, 607, 527, 'วันนี้'), area(1857, 0, 643, 527, 'สรุป'),
    area(1250, 527, 607, 500, 'บิล'), (env.LIFF_ID ? uriArea(1857, 527, 643, 500, 'https://liff.line.me/' + env.LIFF_ID) : area(1857, 527, 643, 500, 'แอป')),
    area(0, 1027, 1250, 659, 'ตั้งบิล'), area(1250, 1027, 607, 659, 'ตั้งค่า'), area(1857, 1027, 643, 659, 'ช่วย')] };
  const r = await fetch('https://api.line.me/v2/bot/richmenu', { method: 'POST', headers: { ...H, 'Content-Type': 'application/json' }, body: JSON.stringify(body) });
  if (!r.ok) return 'create ' + r.status + ' ' + (await r.text());
  const { richMenuId } = await r.json();
  const img = await fetch(MENU_IMG);
  const u = await fetch(`https://api-data.line.me/v2/bot/richmenu/${richMenuId}/content`, { method: 'POST', headers: { ...H, 'Content-Type': 'image/png' }, body: await img.arrayBuffer() });
  if (!u.ok) return 'upload ' + u.status + ' ' + (await u.text());
  const dft = await fetch(`https://api.line.me/v2/bot/user/all/richmenu/${richMenuId}`, { method: 'POST', headers: H });
  if (!dft.ok) return 'default ' + dft.status + ' ' + (await dft.text());
  for (const m of old.richmenus || []) if (m.richMenuId !== richMenuId) await fetch(`https://api.line.me/v2/bot/richmenu/${m.richMenuId}`, { method: 'DELETE', headers: H });
  return 'ok ' + richMenuId;
}

export default {
  async fetch(req, env, ctx) {
    const url = new URL(req.url);
    if (req.method === 'GET' && url.pathname === '/setup-richmenu') return new Response(await setupMenu(env));
    if (url.pathname === '/privacy') return new Response(PRIVACY_HTML, { headers: { 'Content-Type': 'text/html; charset=utf-8' } });
    if (url.pathname.startsWith('/api/') && limited(req.headers.get('cf-connecting-ip') || 'x')) return Response.json({ error: 'ใช้งานถี่เกินไป รอสักครู่แล้วลองใหม่' }, { status: 429 });
    if (url.pathname === '/liff') return new Response(LIFF_HTML.replace('__LIFF_ID__', env.LIFF_ID || ''), { headers: { 'Content-Type': 'text/html; charset=utf-8', 'Cache-Control': 'no-store' } });
    if (url.pathname === '/api/liff' && req.method === 'POST') {
      const { t } = await req.json().catch(() => ({}));
      if (!t || !env.LOGIN_CHANNEL_ID) return Response.json({ error: 'ยังไม่ได้ตั้งค่า LIFF' }, { status: 400 });
      const v = await fetch('https://api.line.me/oauth2/v2.1/verify', { method: 'POST', headers: { 'Content-Type': 'application/x-www-form-urlencoded' }, body: new URLSearchParams({ id_token: t, client_id: env.LOGIN_CHANNEL_ID }) });
      if (!v.ok) return Response.json({ error: 'ยืนยันตัวตนไม่ผ่าน ลองปิดแล้วเปิดใหม่' }, { status: 401 });
      const p = await v.json();
      await ensure(env); await member(env, p.sub, p.name);
      return Response.json({ link: await appLink(env, p.sub, url.origin) });
    }
    if (url.pathname === '/app') return new Response(APP_HTML, { headers: { 'Content-Type': 'text/html; charset=utf-8', 'Cache-Control': 'no-store' } });
    if (url.pathname === '/join') return new Response(JOIN_HTML, { headers: { 'Content-Type': 'text/html; charset=utf-8', 'Cache-Control': 'no-store' } });
    if (url.pathname === '/api/join' && req.method === 'POST') {
      const h = url.searchParams.get('h'), sg = url.searchParams.get('s');
      if (!h || sg !== (await sign(env, 'join:' + h))) return new Response('unauthorized', { status: 401 });
      const { name } = await req.json().catch(() => ({}));
      const nm = String(name || '').trim().slice(0, 20);
      if (!nm) return Response.json({ error: 'ใส่ชื่อก่อนนะ' });
      await ensure(env);
      const id = 'w_' + [...crypto.getRandomValues(new Uint8Array(9))].map((b) => b.toString(16).padStart(2, '0')).join('');
      await run(env, `INSERT INTO members (user, hh, name, line, created) VALUES (?,?,?,0,?)`, id, h, nm, Date.now());
      return Response.json({ link: await appLink(env, id, url.origin) });
    }
    if (url.pathname.startsWith('/api/')) {
      const user = await authed(env, url);
      if (!user) return new Response('unauthorized', { status: 401 });
      if (url.pathname === '/api/data') return Response.json(await apiData(env, user, url.searchParams.get('m')));
      if (url.pathname === '/api/invite') { const me = await member(env, user); return Response.json({ link: await inviteLink(env, me.hh, url.origin) }); }
      if (req.method === 'POST') { const out = await apiPost(env, user, url.pathname, url.searchParams, await req.json().catch(() => ({}))); if (out) return Response.json(out); }
      return new Response('not found', { status: 404 });
    }
    if (req.method !== 'POST') return new Response('บอทเงินทำงานอยู่ ✅');
    const body = await req.text();
    if (!(await verify(env.LINE_CHANNEL_SECRET, body, req.headers.get('x-line-signature')))) return new Response('bad signature', { status: 401 });
    const { events = [] } = JSON.parse(body);
    for (const ev of events) {
      const user = ev.source && ev.source.userId;
      if (!user || !ev.replyToken) continue;
      try {
        if (ev.type === 'follow') {
          await ensure(env);
          let name; try { const pr = await fetch('https://api.line.me/v2/bot/profile/' + user, { headers: { Authorization: 'Bearer ' + (await token(env)) } }); if (pr.ok) name = (await pr.json()).displayName; } catch (e) {}
          const me = await member(env, user, name); await getSettings(env, all, run, me.hh);
          await reply(env, ev.replyToken, welcomeCard(me.name));
        }
        else if (ev.type === 'postback' && /^(set|time)=/.test(ev.postback.data)) await reply(env, ev.replyToken, await setPostback(env, user, ev.postback));
        else if (ev.type === 'message' && ev.message.type === 'text') {
          let name;
          const [known] = await (async () => { await ensure(env); return all(env, `SELECT 1 FROM members WHERE user=?`, user); })();
          if (!known) { try { const pr = await fetch('https://api.line.me/v2/bot/profile/' + user, { headers: { Authorization: 'Bearer ' + (await token(env)) } }); if (pr.ok) name = (await pr.json()).displayName; } catch (e) {} }
          let out = (await awaitedEdit(env, user, ev.message.text, bkk())) || await handle(env, user, ev.message.text, bkk(), name);
          if (out && out.invite) {
            const me = await member(env, user), link = await inviteLink(env, me.hh, new URL(req.url).origin);
            out = { type: 'flex', altText: 'ลิงก์ชวนคนในบ้าน', contents: { type: 'bubble', size: 'kilo',
              body: { type: 'box', layout: 'vertical', spacing: 'sm', paddingAll: '18px', contents: [
                { type: 'text', text: '👥 ชวนคนในบ้านมาใช้ด้วยกัน', weight: 'bold', color: '#10233F', wrap: true },
                { type: 'text', text: 'ส่งลิงก์นี้ให้คนในบ้าน (เช่น แฟน) เปิดในมือถือ ใส่ชื่อแล้วจะเห็นและจดรายการชุดเดียวกับคุณ ไม่ต้องมี LINE ก็ใช้ได้', size: 'sm', color: '#6B7A90', wrap: true },
                { type: 'text', text: link, size: 'xs', color: '#2D6FD6', wrap: true }] },
              footer: { type: 'box', layout: 'vertical', paddingAll: '10px', contents: [appButton(link, 'เปิดลิงก์ชวน')] } } };
          }
          if (out && out.privacy) out = { type: 'flex', altText: 'ข้อมูลและความเป็นส่วนตัว', contents: { type: 'bubble', size: 'kilo',
              body: { type: 'box', layout: 'vertical', spacing: 'sm', paddingAll: '18px', contents: [
                { type: 'text', text: '🔒 ข้อมูลของคุณ', weight: 'bold', color: '#10233F' },
                { type: 'text', text: 'เก็บเฉพาะที่คุณพิมพ์หรือส่งมาเอง ไม่ขอรหัสธนาคาร ไม่อ่านอีเมล รูปสลิปใช้อ่านตัวเลขแล้วทิ้ง ไม่เก็บรูปและเลขบัญชี ไม่ขายหรือส่งต่อข้อมูล ไม่มีโฆษณาสินเชื่อ', size: 'sm', color: '#6B7A90', wrap: true },
                { type: 'text', text: 'ลบทุกอย่าง: ลบข้อมูลทั้งหมด\nเปลี่ยนลิงก์แอป: รีเซ็ตลิงก์', size: 'sm', color: '#10233F', wrap: true }] },
              footer: { type: 'box', layout: 'vertical', paddingAll: '10px', contents: [appButton(new URL(req.url).origin + '/privacy', 'อ่านนโยบายฉบับเต็ม')] } } };
          if (out && out.app) {
            const link = await appLink(env, user, new URL(req.url).origin);
            out = { type: 'flex', altText: 'เปิดแดชบอร์ด Ngern Rao', contents: { type: 'bubble', size: 'kilo',
              body: { type: 'box', layout: 'vertical', spacing: 'sm', paddingAll: '18px', contents: [
                ...(out.note ? [{ type: 'text', text: out.note, size: 'sm', color: '#10233F', wrap: true }] : []),
                { type: 'text', text: '📱 แดชบอร์ดของบ้านเรา', weight: 'bold', color: '#10233F' },
                { type: 'text', text: 'กราฟ รายการ บิล และหนี้ทั้งหมด', size: 'sm', color: '#6B7A90', wrap: true }] },
              footer: { type: 'box', layout: 'vertical', paddingAll: '10px', contents: [appButton(link, 'เปิดแดชบอร์ด')] } } };
          }
          if (typeof out === 'string' && /^(📊|🧾 10|🧾 บิล|📅|💳 หนี้คงเหลือ|💰 เงินพอไหม|👍 บันทึกเงิน)/.test(out)) {
            const link = await appLink(env, user, new URL(req.url).origin);
            out = { type: 'flex', altText: out.slice(0, 300), contents: { type: 'bubble', size: 'kilo',
              body: { type: 'box', layout: 'vertical', paddingAll: '18px', contents: [{ type: 'text', text: out, wrap: true, size: 'sm', color: '#10233F' }] },
              footer: { type: 'box', layout: 'vertical', paddingAll: '10px', contents: [appButton(link, '📱 ดูกราฟและรายการทั้งหมด')] } } };
          }
          const me2 = await member(env, user), st2 = await getSettings(env, all, run, me2.hh);
          if (!st2.onboarded && !Array.isArray(out)) { await run(env, `UPDATE settings SET onboarded=1 WHERE user=?`, me2.hh); out = [out, welcomeCard(me2.name)]; }
          await reply(env, ev.replyToken, out);
        }
        else if (ev.type === 'postback' && /^del=\d+$/.test(ev.postback.data)) await reply(env, ev.replyToken, await delTx(env, user, ev.postback.data.slice(4)));
        else if (ev.type === 'message' && ev.message.type === 'image') {
          await fetch('https://api.line.me/v2/bot/chat/loading/start', { method: 'POST', headers: { 'Content-Type': 'application/json', Authorization: 'Bearer ' + (await token(env)) }, body: JSON.stringify({ chatId: user, loadingSeconds: 20 }) }).catch(() => {});
          // ตอบ LINE ทันที แล้วค่อยอ่านรูปเบื้องหลัง (ไม่งั้น LINE ตัดการเชื่อมต่อก่อน AI อ่านเสร็จ)
          const job = (async () => { try { await replyOrPush(env, ev.replyToken, user, await handleImage(env, user, ev.message, bkk())); } catch (e) { console.log('imgjob', e && e.stack); await replyOrPush(env, ev.replyToken, user, 'ขอโทษ อ่านรูปไม่สำเร็จ ลองใหม่อีกครั้งนะ'); } })();
          if (ctx && ctx.waitUntil) ctx.waitUntil(job); else await job;
        }
        else if (ev.type === 'postback' && /^(edit|flip|cat|billpaid|billdel)=/.test(ev.postback.data)) await reply(env, ev.replyToken, await editPostback(env, user, ev.postback.data, bkk()));
        else if (ev.type === 'message') await reply(env, ev.replyToken, 'ส่งได้ทั้งข้อความ เช่น "ข้าว 55" หรือรูปสลิป/ใบเสร็จ/บิล 📷');
      } catch (e) {
        console.log('error', e && e.stack);
        await reply(env, ev.replyToken, 'ขอโทษ ระบบมีปัญหา ลองใหม่อีกครั้งนะ');
      }
    }
    return new Response('ok');
  },
  async scheduled(_ev, env) { return runHour(env, bkk()); },
};

export async function runHour(env, now) {
    await ensure(env);
    const hour = now.getUTCHours(), today = ymd(now);
    // รวมข้อความของแต่ละคนในชั่วโมงเดียวกันเป็น push เดียว (นับโควตาแค่ 1 ข้อความ)
    const box = new Map(), add = (u, text) => { if (!box.has(u)) box.set(u, []); box.get(u).push(text); };
    const lineMembers = async (hh) => { const to = (await membersOf(env, hh)).filter((m) => m.line).map((m) => m.user); if (!to.length && !hh.startsWith('w_')) to.push(hh); return to; };
    // การเตือนที่ตั้งเอง
    const rs = await all(env, `SELECT * FROM reminders WHERE active=1 AND hour=? AND (date=? OR day=?)`, hour, today, now.getUTCDate());
    for (const r of rs) {
      const to = r.user.startsWith('w_') ? await lineMembers(r.hh) : [r.user];
      for (const u of to) add(u, '⏰ เตือน: ' + r.text);
      if (r.date) await run(env, `UPDATE reminders SET active=0 WHERE id=?`, r.id);
    }
    const sets = await all(env, `SELECT s.*, s.user hh FROM settings s`);
    const byHh = Object.fromEntries(sets.map((x) => [x.hh, x]));
    // เตือนจดรายการ
    for (const st of sets) if (st.nudge_on && st.nudge_hour === hour) {
      const [c] = await all(env, `SELECT COUNT(*) n FROM tx WHERE ${M} AND date=?`, st.hh, today);
      if (!c.n) for (const u of await lineMembers(st.hh)) add(u, '🌙 วันนี้ยังไม่ได้จดรายรับรายจ่ายเลย ใช้อะไรไปบ้าง พิมพ์มาได้เลย เช่น "ข้าว 55"');
    }
    // บิลและหนี้ใกล้ถึงกำหนด + เตือนถ้าเงินจะติดลบใน 7 วัน
    const hhs = await all(env, `SELECT DISTINCT user AS hh FROM bills WHERE active=1 UNION SELECT DISTINCT hh FROM debts WHERE active=1 UNION SELECT DISTINCT substr(k,5) FROM kv WHERE k LIKE 'bal:%'`);
    for (const { hh } of hhs) {
      const st = byHh[hh] || { bill_on: 1, bill_hour: 7 };
      if (!st.bill_on || st.bill_hour !== hour) continue;
      const text = [await morning(env, hh, now), await shortWarn(env, all, M, hh, now)].filter(Boolean).join('\n\n');
      if (text) for (const u of await lineMembers(hh)) add(u, text);
    }
    // สรุปวิเคราะห์: วันที่ 1 = ทั้งเดือนที่แล้ว, วันอาทิตย์ = 7 วัน
    const d1 = now.getUTCDate() === 1, sun = now.getUTCDay() === 0;
    if (d1 || sun) for (const st of sets) if (st.report_on && st.report_hour === hour) {
      const [c] = await all(env, `SELECT COUNT(*) n FROM tx WHERE ${M} AND date>=?`, st.hh, ymd(new Date(now - 35 * 864e5)));
      if (!c.n) continue;
      const prevDays = new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), 0)).getUTCDate();
      const text = d1 ? await analyze(env, all, M, st.hh, now, { days: prevDays, end: 1, label: 'เดือนที่แล้ว' }) : await analyze(env, all, M, st.hh, now, { days: 7, label: 'สัปดาห์นี้' });
      for (const u of await lineMembers(st.hh)) add(u, text);
    }
    for (const [u, texts] of box) await line(env, 'push', { to: u, messages: texts.slice(0, 5).map((t) => ({ type: 'text', text: t.slice(0, 4900) })) });
}

