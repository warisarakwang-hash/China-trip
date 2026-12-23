// Payment reminder for เงินเรา. Data comes from the feed (data.json), ticks are kept on the phone.
const FULL = { maxWidth: "infinity", maxHeight: "infinity" };
const system = ({ ground = { light: "#FFFFFF", dark: "#1F1F1F" }, well = { light: "#F4F4F4", dark: "#2C2C2C" }, ink = { light: "#1A1A1A", dark: "#EFEFEF" }, gray = { light: "#1A1A1AB3", dark: "#EFEFEFB3" }, accent = ink, muted = { light: "#1A1A1A9E", dark: "#EFEFEF8C" } } = {}) => {
  const t = (s, font, weight, o = {}) => Text(String(s), { font, weight, color: ink, lineLimit: 1, ...o }), pill = (label, color, { icon, font = 15, ...o }) => HStack({ spacing: 6, clip: "capsule", ...o }, icon ? Icon(icon, { font: 17, weight: "semibold", color }) : null, t(label, font, "semibold", { color, padding: { trailing: icon ? 4 : 0 } }));
  return { ground, well, ink, gray, accent, muted, t, second: (s, font = 15, o = {}) => t(s, font, "regular", { color: gray, ...o }),
    main: (label, action, args, o) => Button({ action, args, hidden: o?.hidden }, pill(label, ground, { height: 40, padding: { horizontal: 16 }, background: ink, ...o, hidden: undefined })),
    quiet: (label, action, args, o) => Button({ action, args, hidden: o?.hidden }, pill(label, ink, { height: 32, padding: { horizontal: 12 }, border: { color: { color: ink, opacity: 0.2 }, width: 1 }, ...o, hidden: undefined })),
    round: (icon, label, action, args, o) => Button({ action, args, hidden: o?.hidden }, Icon(icon, { label, font: 17, color: gray, width: 32, height: 32, ...o, hidden: undefined })),
    tile: (name, o = {}) => Icon(name, { font: 20, color: accent, width: 36, height: 36, background: well, cornerRadius: 12, ...o }),
    hero: (label, value, font = 34, o = {}) => VStack({ align: "leading", spacing: 2 }, t(label, 15, "regular", { color: gray }), t(value, font, "bold", { contentTransition: "numericText", accentable: true, ...o })),
    pair: (title, line, font = 15, o = {}) => VStack({ align: "leading", spacing: font > 13 ? 6 : 4, maxWidth: "infinity", frameAlign: "leading" }, t(title, font, "semibold", o), line ? t(line, font, "regular", { color: gray, ...o }) : null),
    chip: (value, font = 15, o = {}) => t(value, font, "bold", { color: ground, background: accent, cornerRadius: 10, height: 36, padding: { horizontal: 8 }, ...o }),
    box: (o, ...kids) => VStack({ align: "leading", spacing: 6, padding: 12, background: well, cornerRadius: 16, ...o }, kids),
    root: { containerBackground: { linear: [ground, ground] }, tint: accent, color: ink, lineGap: 3, padding: 4, ...FULL } }; };
const P = (light, dark) => ({ light, dark });
const S = system({ ground: P("#6B2AA0", "#451B69"), well: P("#571F84", "#331150"), ink: P("#FFFFFF", "#FFFFFF"), gray: P("#FFFFFFC7", "#FFFFFFB8"), accent: P("#FFC9E1", "#FFC9E1"), muted: P("#FFFFFFBF", "#FFFFFF9E") });
const { t, second, main, round, hero, root, accent, gray, muted, ink } = S;
const TRACK = { color: "#FFFFFF", opacity: 0.18 }, LEFT = { maxWidth: "infinity", frameAlign: "leading" }, MINE = { privacy: true };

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
const when = n => (n === 0 ? "วันนี้" : n === 1 ? "พรุ่งนี้" : n > 1 ? "อีก " + n + " วัน" : "เลยมา " + -n + " วัน");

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
// The stamp: a ring that closes as the payment comes near, days left inside.
const stamp = (d, next) => {
  const near = next ? Math.max(0, Math.min(1, 1 - next.wait / 7)) : 0, w = Math.max(3, d * 0.1), inner = d - 2 * w - 4;
  const big = !next ? "ครบ" : next.wait === 0 ? "วันนี้" : next.wait < 0 ? "เลย" : String(next.wait);
  const num = next && next.wait > 0;
  return ZStack({ width: d, height: d, label: next ? (next.wait <= 0 ? "ถึงกำหนดจ่าย" : "ใกล้ถึงกำหนดจ่าย") : "จ่ายครบแล้ว" },
    Circle({ stroke: TRACK, lineWidth: w, width: d - w, height: d - w }),
    Circle({ trim: [0, Math.max(0.001, near)], stroke: accent, lineWidth: w, lineCap: "round", rotation: -90, width: d - w, height: d - w, accentable: true }),
    VStack({ spacing: 0, width: inner }, t(big, num && d > 70 ? 28 : 15, "bold", { minScale: 0.6, width: inner, textAlign: "center", contentTransition: "numericText" }),
      num && d > 70 ? second("วัน", 13, { width: inner, textAlign: "center" }) : null));
};
const check = (s = 32) => Button({ action: "pay", args: {} }, Icon("circle", { font: 20, color: gray, width: s, height: s, label: "ทำเครื่องหมายว่าจ่ายแล้ว" }));
const money0 = v => "฿" + new Intl.NumberFormat("th-TH", { maximumFractionDigits: 0 }).format(Math.round(v));
const dateOf = i => sayDay(i.day, "th-TH", { day: "numeric", month: "short" });
// medium: name over amount and when. large: name over when and date, amount at the end.
const row = (i, h, wide) => HStack({ spacing: 8, height: h, maxWidth: "infinity" },
  Button({ action: "pay", args: { key: i.key } }, Icon("circle", { font: 20, color: gray, width: 32, height: 32, label: "ทำเครื่องหมายว่าจ่ายแล้ว" })),
  VStack({ align: "leading", spacing: 6, maxWidth: "infinity", frameAlign: "leading" }, t(i.name, 13, "semibold", { ...MINE }),
    second(wide ? when(i.wait) + " · " + dateOf(i) : money0(i.amt) + " · " + when(i.wait), 13, { color: i.wait < 0 ? accent : gray, ...MINE })),
  wide ? t(money0(i.amt), 13, "bold", { fixedSize: true, monospacedDigit: true, ...MINE }) : null);
const sumOf = list => list.reduce((s, i) => s + i.amt, 0);
const empty = () => VStack({ spacing: 6, ...FULL }, Icon("seal-check", { font: 28, style: "duotone", color: ink, fill: accent }), t("จ่ายครบแล้ว", 15, "semibold"), second("รอข้อมูลรอบใหม่", 13));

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
    const f = ctx.family, W = ctx.width, H = ctx.height, { today, all } = listOf(ctx), next = all[0], canUndo = (ctx.state.undo || []).length > 0;
    const week = all.filter(i => i.wait <= 6);
    const undoBtn = (o = {}) => round("arrow-bend-up-left", "ย้อนกลับ", "undo", {}, { hidden: !canUndo, ...o });
    const col = { ...root, align: "leading", spacing: 0, padding: { horizontal: 4, bottom: 4 } };
    const titleOf = n => all.length ? n : "รายการจ่าย";
    const list = (title, pitch, wide, extra) => all.length
      ? List({ id: "pay", spacing: 0 }, Header({ height: 32, spacing: 4 }, t(title, 15, "semibold", LEFT), extra || null), all.slice(0, 28).map(i => row(i, pitch, wide)))
      : VStack({ ...FULL }, t(title, 15, "semibold", { height: 32, ...LEFT }), empty());
    if (f === "small") {
      const page = i => VStack({ align: "leading", spacing: 4, height: H - 68, maxWidth: "infinity" },
        t(when(i.wait), 15, "semibold", { color: accent }), t(i.name, 13, "regular", { lineLimit: 2, ...MINE }),
        Spacer({ minLength: 0 }), main("จ่าย " + money0(i.amt), "pay", { key: i.key }, { height: 36, maxWidth: "infinity", font: 15 }));
      return all.length ? VStack(col, List({ id: "pay", spacing: 0 }, Header({ height: 32, spacing: 2 }, undoBtn(), t("ค้าง " + all.length, 15, "semibold", { minScale: 0.8, ...LEFT })), all.slice(0, 28).map(page)))
        : VStack({ ...col, padding: { horizontal: 4, top: 4, bottom: 4 } }, empty(), main("ย้อนกลับ", "undo", {}, { height: 36, maxWidth: "infinity", font: 15, hidden: !canUndo }));
    }
    if (f === "medium") {
      return HStack({ ...col, spacing: 16, align: "top" },
        VStack({ spacing: 8, width: 76, maxHeight: "infinity" }, stamp(76, next), undoBtn()),
        VStack({ spacing: 0, ...FULL }, list(titleOf(all.length + " รายการ"), (H - 68) / 2, false)));
    }
    const top = d => HStack({ spacing: 16, align: "center", height: d, maxWidth: "infinity" }, stamp(d, next),
      next ? VStack({ align: "leading", spacing: 2, ...LEFT }, second(when(next.wait) + " · " + next.name, 15, { color: next.wait <= 0 ? accent : gray, minScale: 0.8, ...MINE }), t(money(next.amt), 28, "bold", { minScale: 0.7, accentable: true, contentTransition: "numericText", ...MINE }))
        : VStack({ align: "leading", spacing: 2, ...LEFT }, t("จ่ายครบแล้ว", 28, "bold"), second("ไม่มีรายการค้าง", 15)));
    const days = Array.from({ length: 7 }, (_, k) => ({ x: sayDay(today + k, "th-TH", { day: "numeric" }), y: Math.round(sumOf(all.filter(i => i.wait === k || (k === 0 && i.wait < 0)))) }));
    const bars = h => VStack({ align: "leading", spacing: 6, height: h, maxWidth: "infinity" }, t("ยอดจ่าย 7 วันข้างหน้า", 15, "semibold"),
      Chart({ type: "bar", data: days, color: accent, barRadius: 4, yAxis: false, axisColor: muted, highlight: 0, maxWidth: "infinity", maxHeight: "infinity", privacy: true }));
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
