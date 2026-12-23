// Payment reminder for เงินเรา, sky blue Gen Z look. Data comes from the feed (data.json), ticks are kept on the phone.
const FULL = { maxWidth: "infinity", maxHeight: "infinity" };
const system = ({ ground = { light: "#FFFFFF", dark: "#1F1F1F" }, well = { light: "#F4F4F4", dark: "#2C2C2C" }, ink = { light: "#1A1A1A", dark: "#EFEFEF" }, gray = { light: "#1A1A1AB3", dark: "#EFEFEFB3" }, accent = ink, muted = { light: "#1A1A1A9E", dark: "#EFEFEF8C" } } = {}) => {
  const t = (s, font, weight, o = {}) => Text(String(s), { font, weight, color: ink, lineLimit: 1, ...o }), pill = (label, color, { icon, font = 15, ...o }) => HStack({ spacing: 6, clip: "capsule", ...o }, icon ? Icon(icon, { font: 17, weight: "semibold", color }) : null, t(label, font, "semibold", { color, padding: { trailing: icon ? 4 : 0 } }));
  return { ground, well, ink, gray, accent, muted, t, second: (s, font = 15, o = {}) => t(s, font, "regular", { color: gray, ...o }),
    main: (label, action, args, o) => Button({ action, args, hidden: o?.hidden }, pill(label, ground, { height: 40, padding: { horizontal: 16 }, background: ink, ...o, hidden: undefined })),
    round: (icon, label, action, args, o) => Button({ action, args, hidden: o?.hidden }, Icon(icon, { label, font: 17, color: gray, width: 32, height: 32, ...o, hidden: undefined })),
    root: { containerBackground: { linear: [ground, ground] }, tint: accent, color: ink, lineGap: 3, padding: 4, design: "rounded", ...FULL } }; };
const P = (light, dark) => ({ light, dark });
// sky blue ground, navy ink, a white badge, hot pink for what is late
const NAVY = "#0A2540", BADGE = P("#FFFFFF", "#7CD0FF"), ON_BADGE = P("#0A2540", "#0A2540"), LATE = P("#B0124E", "#FF8FB6");
const S = system({ ground: P("#A9DCFF", "#0D3358"), well: P("#8FCBF5", "#164571"), ink: P(NAVY, "#FFFFFF"), gray: P("#0A2540B8", "#FFFFFFBF"), accent: BADGE, muted: P("#0A2540A3", "#FFFFFF9E") });
const { t, second, main, round, root, gray, muted, ink, well } = S;
const LEFT = { maxWidth: "infinity", frameAlign: "leading" }, MINE = { privacy: true };

const DAY = 86400000;
const dayAt = (year, month, day) => Date.UTC(year, month - 1, day) / DAY;
const FORMATS = new Map(), formatOf = (locale, options) => { const key = locale + JSON.stringify(options); if (!FORMATS.has(key)) FORMATS.set(key, new Intl.DateTimeFormat(locale, options)); return FORMATS.get(key); };
const dayOf = (when, zone) => {
  if (typeof when === "string" && /^\d{4}-\d{2}-\d{2}([T ][\d:.]+)?$/.test(when)) return dayAt(+when.slice(0, 4), +when.slice(5, 7), +when.slice(8, 10));
  if (typeof when === "number" && Math.abs(when) < 1e7) return when;
  const date = new Date(typeof when === "number" && when >= 1e9 && when < 4e9 ? when * 1000 : when ?? NaN), p = {};
  if (isNaN(date)) return NaN;
  for (const { type, value } of formatOf("en-US", { timeZone: zone, year: "numeric", month: "numeric", day: "numeric" }).formatToParts(date)) p[type] = +value;
  return dayAt(p.year, p.month, p.day);
};
const sayDay = (day, locale, options = { weekday: "short", month: "short", day: "numeric" }) => formatOf(locale, { ...options, timeZone: "UTC" }).format(new Date(day * DAY));
const midnights = (now, n = 3) => Array.from({ length: n }, (_, i) => { const d = new Date(now); return { at: new Date(d.getFullYear(), d.getMonth(), d.getDate() + i + 1).getTime() + 1000, state: {} }; });

const money = v => "฿" + new Intl.NumberFormat("th-TH", { minimumFractionDigits: v % 1 ? 2 : 0, maximumFractionDigits: 2 }).format(v);
const money0 = v => "฿" + new Intl.NumberFormat("th-TH", { maximumFractionDigits: 0 }).format(Math.round(v));
const when = n => (n === 0 ? "วันนี้" : n === 1 ? "พรุ่งนี้" : n > 1 ? "อีก " + n + " วัน" : "เลยมา " + -n + " วัน");
const dateOf = i => sayDay(i.day, "th-TH", { day: "numeric", month: "short" });

// All unpaid payments, the next first. Weeks overdue go last.
const listOf = ctx => {
  const data = ctx.state.data, paid = ctx.state.paid || {}, today = dayOf(ctx.now, ctx.timeZone);
  if (!data) return { today, all: [] };
  const all = (data.items || []).map(i => ({ key: i.id, name: i.name, amt: +i.amt, day: dayOf(i.date) })).filter(i => !isNaN(i.day) && i.day <= today + 60);
  const d = data.daily;
  if (d && d.amt > 0) { const from = dayOf(d.from), done = Math.max(0, today - from) * d.amt; if (!isNaN(from) && today >= from && done < d.left) all.push({ key: "daily:" + today, name: d.name, amt: d.amt, day: today }); }
  const open = all.filter(i => !paid[i.key]).map(i => ({ ...i, wait: i.day - today }));
  open.sort((a, b) => (a.wait < -14) - (b.wait < -14) || a.day - b.day || b.amt - a.amt);
  return { today, all: open };
};
// The badge: a white rounded tag that counts the days to the next payment. Late turns it pink.
const badge = (w, h, next) => {
  const late = next && next.wait < 0, num = next && next.wait > 0, big = w > 70;
  const fill = late ? LATE : BADGE, txt = late ? P("#FFFFFF", "#0A2540") : ON_BADGE;
  const top = !next ? "ครบ" : next.wait === 0 ? "วันนี้" : late ? "เลย" : String(next.wait);
  return ZStack({ width: w, height: h, label: next ? (next.wait <= 0 ? "ถึงกำหนดจ่าย" : "ใกล้ถึงกำหนดจ่าย") : "จ่ายครบแล้ว" },
    RoundedRectangle({ radius: "concentric", fill, width: w, height: h, accentable: true }),
    VStack({ spacing: 0, width: w - 12 }, t(top, num && big ? 34 : (big ? 20 : 15), "bold", { color: txt, minScale: 0.6, width: w - 12, textAlign: "center", contentTransition: "numericText" }),
      num && big ? t("วัน", 13, "semibold", { color: txt, width: w - 12, textAlign: "center" }) : null));
};
const row = (i, h, wide) => HStack({ spacing: 8, height: h, maxWidth: "infinity" },
  Button({ action: "pay", args: { key: i.key } }, Icon("circle", { font: 20, weight: "bold", color: gray, width: 32, height: 32, label: "ทำเครื่องหมายว่าจ่ายแล้ว" })),
  VStack({ align: "leading", spacing: 6, maxWidth: "infinity", frameAlign: "leading" }, t(i.name, 13, "bold", MINE),
    second(wide ? when(i.wait) + " · " + dateOf(i) : money0(i.amt) + " · " + when(i.wait), 13, { color: i.wait < 0 ? LATE : gray, ...MINE })),
  wide ? t(money0(i.amt), 13, "bold", { fixedSize: true, monospacedDigit: true, ...MINE }) : null);
const sumOf = list => list.reduce((s, i) => s + i.amt, 0);
const empty = () => VStack({ spacing: 6, ...FULL }, Icon("sparkle", { font: 28, style: "fill", color: ink }), t("จ่ายครบแล้ว", 15, "bold"), second("รอข้อมูลรอบใหม่", 13));

widget = {
  layout: 2,
  initialState: { paid: {}, undo: [], data: null },
  refreshMinutes: 60,
  async load(ctx) { const d = storage.get("data", null); ctx.state.data = d && Array.isArray(d.items) ? d : null; },
  timeline(ctx) { return midnights(ctx.now); },
  relevantNow(ctx) { const { all } = listOf(ctx); return all.length > 0 && all[0].wait <= 0; },
  actions: {
    async pay(ctx, args) { if (!args?.key) return; ctx.state.paid = { ...ctx.state.paid, [args.key]: true }; ctx.state.undo = [...(ctx.state.undo || []), args.key].slice(-20); },
    async undo(ctx) { const u = [...(ctx.state.undo || [])], k = u.pop(); if (!k) return; const p = { ...ctx.state.paid }; delete p[k]; ctx.state.paid = p; ctx.state.undo = u; },
    async refresh(ctx) { await widget.load(ctx); },
  },
  render(ctx) {
    const f = ctx.family, H = ctx.height, { today, all } = listOf(ctx), next = all[0], canUndo = (ctx.state.undo || []).length > 0;
    const week = all.filter(i => i.wait <= 6);
    const undoBtn = (o = {}) => round("arrow-bend-up-left", "ย้อนกลับ", "undo", {}, { hidden: !canUndo, ...o });
    const col = { ...root, align: "leading", spacing: 0, padding: { horizontal: 4, bottom: 4 } };
    const titleOf = n => all.length ? n : "รายการจ่าย";
    const list = (title, pitch, wide, extra) => all.length
      ? List({ id: "pay", spacing: 0 }, Header({ height: 32, spacing: 4 }, t(title, 15, "semibold", { minScale: 0.8, ...LEFT }), extra || null), all.slice(0, 28).map(i => row(i, pitch, wide)))
      : VStack({ ...FULL }, t(title, 15, "bold", { height: 32, ...LEFT }), empty());
    if (f === "small") {
      const chip = i => t(when(i.wait), 13, "bold", { color: i.wait < 0 ? P("#FFFFFF", "#0A2540") : ON_BADGE, background: i.wait < 0 ? LATE : BADGE, cornerRadius: 8, height: 20, padding: { horizontal: 8 }, fixedSize: true });
      const page = i => VStack({ align: "leading", spacing: 4, height: H - 68, maxWidth: "infinity" },
        chip(i), t(i.name, 13, "regular", { lineLimit: 2, ...MINE }),
        Spacer({ minLength: 0 }), main("จ่าย " + money0(i.amt), "pay", { key: i.key }, { height: 36, maxWidth: "infinity", font: 15 }));
      return all.length ? VStack(col, List({ id: "pay", spacing: 0 }, Header({ height: 32, spacing: 0 }, undoBtn(), t("ค้าง " + all.length, 15, "semibold", { minScale: 0.8, design: "default", ...LEFT })), all.slice(0, 28).map(page)))
        : VStack({ ...col, padding: { horizontal: 4, top: 4, bottom: 4 } }, empty(), main("ย้อนกลับ", "undo", {}, { height: 36, maxWidth: "infinity", font: 15, hidden: !canUndo }));
    }
    if (f === "medium") {
      return HStack({ ...col, spacing: 16, align: "top" },
        VStack({ spacing: 8, width: 76, maxHeight: "infinity" }, badge(76, 76, next), undoBtn()),
        VStack({ spacing: 0, ...FULL }, list(titleOf(all.length + " รายการ"), (H - 68) / 2, false)));
    }
    const top = d => HStack({ spacing: 16, align: "center", height: d, maxWidth: "infinity" }, badge(d, d, next),
      next ? VStack({ align: "leading", spacing: 2, ...LEFT }, second(when(next.wait) + " · " + next.name, 15, { color: next.wait < 0 ? LATE : gray, minScale: 0.8, ...MINE }), t(money(next.amt), 28, "bold", { minScale: 0.7, accentable: true, contentTransition: "numericText", ...MINE }))
        : VStack({ align: "leading", spacing: 2, ...LEFT }, t("จ่ายครบแล้ว", 28, "bold"), second("ไม่มีรายการค้าง", 15)));
    const days = Array.from({ length: 7 }, (_, k) => ({ x: sayDay(today + k, "th-TH", { day: "numeric" }), y: Math.round(sumOf(all.filter(i => i.wait === k || (k === 0 && i.wait < 0)))) }));
    const bars = h => VStack({ align: "leading", spacing: 6, height: h, maxWidth: "infinity" }, t("ยอดจ่าย 7 วันข้างหน้า", 15, "bold"),
      Chart({ type: "bar", data: days, color: ink, barRadius: 6, yAxis: false, axisColor: muted, highlight: 0, maxWidth: "infinity", maxHeight: "infinity", privacy: true }));
    const sumLine = "7 วันข้างหน้า " + money0(sumOf(week));
    if (f === "extraWide") {
      return HStack({ ...col, spacing: 32, align: "top" },
        VStack({ align: "leading", spacing: 16, ...FULL, padding: { top: 4 } }, top(76), bars(H - 40 - 76 - 20)),
        VStack({ spacing: 0, ...FULL }, list(titleOf(sumLine), (H - 72) / 5, true, undoBtn())));
    }
    const xl = f === "extraLarge", chartH = xl ? 120 : 0, rows = xl ? 5 : 4;
    const pitch = (H - 44 - 64 - 12 - 32 - (xl ? chartH + 16 : 0)) / rows;
    return VStack({ ...col, padding: { horizontal: 4, top: 4, bottom: 8 } }, top(64), Spacer({ minLength: 12, maxHeight: 12 }),
      xl ? VStack({ margin: { bottom: 16 } }, bars(chartH)) : null,
      VStack({ spacing: 0, ...FULL }, list(titleOf(sumLine), pitch, true, undoBtn())));
  },
  extraWide: ctx => widget.render(ctx),
  lockScreen: {
    circular: ctx => { const { all } = listOf(ctx), n = all[0]; return Gauge({ value: n ? Math.max(0, 7 - Math.max(0, n.wait)) : 7, max: 7, valueLabel: n ? (n.wait <= 0 ? "วันนี้" : n.wait + "ว.") : "✓", label: "จ่าย", style: "circularCapacity" }); },
    rectangular: ctx => { const { all } = listOf(ctx), n = all[0];
      return VStack({ align: "leading", spacing: 2, maxWidth: "infinity", frameAlign: "leading" },
        Text(n ? "จ่าย" + when(n.wait) : "จ่ายครบแล้ว", { font: 15, weight: "semibold", lineLimit: 1 }),
        Text(n ? n.name + " " + money0(n.amt) : "ไม่มีรายการค้าง", { font: 15, lineLimit: 1, minScale: 0.6, privacy: true })); },
    inline: ctx => { const { all } = listOf(ctx), n = all[0]; return Text(n ? (when(n.wait) + " จ่าย " + n.name).slice(0, 24) : "จ่ายครบแล้ว", { lineLimit: 1 }); },
  },
};
