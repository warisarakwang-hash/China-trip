import { Buffer } from 'node:buffer';
// อ่านรูปสลิป / ใบเสร็จ / บิล ด้วย Workers AI แล้วคืนข้อมูลที่อ่านได้ (ไม่เก็บรูป)
const MODELS = ['@cf/meta/llama-4-scout-17b-16e-instruct', '@cf/google/gemma-3-12b-it'];
const PROMPT = `You read Thai payment documents. Look at the image and reply with ONLY one JSON object, no other text:
{"type":"slip|receipt|bill|other","amount":number,"date":"YYYY-MM-DD or null","time":"HH:MM or null","payee":"who received the money or shop name, short","items":"what was bought, short Thai, or null","due":"YYYY-MM-DD or null","ref":"transaction reference number or null","incoming":true|false,"category":"one of: กิน, เดินทาง (fuel/transport), บ้าน, สัตว์เลี้ยง, สุขภาพ, บันเทิง, ช้อปปิ้ง, หนี้/ผ่อน, อื่นๆ"}
Rules:
- slip = bank/e-wallet transfer or payment confirmation. receipt = shop receipt or e-receipt. bill = an invoice or utility/phone/credit card bill that still has to be paid (has a due date).
- amount = the total paid (or total due for a bill), a plain number without commas. On fuel/shop receipts use the net total (ยอดเงินสุทธิ / รวม / TOTAL), not points or liters.
- Thai dates use Buddhist years (2569 or 69 = 2026). Convert to Christian year. Thai months: ม.ค.=01 ก.พ.=02 มี.ค.=03 เม.ย.=04 พ.ค.=05 มิ.ย.=06 ก.ค.=07 ส.ค.=08 ก.ย.=09 ต.ค.=10 พ.ย.=11 ธ.ค.=12.
- incoming = true only if the slip clearly shows money received by the person who sent the photo.
- Never include account numbers or ID numbers anywhere.
- If it is not a payment document, use type "other" and amount 0.`;

const b64 = (buf) => Buffer.from(buf).toString('base64'); // เร็วกว่าแปลงเองมาก (จำกัด CPU ของ Workers)

export function parseJson(text) {
  if (!text) return null;
  const m = String(text).match(/\{[\s\S]*\}/);
  if (!m) return null;
  try { return JSON.parse(m[0]); } catch (e) { try { return JSON.parse(m[0].replace(/,\s*}/g, '}')); } catch (e2) { return null; } }
}

export async function readImage(env, buf, mime = 'image/jpeg', today = '') {
  if (!env.AI) throw new Error('no AI binding');
  const url = `data:${mime};base64,${b64(buf)}`;
  let last;
  for (const model of MODELS) {
    try {
      const r = await env.AI.run(model, { messages: [{ role: 'user', content: [{ type: 'text', text: PROMPT + (today ? `\nToday is ${today}.` : '') }, { type: 'image_url', image_url: { url } }] }], max_tokens: 300, temperature: 0 });
      const txt = typeof r === 'string' ? r : r?.response ?? r?.result?.response ?? r?.choices?.[0]?.message?.content ?? '';
      const out = parseJson(typeof txt === 'string' ? txt : JSON.stringify(txt));
      if (out) return { ...out, model };
      last = 'unparsed: ' + JSON.stringify(r).slice(0, 200);
    } catch (e) { last = model + ': ' + (e && e.message); console.log('ai', last); }
  }
  throw new Error(last || 'ai failed');
}

// ทำให้ข้อมูลที่อ่านได้ปลอดภัยและใช้ได้
export function clean(x, todayS) {
  const num = (v) => { const n = parseFloat(String(v ?? '').replace(/[^\d.]/g, '')); return isFinite(n) ? Math.round(n * 100) / 100 : 0; };
  const fixDate = (d) => {
    if (!d || !/^\d{4}-\d{2}-\d{2}$/.test(String(d))) return null;
    let [y, m, dd] = String(d).split('-').map(Number);
    if (y > 2400) y -= 543;
    if (y < 100) y += 2000;
    const s = `${y}-${String(m).padStart(2, '0')}-${String(dd).padStart(2, '0')}`;
    return isNaN(Date.parse(s)) ? null : s;
  };
  const strip = (s, n) => String(s || '').replace(/\b[\dxX*-]{6,}\b/g, '').replace(/\s+/g, ' ').trim().slice(0, n);
  let date = fixDate(x.date);
  const t = Date.parse(todayS);
  if (!date || Date.parse(date) > t + 864e5 || Date.parse(date) < t - 120 * 864e5) date = todayS;
  const cats = ['กิน', 'เดินทาง', 'บ้าน', 'สัตว์เลี้ยง', 'สุขภาพ', 'บันเทิง', 'ช้อปปิ้ง', 'หนี้/ผ่อน', 'อื่นๆ'];
  return {
    type: ['slip', 'receipt', 'bill'].includes(x.type) ? x.type : 'other',
    amount: num(x.amount),
    date,
    time: /^\d{1,2}:\d{2}$/.test(String(x.time || '')) ? x.time : null,
    payee: strip(x.payee, 40),
    items: strip(x.items, 40),
    due: fixDate(x.due),
    ref: String(x.ref || '').replace(/[^\w-]/g, '').slice(0, 40) || null,
    incoming: x.incoming === true,
    category: cats.includes(x.category) ? x.category : 'อื่นๆ',
  };
}
