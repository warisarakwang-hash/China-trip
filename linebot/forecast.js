// "เงินพอไหม" — คาดการณ์เงินคงเหลือล่วงหน้าจากเงินที่มีตอนนี้ รายรับประจำ บิล หนี้ และค่าใช้จ่ายเฉลี่ยต่อวัน
export const FORECAST_SQL = [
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

// สร้างเส้นเงินรายวัน
export async function project(env, all, M, hh, now, days = 45) {
  const today = Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), now.getUTCDate()), todayS = iso(today), ymNow = todayS.slice(0, 7);
  const balRaw = await kvGet(env, all, 'bal:' + hh);
  const bal0 = balRaw ? JSON.parse(balRaw) : null;
  let start = null;
  if (bal0) {
    const [r] = await all(env, `SELECT COALESCE(SUM(CASE WHEN kind='in' THEN amt ELSE -amt END),0) s FROM tx WHERE ${M} AND ts>?`, hh, bal0.ts);
    start = bal0.amt + r.s;
  }
  const incomes = await all(env, `SELECT * FROM incomes WHERE hh=? AND active=1 ORDER BY day`, hh);
  const bills = await all(env, `SELECT * FROM bills WHERE user=? AND active=1`, hh);
  const paid = new Set((await all(env, `SELECT bill FROM paid WHERE ym=? AND bill IN (SELECT id FROM bills WHERE user=?)`, ymNow, hh)).map((r) => r.bill));
  const debts = await all(env, `SELECT * FROM debts WHERE hh=? AND active=1 AND minpay>0 AND day IS NOT NULL`, hh);
  const dpaid = {};
  for (const d of debts) { const [p] = await all(env, `SELECT COALESCE(SUM(amt),0) s FROM tx WHERE debt=? AND substr(date,1,7)=?`, d.id, ymNow); dpaid[d.id] = p.s; }
  const [inToday] = await all(env, `SELECT COALESCE(SUM(amt),0) s FROM tx WHERE ${M} AND kind='in' AND date=?`, hh, todayS);
  // ค่าใช้จ่ายทั่วไปต่อวัน: งบที่ตั้งเอง หรือค่าเฉลี่ย 30 วัน (ไม่รวมจ่ายบิล/หนี้)
  const budget = +(await kvGet(env, all, 'daily:' + hh)) || 0;
  const from = iso(today - 30 * 864e5);
  const [sp] = await all(env, `SELECT COALESCE(SUM(amt),0) s, COUNT(DISTINCT date) n, MIN(date) first FROM tx WHERE ${M} AND kind='out' AND bill IS NULL AND debt IS NULL AND date>=? AND date<?`, hh, from, todayS);
  const spanDays = sp.first ? Math.max(1, Math.round((today - Date.parse(sp.first + 'T00:00:00Z')) / 864e5)) : 0;
  const avg = spanDays >= 7 ? sp.s / spanDays : 0;
  const daily = budget || avg;
  const [spentToday] = await all(env, `SELECT COALESCE(SUM(amt),0) s FROM tx WHERE ${M} AND kind='out' AND bill IS NULL AND debt IS NULL AND date=?`, hh, todayS);

  const rows = [];
  let bal = start ?? 0;
  for (let i = 0; i <= days; i++) {
    const t = today + i * 864e5, ev = [];
    const sameMonth = iso(t).slice(0, 7) === ymNow;
    for (const x of incomes) if (hits(x.day, t) && (i > 0 || inToday.s < x.amt * 0.5)) ev.push({ name: x.name, amt: x.amt });
    for (const b of bills) {
      const isDue = hits(b.day, t);
      if (i === 0 && !paid.has(b.id) && new Date(today).getUTCDate() > Math.min(b.day, lastDay(now.getUTCFullYear(), now.getUTCMonth()))) ev.push({ name: b.name + ' (เลยกำหนด)', amt: -b.amt });
      else if (isDue && !(sameMonth && paid.has(b.id))) ev.push({ name: b.name, amt: -b.amt });
    }
    for (const d of debts) {
      const left = sameMonth ? Math.max(0, d.minpay - dpaid[d.id]) : d.minpay;
      if (i === 0 && left > 0 && new Date(today).getUTCDate() > Math.min(d.day, lastDay(now.getUTCFullYear(), now.getUTCMonth()))) ev.push({ name: d.name + ' (เลยกำหนด)', amt: -left });
      else if (hits(d.day, t) && left > 0) ev.push({ name: d.name, amt: -Math.min(left, d.bal) });
    }
    const spend = i === 0 ? Math.max(0, daily - spentToday.s) : daily;
    for (const e of ev) bal += e.amt;
    bal -= spend;
    rows.push({ t, ev, spend, bal });
  }
  return { start, incomes, daily, budget, avg, rows, hasData: spanDays >= 7 };
}

export async function enough(env, all, M, hh, now) {
  const p = await project(env, all, M, hh, now);
  if (p.start === null) return ['💰 เงินพอไหม', '', 'บอกก่อนว่าตอนนี้มีเงินเท่าไร (รวมทุกบัญชีที่ใช้จ่าย)', 'พิมพ์: เงินตอนนี้ 3500', '', 'แล้วตั้งรายรับประจำ เช่น', 'เงินเดือน 25000 วันที่ 25', '', 'บอทจะคำนวณว่าใช้ได้วันละเท่าไรจนเงินเข้า และวันไหนเงินจะขาด'].join('\n');
  const L = ['💰 เงินพอไหม', '', `ตอนนี้มี ${B(p.start)}`];
  // ถึงวันเงินเข้าครั้งถัดไป
  const nextIn = p.rows.findIndex((r, i) => i > 0 && r.ev.some((e) => e.amt > 0));
  const end = nextIn > 0 ? nextIn : Math.min(30, p.rows.length - 1);
  const win = p.rows.slice(0, end);
  const must = win.reduce((a, r) => a + r.ev.filter((e) => e.amt < 0).reduce((x, e) => x - e.amt, 0), 0);
  const free = p.start - must, perDay = free / Math.max(1, end);
  L.push(nextIn > 0 ? `ก่อน${p.rows[nextIn].ev.find((e) => e.amt > 0).name}เข้า ${th(p.rows[nextIn].t)} (อีก ${nextIn} วัน)` : `ช่วง ${end} วันข้างหน้า (ยังไม่ได้ตั้งรายรับประจำ)`);
  L.push(`ต้องจ่ายบิล/หนี้ ${B(must)}`);
  const items = win.flatMap((r) => r.ev.filter((e) => e.amt < 0).map((e) => `  • ${th(r.t)} ${e.name} ${B(-e.amt)}`));
  L.push(...items.slice(0, 5)); if (items.length > 5) L.push(`  และอีก ${items.length - 5} รายการ`);
  L.push('', perDay >= 0 ? `👉 ใช้ได้วันละไม่เกิน ${B(perDay)}` : `⚠️ เงินไม่พอจ่ายบิล/หนี้ ขาด ${B(-free)}`);
  if (p.daily > 0) L.push(`(ตอนนี้ใช้${p.budget ? 'ตามงบ' : 'เฉลี่ย'}วันละ ${B(p.daily)}${perDay >= 0 ? (p.daily <= perDay ? ' ✅ พอ' : ' ❗ เกินไป ' + B(p.daily - perDay) + '/วัน') : ''})`);
  else L.push('(ยังไม่มีข้อมูลรายจ่ายพอ จดไปสัก 7 วัน หรือตั้ง "งบวันละ 300")');
  // จุดต่ำสุดใน 45 วัน
  const neg = p.rows.find((r) => r.bal < 0), low = p.rows.reduce((a, r) => (r.bal < a.bal ? r : a), p.rows[0]);
  L.push('', `📉 45 วันข้างหน้า ต่ำสุด ${B(low.bal)} วันที่ ${th(low.t)}`);
  if (neg) {
    const before = p.rows.filter((r) => r.t <= neg.t).flatMap((r) => r.ev.filter((e) => e.amt < 0).map((e) => ({ ...e, t: r.t }))).sort((a, b) => a.amt - b.amt);
    L.push(`⚠️ เงินจะเริ่มติดลบ ${th(neg.t)}`);
    if (before.length) L.push('ลองคุยขอเลื่อนหรือแบ่งจ่ายก้อนใหญ่ก่อนวันนั้น:', ...before.slice(0, 3).map((e) => `• ${e.name} ${B(-e.amt)} (${th(e.t)})`));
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
