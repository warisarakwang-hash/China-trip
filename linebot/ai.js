// ใช้ AI (Workers AI ฟรี) แปลข้อความที่ไม่ตรงรูปแบบ ให้เป็นคำสั่งของบอท หรือตอบสั้น ๆ
const MODEL = '@cf/meta/llama-4-scout-17b-16e-instruct';
const DAILY_LIMIT = 60; // ต่อบ้านต่อวัน กันโควตาฟรีหมด

const GUIDE = `You turn a Thai user's chat message into ONE command for a money-tracking LINE bot, or a short Thai reply.
Reply with ONLY a JSON object: {"cmd":"<command or empty>","reply":"<short Thai text or empty>"}

Commands the bot understands (use these exact forms):
- spending: "<what> <amount>"   e.g. "ข้าวมันไก่ 60"
- income: "+<amount> <what>"   e.g. "+500 ขายของ"
- pay a monthly bill: "จ่าย <bill name>"
- pay part of a debt: "จ่ายหนี้ <debt name> <amount>"
- set a monthly bill: "บิล <name> <amount> วันที่ <day>"
- add a debt: "หนี้ <name> <amount> ขั้นต่ำ <min> วันที่ <day>"
- one-off planned payment: "แผน <d/m> <name> <amount>"  (money coming in: "+<amount>")
- move a payment: "เลื่อน <name> ไป <d/m>"
- reminder: "เตือน <when, e.g. พรุ่งนี้ 9:00 or 27/12> <text>"
- current money: "เงินตอนนี้ <amount>"
- monthly salary: "เงินเดือน <amount> วันที่ <day>"
- daily budget: "งบวันละ <amount>"
- questions: "พอไหม" (is money enough / can I afford / how much per day), "วันนี้", "สรุป", "หนี้", "บิล", "แผน", "รายการ", "วิเคราะห์", "ตั้งค่า", "ช่วย"
Rules:
- Use names exactly as in the lists of the user's bills and debts below when the message refers to one.
- Half / ครึ่งนึง means half of the amount shown. Compute numbers; never invent an amount that is not stated or derivable — if the amount is missing, leave cmd empty and ask for it in reply.
- Never output delete, wipe or link-reset commands.
- If it is small talk or advice, leave cmd empty and give a kind, practical reply in Thai, at most 2 sentences. Do not recommend loans, credit products or investments.`;

export function safeCmd(cmd) {
  const c = String(cmd || '').trim().slice(0, 120);
  if (!c || /^(ลบ|ยืนยัน|รีเซ็ต|เปลี่ยนลิงก์)/.test(c)) return '';
  return c.replace(/\n.*/s, '');
}

export async function understand(env, all, run, hh, text, ctx) {
  if (!env.AI) return null;
  const k = 'ai:' + hh + ':' + ctx.date;
  const [u] = await all(env, `SELECT v FROM kv WHERE k=?`, k);
  const used = u ? +u.v : 0;
  if (used >= DAILY_LIMIT) return null;
  await run(env, `INSERT OR REPLACE INTO kv (k, v, exp) VALUES (?, ?, 0)`, k, String(used + 1));
  const lists = `Today is ${ctx.date}.\nUser's monthly bills: ${ctx.bills || 'none'}\nUser's debts: ${ctx.debts || 'none'}`;
  try {
    const r = await env.AI.run(MODEL, { messages: [{ role: 'system', content: GUIDE + '\n\n' + lists }, { role: 'user', content: text.slice(0, 500) }], max_tokens: 200, temperature: 0 });
    const txt = typeof r === 'string' ? r : r?.response ?? r?.choices?.[0]?.message?.content ?? '';
    const m = String(typeof txt === 'string' ? txt : JSON.stringify(txt)).match(/\{[\s\S]*\}/);
    if (!m) return null;
    const j = JSON.parse(m[0]);
    return { cmd: safeCmd(j.cmd), reply: String(j.reply || '').slice(0, 400) };
  } catch (e) { console.log('ai text', e && e.message); return null; }
}
