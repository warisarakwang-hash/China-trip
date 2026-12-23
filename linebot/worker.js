// บอทเงิน (LINE) — Cloudflare Worker + D1
// จดรายรับรายจ่าย ตั้งบิลรายเดือน และเตือนตอนเช้าเมื่อมีบิลใกล้ถึงกำหนด
// Secrets (ตั้งใน Cloudflare เอง): LINE_CHANNEL_SECRET, LINE_CHANNEL_ACCESS_TOKEN
// Binding: DB (D1)

import { APP_HTML } from './app.js';

const TZ_OFFSET = 7 * 3600 * 1000; // Asia/Bangkok
const REMIND_DAYS = 3;

const SCHEMA = [
  `CREATE TABLE IF NOT EXISTS users (id TEXT PRIMARY KEY, created INTEGER)`,
  `CREATE TABLE IF NOT EXISTS tx (id INTEGER PRIMARY KEY AUTOINCREMENT, user TEXT, ts INTEGER, date TEXT, kind TEXT, amt REAL, note TEXT, cat TEXT, bill INTEGER)`,
  `CREATE INDEX IF NOT EXISTS tx_user_date ON tx (user, date)`,
  `CREATE TABLE IF NOT EXISTS bills (id INTEGER PRIMARY KEY AUTOINCREMENT, user TEXT, name TEXT, amt REAL, day INTEGER, active INTEGER DEFAULT 1)`,
  `CREATE TABLE IF NOT EXISTS paid (bill INTEGER, ym TEXT, PRIMARY KEY (bill, ym))`,
  `CREATE TABLE IF NOT EXISTS kv (k TEXT PRIMARY KEY, v TEXT, exp INTEGER)`,
];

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
  if (/^(วันนี้|today)$/.test(low)) return { cmd: 'today' };
  if (/^(สรุป|เดือนนี้|summary)$/.test(low)) return { cmd: 'summary' };
  if (/^(บิล|bills?)$/.test(low)) return { cmd: 'bills' };
  if (/^(ลบ|ลบล่าสุด|undo|ยกเลิก)$/.test(low)) return { cmd: 'undo' };
  if (/^(จด|บันทึก)$/.test(low)) return { cmd: 'howlog' };
  if (/^(ตั้งบิล|เพิ่มบิล)$/.test(low)) return { cmd: 'howbill' };
  if (/^(รายการ|ล่าสุด|list)$/.test(low)) return { cmd: 'list' };
  let m;
  if ((m = t.match(/^ลบบิล\s+(.+)$/))) return { cmd: 'delbill', name: m[1].trim() };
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
  '',
  'บิลรายเดือน',
  '• ตั้งบิล: บิล ค่าเน็ต 590 วันที่ 5',
  '• จ่ายแล้ว: จ่าย ค่าเน็ต',
  '• ดูบิล: บิล',
  '• ลบบิล: ลบบิล ค่าเน็ต',
  '',
  'ทุกเช้า 7 โมง บอทจะเตือนถ้ามีบิลถึงกำหนดภายใน 3 วัน',
].join('\n');

// ---------- cards ----------
const C = { ink: '#10233F', muted: '#6B7A90', out: '#2D6FD6', in: '#1E9E7A', line: '#E3EAF3' };
const kv = (k, v) => ({ type: 'box', layout: 'horizontal', contents: [
  { type: 'text', text: k, size: 'sm', color: C.muted, flex: 2 },
  { type: 'text', text: v, size: 'sm', color: C.ink, align: 'end', flex: 5, wrap: true }] });
export function txCard(t, todayOut) {
  const isIn = t.kind === 'in', col = isIn ? C.in : C.out;
  const d = bkk(t.ts);
  const when = `${d.getUTCDate()} ${TH_M[d.getUTCMonth()]} ${d.getUTCFullYear() + 543} ${String(d.getUTCHours()).padStart(2, '0')}:${String(d.getUTCMinutes()).padStart(2, '0')}`;
  return { type: 'flex', altText: `จดแล้ว ${isIn ? 'รับ' : 'จ่าย'} ${baht(t.amt)} ${t.note}`, contents: {
    type: 'bubble', size: 'kilo',
    body: { type: 'box', layout: 'vertical', spacing: 'md', paddingAll: '18px', contents: [
      { type: 'box', layout: 'horizontal', alignItems: 'center', contents: [
        { type: 'text', text: '✅ จดแล้ว', weight: 'bold', color: C.in, size: 'md', flex: 1 },
        { type: 'box', layout: 'vertical', backgroundColor: col, cornerRadius: '12px', paddingStart: '10px', paddingEnd: '10px', paddingTop: '3px', paddingBottom: '3px', flex: 0,
          contents: [{ type: 'text', text: isIn ? 'รายรับ' : 'รายจ่าย', color: '#FFFFFF', size: 'xs', weight: 'bold' }] }] },
      { type: 'box', layout: 'horizontal', contents: [
        { type: 'text', text: t.note, weight: 'bold', size: 'lg', color: C.ink, wrap: true, flex: 3 },
        { type: 'text', text: baht(t.amt), weight: 'bold', size: 'lg', color: col, align: 'end', flex: 2 }] },
      { type: 'separator', color: C.line },
      kv('หมวด', t.cat), kv('วันที่', when),
      ...(todayOut != null ? [kv('วันนี้ใช้ไป', baht(todayOut))] : []) ] },
    footer: { type: 'box', layout: 'horizontal', paddingAll: '10px', contents: [
      { type: 'button', style: 'secondary', height: 'sm', action: { type: 'postback', label: '🗑 ลบรายการนี้', data: 'del=' + t.id, displayText: 'ลบ ' + t.note + ' ' + t.amt } }] } } };
}

// ---------- data ----------
async function ensure(env) {
  if (env.__ready) return;
  await env.DB.batch(SCHEMA.map((s) => env.DB.prepare(s)));
  env.__ready = true;
}
const all = async (env, sql, ...a) => (await env.DB.prepare(sql).bind(...a).all()).results || [];
const run = (env, sql, ...a) => env.DB.prepare(sql).bind(...a).run();

async function findBill(env, user, name) {
  const bills = await all(env, `SELECT * FROM bills WHERE user=? AND active=1`, user);
  const n = name.replace(/\s+/g, '').toLowerCase();
  return bills.find((b) => b.name.replace(/\s+/g, '').toLowerCase() === n) || bills.find((b) => b.name.replace(/\s+/g, '').toLowerCase().includes(n));
}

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
export async function handle(env, user, text, now = bkk()) {
  await ensure(env);
  await run(env, `INSERT OR IGNORE INTO users (id, created) VALUES (?, ?)`, user, Date.now());
  const c = parse(text);
  const date = ymd(now);
  switch (c.cmd) {
    case 'help': return HELP;
    case 'howlog': return '✍️ พิมพ์ชื่อรายการตามด้วยยอดได้เลย\n\nรายจ่าย: ข้าว 55\nรายรับ: +3000 เงินเดือน\nระบุหมวดเอง: ของขวัญ 300 #ให้คนอื่น';
    case 'howbill': return '🧾 ตั้งบิลรายเดือน พิมพ์แบบนี้\n\nบิล ค่าเน็ต 590 วันที่ 5\n\nบอทจะเตือนตอน 7 โมงเช้าเมื่อใกล้ถึงวัน จ่ายแล้วพิมพ์ "จ่าย ค่าเน็ต"';
    case 'list': {
      const rows = await all(env, `SELECT * FROM tx WHERE user=? ORDER BY id DESC LIMIT 10`, user);
      if (!rows.length) return 'ยังไม่มีรายการ ลองพิมพ์ "ข้าว 55"';
      return ['🧾 10 รายการล่าสุด', ...rows.map((r) => `${thDate(r.date)}  ${r.kind === 'in' ? '＋' : '－'}${baht(r.amt)}  ${r.note}`)].join('\n');
    }
    case 'error': return c.msg;
    case 'unknown': return 'ไม่เข้าใจข้อความนี้ 🙏 ลองพิมพ์ เช่น "ข้าว 55" หรือพิมพ์ "ช่วย" เพื่อดูวิธีใช้';
    case 'add': {
      if (!(c.amt > 0)) return 'จำนวนเงินต้องมากกว่า 0';
      const ts = now.getTime() - TZ_OFFSET;
      await run(env, `INSERT INTO tx (user, ts, date, kind, amt, note, cat) VALUES (?,?,?,?,?,?,?)`, user, ts, date, c.kind, c.amt, c.note, c.cat);
      const [t] = await all(env, `SELECT * FROM tx WHERE user=? ORDER BY id DESC LIMIT 1`, user);
      const [s] = await all(env, `SELECT COALESCE(SUM(CASE WHEN kind='out' THEN amt END),0) o FROM tx WHERE user=? AND date=?`, user, date);
      return txCard(t, s.o);
    }
    case 'undo': {
      const [last] = await all(env, `SELECT * FROM tx WHERE user=? ORDER BY id DESC LIMIT 1`, user);
      if (!last) return 'ยังไม่มีรายการให้ลบ';
      await run(env, `DELETE FROM tx WHERE id=?`, last.id);
      if (last.bill) await run(env, `DELETE FROM paid WHERE bill=? AND ym=?`, last.bill, last.date.slice(0, 7));
      return `🗑️ ลบแล้ว: ${last.kind === 'in' ? 'รับ' : 'จ่าย'} ${baht(last.amt)} · ${last.note} (${thDate(last.date)})`;
    }
    case 'today': {
      const rows = await all(env, `SELECT * FROM tx WHERE user=? AND date=? ORDER BY id`, user, date);
      const o = rows.filter((r) => r.kind === 'out').reduce((a, r) => a + r.amt, 0), i = rows.filter((r) => r.kind === 'in').reduce((a, r) => a + r.amt, 0);
      const due = (await billStatus(env, user, now)).filter((b) => !b.paid && b.left <= REMIND_DAYS);
      const lines = [`📅 วันนี้ ${thDate(date)}`];
      lines.push(rows.length ? rows.map((r) => `${r.kind === 'in' ? '＋' : '－'} ${baht(r.amt)} ${r.note}`).join('\n') : 'ยังไม่มีรายการ');
      lines.push(`รวมจ่าย ${baht(o)}` + (i ? ` · รับ ${baht(i)}` : ''));
      if (due.length) lines.push('', '⏰ บิลที่ใกล้ถึง', ...due.map((b) => `• ${b.name} ${baht(b.amt)} · ${whenText(b.left)}`));
      return lines.join('\n');
    }
    case 'summary': {
      const k = ym(now);
      const rows = await all(env, `SELECT kind, cat, SUM(amt) s FROM tx WHERE user=? AND substr(date,1,7)=? GROUP BY kind, cat ORDER BY s DESC`, user, k);
      const out = rows.filter((r) => r.kind === 'out'), inn = rows.filter((r) => r.kind === 'in');
      const O = out.reduce((a, r) => a + r.s, 0), I = inn.reduce((a, r) => a + r.s, 0);
      const bills = await billStatus(env, user, now), left = bills.filter((b) => !b.paid);
      const lines = [`📊 สรุป ${TH_M[now.getUTCMonth()]} ${now.getUTCFullYear() + 543}`, `รับ ${baht(I)} · จ่าย ${baht(O)}`, `คงเหลือ ${baht(I - O)}`];
      if (out.length) lines.push('', 'จ่ายตามหมวด', ...out.map((r) => `• ${r.cat} ${baht(r.s)} (${Math.round((r.s / O) * 100)}%)`));
      if (bills.length) lines.push('', `บิลเดือนนี้ จ่ายแล้ว ${bills.length - left.length}/${bills.length}` + (left.length ? ` · ยังเหลือ ${baht(left.reduce((a, b) => a + b.amt, 0))}` : ' ✅'));
      return lines.join('\n');
    }
    case 'bills': {
      const bills = await billStatus(env, user, now);
      if (!bills.length) return 'ยังไม่มีบิล ลองพิมพ์ "บิล ค่าเน็ต 590 วันที่ 5"';
      return ['🧾 บิลรายเดือน', ...bills.map((b) => `${b.paid ? '✅' : '⬜'} ${b.name} ${baht(b.amt)} · วันที่ ${b.day}` + (b.paid ? '' : ` (${whenText(b.left)})`))].join('\n');
    }
    case 'addbill': {
      const old = await findBill(env, user, c.name);
      if (old && old.name === c.name) { await run(env, `UPDATE bills SET amt=?, day=? WHERE id=?`, c.amt, c.day, old.id); return `✏️ แก้บิล ${c.name} เป็น ${baht(c.amt)} วันที่ ${c.day}`; }
      const r = await run(env, `INSERT INTO bills (user, name, amt, day) VALUES (?,?,?,?)`, user, c.name, c.amt, c.day);
      const passed = c.day < now.getUTCDate();
      if (passed) { const [nb] = await all(env, `SELECT id FROM bills WHERE user=? ORDER BY id DESC LIMIT 1`, user); await run(env, `INSERT OR IGNORE INTO paid (bill, ym) VALUES (?, ?)`, nb.id, ym(now)); }
      return `🧾 ตั้งบิลแล้ว: ${c.name} ${baht(c.amt)} ทุกวันที่ ${c.day}` + (passed ? '\nเดือนนี้เลยวันแล้ว เริ่มเตือนเดือนหน้า' : '') + `\nจ่ายแล้วพิมพ์ "จ่าย ${c.name}"`;
    }
    case 'paybill': {
      const b = await findBill(env, user, c.name);
      if (!b) return `ไม่เจอบิล "${c.name}" พิมพ์ "บิล" เพื่อดูรายการ`;
      const k = ym(now);
      const r = await run(env, `INSERT OR IGNORE INTO paid (bill, ym) VALUES (?, ?)`, b.id, k);
      if (!(r.meta && r.meta.changes)) return `บิล ${b.name} เดือนนี้จ่ายไปแล้ว ✅`;
      await run(env, `INSERT INTO tx (user, ts, date, kind, amt, note, cat, bill) VALUES (?,?,?,?,?,?,?,?)`, user, Date.now(), date, 'out', b.amt, b.name, guessCat(b.name) === 'อื่นๆ' ? 'บิล' : guessCat(b.name), b.id);
      return `✅ จ่ายบิล ${b.name} ${baht(b.amt)} แล้ว (จดเป็นรายจ่ายให้ด้วย)`;
    }
    case 'delbill': {
      const b = await findBill(env, user, c.name);
      if (!b) return `ไม่เจอบิล "${c.name}"`;
      await run(env, `UPDATE bills SET active=0 WHERE id=?`, b.id);
      return `🗑️ ลบบิล ${b.name} แล้ว`;
    }
  }
  return 'ไม่เข้าใจข้อความนี้ 🙏';
}

export async function delTx(env, user, id) {
  await ensure(env);
  const [t] = await all(env, `SELECT * FROM tx WHERE id=? AND user=?`, +id, user);
  if (!t) return 'รายการนี้ถูกลบไปแล้ว';
  await run(env, `DELETE FROM tx WHERE id=?`, t.id);
  if (t.bill) await run(env, `DELETE FROM paid WHERE bill=? AND ym=?`, t.bill, t.date.slice(0, 7));
  return `🗑️ ลบแล้ว: ${t.kind === 'in' ? 'รับ' : 'จ่าย'} ${baht(t.amt)} · ${t.note}`;
}

// ข้อความเตือนตอนเช้า (null = ไม่ต้องส่ง เพื่อประหยัดโควตาข้อความ)
export async function morning(env, user, now = bkk()) {
  const due = (await billStatus(env, user, now)).filter((b) => !b.paid && b.left <= REMIND_DAYS);
  if (!due.length) return null;
  const total = due.reduce((a, b) => a + b.amt, 0);
  return ['☀️ อรุณสวัสดิ์ บิลที่ใกล้ถึง', ...due.map((b) => `• ${b.name} ${baht(b.amt)} · ${whenText(b.left)}`), `รวม ${baht(total)}`, '', 'จ่ายแล้วพิมพ์ "จ่าย ชื่อบิล"'].join('\n');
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
}
const asMsg = (m) => typeof m === 'string' ? { type: 'text', text: m.slice(0, 4900) } : m;
const reply = (env, token, m) => line(env, 'reply', { replyToken: token, messages: [asMsg(m)] });

async function sign(env, user) {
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
  await ensure(env);
  const now = bkk(), cur = ym(now), k = /^\d{4}-\d{2}$/.test(m || '') ? m : cur;
  const tx = await all(env, `SELECT id, date, kind, amt, note, cat FROM tx WHERE user=? AND substr(date,1,7)=? ORDER BY date DESC, id DESC`, user, k);
  const out = tx.filter((t) => t.kind === 'out').reduce((a, t) => a + t.amt, 0), inn = tx.filter((t) => t.kind === 'in').reduce((a, t) => a + t.amt, 0);
  const cm = {}; for (const t of tx) if (t.kind === 'out') cm[t.cat] = (cm[t.cat] || 0) + t.amt;
  const [y, mo] = k.split('-').map(Number), last6 = [];
  for (let i = 5; i >= 0; i--) {
    const d = new Date(Date.UTC(y, mo - 1 - i, 1)), kk = ym(d);
    const [r] = await all(env, `SELECT COALESCE(SUM(CASE WHEN kind='out' THEN amt END),0) o, COALESCE(SUM(CASE WHEN kind='in' THEN amt END),0) i FROM tx WHERE user=? AND substr(date,1,7)=?`, user, kk);
    last6.push({ ym: kk, out: r.o, in: r.i });
  }
  const days = k === cur ? now.getUTCDate() : new Date(Date.UTC(y, mo, 0)).getUTCDate();
  const bills = k === cur ? (await billStatus(env, user, now)).map((b) => ({ name: b.name, amt: b.amt, day: b.day, paid: b.paid })) : [];
  return { ym: k, now: cur, days, totals: { out, in: inn }, cats: Object.entries(cm).map(([cat, s]) => ({ cat, s })).sort((a, b) => b.s - a.s), last6, tx, bills };
}
function appButton(link, label = '📱 เปิดแอป Ngern Rao') {
  return { type: 'button', style: 'primary', color: '#2D6FD6', height: 'sm', action: { type: 'uri', label, uri: link } };
}

const MENU_IMG = 'https://raw.githubusercontent.com/warisarakwang-hash/China-trip/main/linebot/richmenu.png';
const area = (x, y, w, h, text) => ({ bounds: { x, y, width: w, height: h }, action: { type: 'message', text } });
async function setupMenu(env) {
  const H = { Authorization: 'Bearer ' + (await token(env)) };
  const old = await (await fetch('https://api.line.me/v2/bot/richmenu/list', { headers: H })).json();
  const body = { size: { width: 2500, height: 1686 }, selected: true, name: 'ngern-rao-main', chatBarText: 'เมนู', areas: [
    area(0, 0, 1250, 1027, 'จด'), area(1250, 0, 607, 527, 'วันนี้'), area(1857, 0, 643, 527, 'สรุป'),
    area(1250, 527, 607, 500, 'บิล'), area(1857, 527, 643, 500, 'รายการ'),
    area(0, 1027, 1250, 659, 'ตั้งบิล'), area(1250, 1027, 607, 659, 'ลบ'), area(1857, 1027, 643, 659, 'ช่วย')] };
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
  async fetch(req, env) {
    const url = new URL(req.url);
    if (req.method === 'GET' && url.pathname === '/setup-richmenu') return new Response(await setupMenu(env));
    if (url.pathname === '/app') return new Response(APP_HTML, { headers: { 'Content-Type': 'text/html; charset=utf-8', 'Cache-Control': 'no-store' } });
    if (url.pathname.startsWith('/api/')) {
      const user = await authed(env, url);
      if (!user) return new Response('unauthorized', { status: 401 });
      if (url.pathname === '/api/data') return Response.json(await apiData(env, user, url.searchParams.get('m')));
      if (url.pathname === '/api/del' && req.method === 'POST') return Response.json({ msg: await delTx(env, user, url.searchParams.get('id')) });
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
        if (ev.type === 'follow') await reply(env, ev.replyToken, 'สวัสดี 👋 บอทช่วยจดรายรับรายจ่ายและเตือนบิล\n\n' + HELP);
        else if (ev.type === 'message' && ev.message.type === 'text') {
          let out = await handle(env, user, ev.message.text);
          if (typeof out === 'string' && /^(📊|🧾 10|🧾 บิล|📅)/.test(out)) {
            const link = await appLink(env, user, new URL(req.url).origin);
            out = { type: 'flex', altText: out.slice(0, 300), contents: { type: 'bubble', size: 'kilo',
              body: { type: 'box', layout: 'vertical', paddingAll: '18px', contents: [{ type: 'text', text: out, wrap: true, size: 'sm', color: '#10233F' }] },
              footer: { type: 'box', layout: 'vertical', paddingAll: '10px', contents: [appButton(link, '📱 ดูกราฟและรายการทั้งหมด')] } } };
          }
          await reply(env, ev.replyToken, out);
        }
        else if (ev.type === 'postback' && /^del=\d+$/.test(ev.postback.data)) await reply(env, ev.replyToken, await delTx(env, user, ev.postback.data.slice(4)));
        else if (ev.type === 'message') await reply(env, ev.replyToken, 'ตอนนี้ยังอ่านรูปสลิปไม่ได้ 🙏 พิมพ์ยอดแทนนะ เช่น "ข้าว 55"');
      } catch (e) {
        console.log('error', e && e.stack);
        await reply(env, ev.replyToken, 'ขอโทษ ระบบมีปัญหา ลองใหม่อีกครั้งนะ');
      }
    }
    return new Response('ok');
  },
  async scheduled(_ev, env) {
    await ensure(env);
    const users = await all(env, `SELECT DISTINCT user FROM bills WHERE active=1`);
    for (const { user } of users) {
      const text = await morning(env, user);
      if (text) await line(env, 'push', { to: user, messages: [{ type: 'text', text }] });
    }
  },
};
