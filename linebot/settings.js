// การตั้งค่าการเตือน + การวิเคราะห์พฤติกรรมการใช้เงิน
export const DEFAULTS = { bill_on: 1, bill_hour: 7, nudge_on: 0, nudge_hour: 20, report_on: 1, report_hour: 19 };
export const SETTINGS_SQL = `CREATE TABLE IF NOT EXISTS settings (user TEXT PRIMARY KEY, bill_on INTEGER, bill_hour INTEGER, nudge_on INTEGER, nudge_hour INTEGER, report_on INTEGER, report_hour INTEGER, onboarded INTEGER DEFAULT 0)`;

const C = { ink: '#10233F', muted: '#6B7A90', blue: '#2D6FD6', green: '#1E9E7A', line: '#E3EAF3', soft: '#E8F0FC' };
const hh2 = (h) => String(h).padStart(2, '0') + ':00';

export async function getSettings(env, all, run, user) {
  let [s] = await all(env, `SELECT * FROM settings WHERE user=?`, user);
  if (!s) { await run(env, `INSERT OR IGNORE INTO settings (user, bill_on, bill_hour, nudge_on, nudge_hour, report_on, report_hour, onboarded) VALUES (?,?,?,?,?,?,?,0)`, user, ...Object.values(DEFAULTS)); [s] = await all(env, `SELECT * FROM settings WHERE user=?`, user); }
  return s;
}

const ROWS = [
  ['bill', '🧾 เตือนบิลและหนี้', 'ก่อนถึงกำหนด 3 วัน'],
  ['nudge', '✍️ เตือนจดรายรับรายจ่าย', 'ถ้าวันนั้นยังไม่ได้จด'],
  ['report', '📊 สรุปวิเคราะห์การใช้เงิน', 'ทุกวันอาทิตย์ + วันที่ 1 ของเดือน'],
];
function row(s, [k, title, sub]) {
  const on = !!s[k + '_on'];
  return { type: 'box', layout: 'vertical', spacing: 'sm', paddingTop: '10px', paddingBottom: '10px', contents: [
    { type: 'text', text: title, weight: 'bold', size: 'sm', color: C.ink },
    { type: 'text', text: sub, size: 'xs', color: C.muted },
    { type: 'box', layout: 'horizontal', spacing: 'sm', contents: [
      { type: 'button', height: 'sm', style: on ? 'primary' : 'secondary', color: on ? C.green : undefined, flex: 1,
        action: { type: 'postback', label: on ? '🔔 เปิดอยู่' : '🔕 ปิดอยู่', data: `set=${k}_on:${on ? 0 : 1}`, displayText: `${on ? 'ปิด' : 'เปิด'}${title.slice(2)}` } },
      { type: 'button', height: 'sm', style: 'secondary', flex: 1,
        action: { type: 'datetimepicker', label: '⏰ ' + hh2(s[k + '_hour']), data: `time=${k}`, mode: 'time', initial: hh2(s[k + '_hour']) } }] }] };
}
export function settingsCard(s, intro) {
  const body = [];
  if (intro) body.push({ type: 'text', text: intro, size: 'sm', color: C.muted, wrap: true });
  ROWS.forEach((r, i) => { if (i || intro) body.push({ type: 'separator', color: C.line }); body.push(row(s, r)); });
  return { type: 'flex', altText: 'ตั้งค่าการเตือน', contents: { type: 'bubble', size: 'mega',
    header: { type: 'box', layout: 'vertical', backgroundColor: C.blue, paddingAll: '16px', contents: [
      { type: 'text', text: '⚙️ ตั้งค่าการเตือน', color: '#FFFFFF', weight: 'bold', size: 'lg' },
      { type: 'text', text: 'กดเพื่อเปิด/ปิด หรือกดเวลาเพื่อเปลี่ยน (เตือนตรงชั่วโมง)', color: '#DCE8FB', size: 'xs' }] },
    body: { type: 'box', layout: 'vertical', paddingAll: '16px', contents: body },
    footer: { type: 'box', layout: 'horizontal', spacing: 'sm', paddingAll: '12px', contents: [
      { type: 'button', style: 'link', height: 'sm', action: { type: 'message', label: 'วิธีใช้', text: 'ช่วย' } },
      { type: 'button', style: 'primary', color: C.blue, height: 'sm', action: { type: 'message', label: 'เสร็จแล้ว ✓', text: 'ตั้งค่าเสร็จแล้ว' } }] } } };
}
export function welcomeCard(name) {
  const step = (n, t, d) => ({ type: 'box', layout: 'horizontal', spacing: 'md', contents: [
    { type: 'box', layout: 'vertical', width: '28px', height: '28px', cornerRadius: '14px', backgroundColor: C.soft, justifyContent: 'center', contents: [{ type: 'text', text: String(n), align: 'center', color: C.blue, weight: 'bold', size: 'sm' }] },
    { type: 'box', layout: 'vertical', flex: 1, contents: [{ type: 'text', text: t, weight: 'bold', size: 'sm', color: C.ink, wrap: true }, { type: 'text', text: d, size: 'xs', color: C.muted, wrap: true }] }] });
  return { type: 'flex', altText: 'ยินดีต้อนรับสู่ Ngern Rao', contents: { type: 'bubble', size: 'mega',
    header: { type: 'box', layout: 'vertical', backgroundColor: C.blue, paddingAll: '18px', contents: [
      { type: 'text', text: `สวัสดี${name ? ' ' + name : ''} 👋`, color: '#FFFFFF', weight: 'bold', size: 'xl', wrap: true },
      { type: 'text', text: 'Ngern Rao ช่วยจดเงิน เตือนจ่าย และดูว่าเงินไปไหน', color: '#DCE8FB', size: 'sm', wrap: true }] },
    body: { type: 'box', layout: 'vertical', spacing: 'lg', paddingAll: '18px', contents: [
      step(1, 'บอกเงินที่มีกับวันเงินเข้า', 'เงินตอนนี้ 3500 · เงินเดือน 25000 วันที่ 25'),
      step(2, 'ตั้งบิลและหนี้ไว้ครั้งเดียว', 'บิล ค่าเน็ต 590 วันที่ 5 · หนี้ บัตร 20000 ขั้นต่ำ 1000 วันที่ 25'),
      step(3, 'ถาม "พอไหม" ได้ทุกเมื่อ', 'บอกว่าใช้ได้วันละเท่าไรจนเงินเข้า และวันไหนเงินจะขาด'),
      step(4, 'จดง่าย ๆ แค่พิมพ์หรือส่งรูป', 'ข้าว 55 · +3000 ขายของ · หรือส่งรูปสลิป/ใบเสร็จ 📷'),
      step(5, 'ใช้ด้วยกันทั้งบ้าน', 'พิมพ์ "เชิญ" ชวนคนในบ้าน ไม่ต้องมี LINE ก็ใช้ได้'),
      { type: 'text', text: '🔒 ไม่ขอรหัสธนาคาร ไม่เก็บรูปและเลขบัญชี ไม่ขายข้อมูล · พิมพ์ "ความเป็นส่วนตัว"', size: 'xxs', color: C.muted, wrap: true }] },
    footer: { type: 'box', layout: 'vertical', paddingAll: '12px', contents: [
      { type: 'button', style: 'primary', color: C.blue, action: { type: 'message', label: 'ต่อไป: ตั้งค่าการเตือน', text: 'ตั้งค่า' } }] } } };
}

// ---------- วิเคราะห์ ----------
const DELIVERY = /(line ?man|ไลน์แมน|shopee ?food|ช้อปปี้ฟู้ด|grab ?food|แกร็บ|robinhood|foodpanda|เดลิเวอรี่)/i;
export async function analyze(env, all, M, hh, now, { days = 7, end = 0, label } = {}) {
  const day = (n) => new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), now.getUTCDate()) - (n + end) * 864e5).toISOString().slice(0, 10);
  const from = day(days - 1), to = day(0), pfrom = day(days * 2 - 1), pto = day(days);
  const cur = await all(env, `SELECT * FROM tx WHERE ${M} AND date BETWEEN ? AND ?`, hh, from, to);
  const prev = await all(env, `SELECT * FROM tx WHERE ${M} AND date BETWEEN ? AND ?`, hh, pfrom, pto);
  const sum = (l, k) => l.filter((t) => t.kind === k).reduce((a, t) => a + t.amt, 0);
  const byCat = (l) => { const o = {}; for (const t of l) if (t.kind === 'out') o[t.cat] = (o[t.cat] || 0) + t.amt; return o; };
  const O = sum(cur, 'out'), I = sum(cur, 'in'), PO = sum(prev, 'out');
  const cc = byCat(cur), pc = byCat(prev);
  const cats = Object.entries(cc).sort((a, b) => b[1] - a[1]);
  const logged = new Set(cur.map((t) => t.date)).size;
  const deliv = cur.filter((t) => t.kind === 'out' && DELIVERY.test(t.note));
  const g = {}; for (const t of cur) if (t.kind === 'out') { const k = t.note.trim(); g[k] = g[k] || { note: k, amt: 0, n: 0 }; g[k].amt += t.amt; g[k].n++; }
  const top = Object.values(g).sort((a, b) => b.amt - a.amt).slice(0, 3);
  const B = (n) => '฿' + Math.round(n).toLocaleString('th-TH');
  label = label || `${days} วันที่ผ่านมา`;
  const wkend = cur.filter((t) => t.kind === 'out' && [0, 6].includes(new Date(t.date + 'T00:00:00Z').getUTCDay())).reduce((a, t) => a + t.amt, 0);
  if (!cur.length) return `📊 สรุป ${label}\nยังไม่มีรายการเลย ลองจดทุกครั้งที่จ่าย เช่น "ข้าว 55" แล้วสัปดาห์หน้าบอทจะวิเคราะห์ให้`;
  const L = [`📊 สรุป ${label}`, '', `ใช้ไป ${B(O)}` + (PO ? ` (${O >= PO ? '▲' : '▼'} ${Math.abs(Math.round((O / PO - 1) * 100))}% จากช่วงก่อน)` : ''), `รับเข้า ${B(I)} · คงเหลือ ${B(I - O)}`, `เฉลี่ยใช้วันละ ${B(O / days)}`];
  if (cats.length) L.push('', 'ใช้มากที่สุด', ...cats.slice(0, 4).map(([c, v]) => `• ${c} ${B(v)} (${Math.round((v / O) * 100)}%)` + (pc[c] ? ` ${v >= pc[c] ? '▲' : '▼'}${Math.abs(Math.round((v / pc[c] - 1) * 100))}%` : '')));
  if (top.length) L.push('', 'รายการที่เงินออกมากสุด', ...top.map((t) => `• ${t.note} ${B(t.amt)}` + (t.n > 1 ? ` (${t.n} ครั้ง)` : '')));
  const tips = [];
  for (const [c, v] of cats) if (pc[c] && v - pc[c] > 500 && v / pc[c] > 1.3) { tips.push(`หมวด${c}เพิ่มขึ้น ${B(v - pc[c])} ลองดูว่าเกิดอะไรขึ้น หรือตั้งงบหมวดนี้ไว้`); break; }
  if (deliv.length >= 3) tips.push(`สั่งเดลิเวอรี่ ${deliv.length} ครั้ง รวม ${B(deliv.reduce((a, t) => a + t.amt, 0))} ถ้าลดลงครึ่งหนึ่งจะเหลือเงินเพิ่มราว ${B(deliv.reduce((a, t) => a + t.amt, 0) / 2)}`);
  if (cc['กิน'] && O && cc['กิน'] / O > 0.45) tips.push('ค่ากินเกินครึ่งของรายจ่าย ลองตั้งงบค่ากินต่อวัน แล้วเช็คกับบอททุกเย็น');
  if (days >= 7 && O && wkend / O > 0.5) tips.push(`ใช้เงินช่วงเสาร์-อาทิตย์ ${Math.round((wkend / O) * 100)}% ของทั้งหมด ลองวางงบเที่ยว/กินนอกบ้านไว้ก่อนถึงวันหยุด`);
  if (I && O > I) tips.push(`ช่วงนี้จ่ายมากกว่ารับ ${B(O - I)} ลองเลื่อนของที่ไม่จำเป็นออกไปก่อน`);
  if (logged < days * 0.6) tips.push(`จดไป ${logged} จาก ${days} วัน จดให้ครบทุกวันจะเห็นภาพจริงชัดขึ้น เปิดเตือนจดตอนเย็นได้ที่ "ตั้งค่า"`);
  if (!tips.length) tips.push('ใช้เงินสม่ำเสมอดี 👍 ลองตั้งเป้าเก็บเงินเพิ่มจากส่วนที่เหลือ');
  L.push('', '💡 คำแนะนำ', ...tips.slice(0, 3).map((t) => '• ' + t));
  return L.join('\n');
}
