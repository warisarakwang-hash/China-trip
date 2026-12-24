// "เงินพอไหม" — คาดการณ์เงินคงเหลือล่วงหน้าจากเงินที่มีตอนนี้ รายรับประจำ บิล หนี้ และค่าใช้จ่ายเฉลี่ยต่อวัน
export const FORECAST_SQL = [
  `CREATE TABLE IF NOT EXISTS plans (id INTEGER PRIMARY KEY AUTOINCREMENT, hh TEXT, name TEXT, amt REAL, date TEXT, active INTEGER DEFAULT 1)`,
  `CREATE TABLE IF NOT EXISTS incomes (id INTEGER PRIMARY KEY AUTOINCREMENT, hh TEXT, name TEXT, amt REAL, day INTEGER, active INTEGER DEFAULT 1)`,
];
const TH_M = ['ม.ค.', 'ก.พ.', 'มี.ค.', 'เม.ย.', 'พ.ค.', 'มิ.ย.', 'ก.ค.', 'ส.ค.', 'ก.ย.', 'ต.ค.', 'พ.ย.', 'ธ.ค.'];
const B = (n) => (n < 0 ? '-฿' : '฿') + Math.abs(Math.round(n)).toLocaleString('th-TH');
const iso = (t) => new Date(t).toISOString().slice(0, 10);
const th = (t) => { const d = new Date(t); return d.getUTCDate() + ' ' + TH_M[d.getUTCMonth()]; };
const lastDay = (y, m) => new Date(Date.UTC(y, m + 1, 0)).getUTCDate();
const hits = (day, t) => { const d = new Date(t); return d.getUTCDate() === Math.min(day, lastDay(d.getUTCFullYear(), d.getUTCMonth())); };

export async function kvGet(env, all, k) { const [r] = await all(env, `SELECT v FROM kv WHERE k=?`, k); return r ? r.v : null; }
export async function kvSet(env, run, k, v) { await run(env, `INSERT OR REPLACE INTO kv (k, v, exp) VALUES (?, ?, 0)`, k, String(v)); }

// แปลงวันที่ไทยแบบสั้น: 27/12, 27/12/2569, 27/12/26, 27 ธ.ค., พรุ่งนี้
export function parseDay(str, now) {
  const today = Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), now.getUTCDate());
  str = str.trim();
  if (/^วันนี้$/.test(str)) return iso(today);
  if (/^พรุ่งนี้$/.test(str)) return iso(today + 864e5);
  let m = str.match(/^(\d{1,2})\s*(?:\/|-)\s*(\d{1,2})(?:\s*(?:\/|-)\s*(\d{2,4}))?$/), d, mo, y;
  if (m) { d = +m[1]; mo = +m[2] - 1; y = m[3] ? +m[3] : null; }
  else if ((m = str.match(/^(\d{1,2})\s*(ม\.?ค\.?|ก\.?พ\.?|มี\.?ค\.?|เม\.?ย\.?|พ\.?ค\.?|มิ\.?ย\.?|ก\.?ค\.?|ส\.?ค\.?|ก\.?ย\.?|ต\.?ค\.?|พ\.?ย\.?|ธ\.?ค\.?)(?:\s*(\d{2,4}))?$/))) {
    d = +m[1]; mo = TH_M.findIndex((x) => x.replace(/\./g, '') === m[2].replace(/\./g, '')); y = m[3] ? +m[3] : null;
  } else return null;
  if (mo < 0 || mo > 11 || d < 1 || d > 31) return null;
  if (y !== null) { if (y < 100) y += y > 50 ? 2500 : 2000; if (y > 2400) y -= 543; }
  else { y = now.getUTCFullYear(); if (Date.UTC(y, mo, d) < today) y++; }
  return iso(Date.UTC(y, mo, Math.min(d, lastDay(y, mo))));
}

// สร้างเส้นเงินรายวัน
export async function project(env, all, M, hh, now, days = 45) {
  const today = Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), now.getUTCDate()), todayS = iso(today), ymNow = todayS.slice(0, 7);
  const endT = today + days * 864e5;
  const balRaw = await kvGet(env, all, 'bal:' + hh);
  const bal0 = balRaw ? JSON.parse(balRaw) : null;
  let start = null;
  if (bal0) {
    const [r] = await all(env, `SELECT COALESCE(SUM(CASE WHEN kind='in' THEN amt ELSE -amt END),0) s FROM tx WHERE ${M} AND ts>?`, hh, bal0.ts);
    start = bal0.amt + r.s;
  }
  const moves = JSON.parse((await kvGet(env, all, 'move:' + hh)) || '{}');
  const incomes = await all(env, `SELECT * FROM incomes WHERE hh=? AND active=1 ORDER BY day`, hh);
  const bills = await all(env, `SELECT * FROM bills WHERE user=? AND active=1`, hh);
  const paid = new Set((await all(env, `SELECT bill, ym FROM paid WHERE bill IN (SELECT id FROM bills WHERE user=?)`, hh)).map((r) => r.bill + '|' + r.ym));
  const debts = await all(env, `SELECT * FROM debts WHERE hh=? AND active=1 AND minpay>0 AND day IS NOT NULL AND bal>0`, hh);
  const dpaidNow = {}; for (const r of await all(env, `SELECT debt, SUM(amt) s FROM tx WHERE debt IS NOT NULL AND substr(date,1,7)=? AND debt IN (SELECT id FROM debts WHERE hh=?) GROUP BY debt`, ymNow, hh)) dpaidNow[r.debt] = r.s;
  const plans = await all(env, `SELECT * FROM plans WHERE hh=? AND active=1 AND date>=? AND date<=?`, hh, todayS, iso(endT));
  const [inToday] = await all(env, `SELECT COALESCE(SUM(amt),0) s FROM tx WHERE ${M} AND kind='in' AND date=?`, hh, todayS);
  const months = []; for (let i = 0; i < 3; i++) { const d = new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth() + i, 1)); months.push([d.getUTCFullYear(), d.getUTCMonth()]); }
  const ymOf = (y, m) => `${y}-${String(m + 1).padStart(2, '0')}`;
  const ev = new Map(), put = (t, e) => { if (!ev.has(t)) ev.set(t, []); ev.get(t).push(e); };
  const due = (day, y, m, key) => { const mv = moves[key]; return mv ? Date.parse(mv + 'T00:00:00Z') : Date.UTC(y, m, Math.min(day, lastDay(y, m))); };
  for (const [y, m] of months) {
    const k = ymOf(y, m), cur = k === ymNow;
    for (const b of bills) {
      if (paid.has(b.id + '|' + k)) continue;
      let t = due(b.day, y, m, 'b' + b.id + '|' + k), late = false;
      if (t < today) { if (!cur) continue; t = today; late = true; }
      if (t <= endT) put(t, { name: b.name + (late ? ' (เลยกำหนด)' : ''), amt: -b.amt });
    }
    for (const x of incomes) {
      const t = due(x.day, y, m, 'i' + x.id + '|' + k);
      if (t < today || t > endT || (t === today && inToday.s >= x.amt * 0.5)) continue;
      put(t, { name: x.name, amt: x.amt, income: true });
    }
  }
  for (const d of debts) {
    let left = d.bal;
    if (d.minpay >= d.bal) { // หนี้ก้อนเดียว จ่ายครั้งเดียวตามวันนัด
      const [y, m] = months[0];
      let t = due(d.day, y, m, 'd' + d.id + '|' + ymNow), late = false;
      if (t < today) { t = today; late = true; }
      if (t <= endT) put(t, { name: d.name + (late ? ' (เลยกำหนด)' : ''), amt: -d.bal });
      continue;
    }
    for (const [y, m] of months) {
      const k = ymOf(y, m), cur = k === ymNow;
      let need = d.minpay;
      if (cur) need -= dpaidNow[d.id] || 0;
      need = Math.min(need, left);
      if (need <= 0) continue;
      let t = due(d.day, y, m, 'd' + d.id + '|' + k), late = false;
      if (t < today) { if (!cur) continue; t = today; late = true; }
      if (t > endT) continue;
      put(t, { name: d.name + (late ? ' (เลยกำหนด)' : ''), amt: -need }); left -= need;
    }
  }
  for (const p of plans) put(Date.parse(p.date + 'T00:00:00Z'), { name: p.name, amt: -p.amt, income: p.amt < 0 });
  // ค่าใช้จ่ายทั่วไปต่อวัน: งบที่ตั้งเอง หรือค่าเฉลี่ย 30 วัน (ไม่รวมจ่ายบิล/หนี้)
  const budget = +(await kvGet(env, all, 'daily:' + hh)) || 0;
  const from = iso(today - 30 * 864e5);
  const [sp] = await all(env, `SELECT COALESCE(SUM(amt),0) s, MIN(date) first FROM tx WHERE ${M} AND kind='out' AND bill IS NULL AND debt IS NULL AND date>=? AND date<?`, hh, from, todayS);
  const spanDays = sp.first ? Math.max(1, Math.round((today - Date.parse(sp.first + 'T00:00:00Z')) / 864e5)) : 0;
  const avg = spanDays >= 7 ? sp.s / spanDays : 0;
  const daily = budget || avg;
  // รายรับไม่ประจำ (เช่น ขับรถ ขายของ) เฉลี่ยต่อวัน ไม่นับรายการที่ชื่อตรงกับรายรับประจำ
  const inRows = await all(env, `SELECT note, amt, date FROM tx WHERE ${M} AND kind='in' AND date>=? AND date<?`, hh, from, todayS);
  const irr = inRows.filter((r) => !incomes.some((x) => (r.note || '').includes(x.name)));
  const firstIn = irr.reduce((a, r) => (r.date < a ? r.date : a), todayS);
  const inSpan = Math.round((today - Date.parse(firstIn + 'T00:00:00Z')) / 864e5);
  const extraAvg = inSpan >= 7 ? irr.reduce((a, r) => a + r.amt, 0) / inSpan : 0;
  const extraSet = await kvGet(env, all, 'extra:' + hh);
  const extra = extraSet !== null ? +extraSet : extraAvg;
  const [spentToday] = await all(env, `SELECT COALESCE(SUM(amt),0) s FROM tx WHERE ${M} AND kind='out' AND bill IS NULL AND debt IS NULL AND date=?`, hh, todayS);
  const [gotToday] = await all(env, `SELECT COALESCE(SUM(amt),0) s FROM tx WHERE ${M} AND kind='in' AND date=?`, hh, todayS);

  const rows = [];
  let bal = start ?? 0;
  for (let i = 0; i <= days; i++) {
    const t = today + i * 864e5, e = ev.get(t) || [];
    const spend = i === 0 ? Math.max(0, daily - spentToday.s) : daily;
    const earn = i === 0 ? Math.max(0, extra - gotToday.s) : extra;
    for (const x of e) bal += x.amt;
    bal += earn - spend;
    rows.push({ t, ev: e, spend, earn, bal });
  }
  return { start, incomes, daily, budget, avg, extra, extraAvg, extraSet: extraSet !== null, rows, hasData: spanDays >= 7 };
}

export async function enough(env, all, M, hh, now) {
  const p = await project(env, all, M, hh, now);
  if (p.start === null) return ['💰 เงินพอไหม', '', 'บอกก่อนว่าตอนนี้มีเงินเท่าไร (รวมทุกบัญชีที่ใช้จ่าย)', 'พิมพ์: เงินตอนนี้ 3500', '', 'แล้วตั้งรายรับประจำ เช่น', 'เงินเดือน 25000 วันที่ 25', '', 'บอทจะคำนวณว่าใช้ได้วันละเท่าไรจนเงินเข้า และวันไหนเงินจะขาด'].join('\n');
  const L = ['💰 เงินพอไหม', '', `ตอนนี้มี ${B(p.start)}`];
  // ถึงวันเงินเข้าครั้งถัดไป
  const nextIn = p.rows.findIndex((r, i) => i > 0 && r.ev.some((e) => e.income && e.amt >= 1000));
  const end = nextIn > 0 ? nextIn : Math.min(30, p.rows.length - 1);
  const win = p.rows.slice(0, end);
  const must = win.reduce((a, r) => a + r.ev.filter((e) => e.amt < 0).reduce((x, e) => x - e.amt, 0), 0);
  const got = win.reduce((a, r) => a + r.ev.filter((e) => e.amt > 0).reduce((x, e) => x + e.amt, 0) + r.earn, 0);
  const free = p.start + got - must, perDay = free / Math.max(1, end);
  L.push(nextIn > 0 ? `ก่อน${p.rows[nextIn].ev.find((e) => e.income && e.amt >= 1000).name}เข้า ${th(p.rows[nextIn].t)} (อีก ${nextIn} วัน)` : `ช่วง ${end} วันข้างหน้า (ยังไม่ได้ตั้งรายรับประจำ)`);
  L.push(`ต้องจ่ายบิล/หนี้/แผน ${B(must)}`);
  if (got > 0) L.push(`รายรับที่คาดว่าจะเข้าก่อนนั้น ${B(got)}` + (p.extra ? ` (รวมรายรับไม่ประจำ${p.extraSet ? 'ที่ตั้งไว้' : 'เฉลี่ย'}วันละ ${B(p.extra)})` : ''));
  const items = win.flatMap((r) => r.ev.filter((e) => e.amt < 0).map((e) => `  • ${th(r.t)} ${e.name} ${B(-e.amt)}`));
  L.push(...items.slice(0, 5)); if (items.length > 5) L.push(`  และอีก ${items.length - 5} รายการ`);
  L.push('', perDay >= 0 ? `👉 ใช้ได้วันละไม่เกิน ${B(perDay)}` : `⚠️ เงินไม่พอจ่ายบิล/หนี้ ขาด ${B(-free)}`);
  if (p.daily > 0) L.push(`(ตอนนี้ใช้${p.budget ? 'ตามงบ' : 'เฉลี่ย'}วันละ ${B(p.daily)}${perDay >= 0 ? (p.daily <= perDay ? ' ✅ พอ' : ' ❗ เกินไป ' + B(p.daily - perDay) + '/วัน') : ''})`);
  else L.push('(ยังไม่มีข้อมูลรายจ่ายพอ จดไปสัก 7 วัน หรือตั้ง "งบวันละ 300")');
  if ((p.budget && p.avg > p.budget * 1.15) || (p.extraSet && p.extraAvg && p.extraAvg < p.extra * 0.85)) {
    L.push('', '🔎 เทียบกับของจริงช่วง 30 วัน');
    if (p.budget && p.avg > p.budget * 1.15) L.push(`• ใช้จริงเฉลี่ยวันละ ${B(p.avg)} (งบตั้งไว้ ${B(p.budget)})`);
    if (p.extraSet && p.extraAvg && p.extraAvg < p.extra * 0.85) L.push(`• รายรับไม่ประจำได้จริงเฉลี่ยวันละ ${B(p.extraAvg)} (ตั้งไว้ ${B(p.extra)})`);
    L.push('ถ้าเป็นแบบนี้ต่อ ตัวเลขด้านล่างจะดีเกินจริง');
  }
  // จุดต่ำสุดใน 45 วัน
  const neg = p.rows.find((r) => r.bal < 0), low = p.rows.reduce((a, r) => (r.bal < a.bal ? r : a), p.rows[0]);
  L.push('', `📉 45 วันข้างหน้า ต่ำสุด ${B(low.bal)} วันที่ ${th(low.t)}`);
  if (neg) {
    const before = p.rows.filter((r) => r.t <= neg.t).flatMap((r) => r.ev.filter((e) => e.amt < 0).map((e) => ({ ...e, t: r.t }))).sort((a, b) => a.amt - b.amt);
    L.push(`⚠️ เงินจะเริ่มติดลบ ${th(neg.t)}`);
    if (before.length) L.push('ลองคุยขอเลื่อนหรือแบ่งจ่ายก้อนใหญ่ก่อนวันนั้น (พิมพ์ "เลื่อน ชื่อบิล ไป 5/1"):', ...before.slice(0, 3).map((e) => `• ${e.name} ${B(-e.amt)} (${th(e.t)})`));
    if (p.daily > 0) L.push(`หรือลดใช้จ่ายทั่วไปลงวันละ ${B(Math.ceil(-neg.bal / Math.max(1, (neg.t - p.rows[0].t) / 864e5 + 1)))}`);
  } else L.push('✅ ไม่มีวันไหนติดลบ');
  const up = p.rows.slice(1, 8).flatMap((r) => r.ev.map((e) => `• ${th(r.t)} ${e.name} ${e.amt > 0 ? '+' : ''}${B(e.amt)}`));
  if (up.length) L.push('', '7 วันนี้', ...up);
  L.push('', 'อัปเดตเงินที่มี: เงินตอนนี้ 3500');
  return L.join('\n');
}

// สรุปสั้นสำหรับเตือนตอนเช้า: คืน null ถ้าไม่มีอะไรน่ากังวลใน 7 วัน
export async function shortWarn(env, all, M, hh, now) {
  const p = await project(env, all, M, hh, now, 7);
  if (p.start === null) return null;
  const neg = p.rows.find((r) => r.bal < 0);
  return neg ? `⚠️ เงินอาจติดลบวันที่ ${th(neg.t)} (ราว ${B(neg.bal)}) พิมพ์ "พอไหม" ดูวิธีแก้` : null;
}
