// "วันนี้เงินพอไหม": money still missing for today's payments, +100/+500 to log money in, payments to tick. Feed: data.json.
const FULL = { maxWidth: "infinity", maxHeight: "infinity" };
const P = (light, dark) => ({ light, dark });
const GROUND = P("#EAF2FB", "#0F1C2E"), INK = P("#10233F", "#EAF2FB"), GRAY = P("#10233FB8", "#EAF2FBB8"), MUTED = P("#10233F9E", "#EAF2FB94"), ACC = P("#2D6FD6", "#7FB2FF"), DONE = P("#1E7B4F", "#6FD9A3"), TRACK = { color: "#2D6FD6", opacity: 0.16 };
const t = (s, font, weight, o = {}) => Text(String(s), { font, weight, color: INK, lineLimit: 1, ...o });
const second = (s, font = 15, o = {}) => t(s, font, "regular", { color: GRAY, ...o });
const pill = (label, color, o) => HStack({ clip: "capsule", ...o }, t(label, 15, "semibold", { color }));
const main = (label, action, args, o = {}) => Button({ action, args, hidden: o.hidden }, pill(label, GROUND, { height: 36, padding: { horizontal: 14 }, background: INK, ...o, hidden: undefined }));
const quiet = (label, action, args, o = {}) => Button({ action, args, hidden: o.hidden }, pill(label, INK, { height: 36, padding: { horizontal: 12 }, border: { color: { color: INK, opacity: 0.22 }, width: 1 }, ...o, hidden: undefined }));
const round = (icon, label, action, o = {}) => Button({ action, hidden: o.hidden }, Icon(icon, { label, font: 17, color: GRAY, width: 32, height: 32, ...o, hidden: undefined }));
const root = { containerBackground: { linear: [GROUND, GROUND] }, tint: ACC, color: INK, lineGap: 3, padding: 4, design: "rounded", ...FULL };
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

const money0 = v => "฿" + new Intl.NumberFormat("th-TH", { maximumFractionDigits: 0 }).format(Math.round(v));
const when = n => (n === 0 ? "วันนี้" : n === 1 ? "พรุ่งนี้" : n > 1 ? "อีก " + n + " วัน" : "เลย " + -n + " วัน");
const sumOf = list => list.reduce((s, i) => s + i.amt, 0);

// Everything the widget needs, worked out once per render.
const stateOf = ctx => {
  const s = ctx.state, data = s.data, paid = s.paid || {}, today = dayOf(ctx.now, ctx.timeZone), key = String(today);
  const all = data ? (data.items || []).map(i => ({ key: i.id, name: i.name, amt: +i.amt, day: dayOf(i.date) })).filter(i => !isNaN(i.day) && i.day <= today + 60) : [];
  const d = data && data.daily;
  if (d && d.amt > 0) { const from = dayOf(d.from), gone = Math.max(0, today - from) * d.amt; if (!isNaN(from) && today >= from && gone < d.left) all.push({ key: "daily:" + today, name: d.name, amt: d.amt, day: today }); }
  const open = all.filter(i => !paid[i.key]).map(i => ({ ...i, wait: i.day - today }));
  open.sort((a, b) => (a.wait < -14) - (b.wait < -14) || a.day - b.day || b.amt - a.amt);
  const dueNow = open.filter(i => i.wait <= 0 && i.wait >= -14), need = sumOf(dueNow);
  const got = (s.inc || {})[key] || 0, spent = (s.spent || {})[key] || 0, have = Math.max(0, got - spent);
  const left = Math.max(0, need - have), share = need > 0 ? Math.min(1, have / need) : 1;
  return { today, key, all: open, need, got, have, left, share, ok: need > 0 && left === 0, free: need === 0, next: open[0], canUndo: (s.undo2 || []).length > 0 };
};
// The ring: closes as money comes in toward today's need.
const ring = (d, v) => {
  const w = Math.max(5, d * 0.12), inner = d - 2 * w - 4, pct = Math.round(v.share * 100);
  return ZStack({ width: d, height: d, label: v.free ? "วันนี้ไม่มีรายการจ่าย" : v.ok ? "เงินพอแล้ว" : "เงินยังไม่พอ" },
    Circle({ stroke: TRACK, lineWidth: w, width: d - w, height: d - w }),
    Circle({ trim: [0, Math.max(0.001, v.share)], stroke: v.ok || v.free ? DONE : ACC, lineWidth: w, lineCap: "round", rotation: -90, width: d - w, height: d - w, accentable: true }),
    v.ok || v.free ? Icon("check", { font: d > 60 ? 28 : 20, weight: "bold", color: DONE, label: "พอแล้ว" })
      : VStack({ spacing: 2, width: inner }, t(d > 70 ? pct + "%" : money0(v.left), d > 70 ? 20 : 13, "bold", { width: inner, textAlign: "center", minScale: 0.7, contentTransition: "numericText", ...MINE }),
          d > 70 ? null : t("ขาด", 13, "regular", { color: GRAY, width: inner, textAlign: "center", padding: { top: 2 } })));
};
const heroLabel = v => (v.free ? "วันนี้ไม่มีจ่าย" : v.ok ? "วันนี้เงินพอแล้ว" : "วันนี้ยังขาด");
const heroValue = v => (v.free ? (v.next ? money0(v.next.amt) : "ว่าง") : v.ok ? "พอแล้ว" : money0(v.left));
const subLine = v => (v.free ? (v.next ? "ถัดไป " + when(v.next.wait) + " · " + v.next.name : "ไม่มีรายการค้าง") : "ต้องจ่าย " + money0(v.need) + " · เข้าแล้ว " + money0(v.got));
const tick = i => Button({ action: "pay", args: { key: i.key, a: i.amt, w: i.wait } }, Icon("circle", { font: 20, weight: "bold", color: GRAY, width: 32, height: 32, label: "ทำเครื่องหมายว่าจ่ายแล้ว" }));
const row = (i, h, wide) => wide
  ? HStack({ spacing: 8, height: h, maxWidth: "infinity" }, tick(i), t(i.name, 13, "semibold", { ...MINE, ...LEFT }),
      second(sayDay(i.day, "th-TH", { day: "numeric", month: "numeric" }), 13, { width: 40, frameAlign: "leading", color: i.wait <= 0 ? ACC : GRAY }), t(money0(i.amt), 13, "bold", { width: 64, frameAlign: "trailing", monospacedDigit: true, ...MINE }))
  : HStack({ spacing: 8, height: h, maxWidth: "infinity" }, tick(i),
      VStack({ align: "leading", spacing: 4, maxWidth: "infinity", frameAlign: "leading" }, t(i.name, 13, "semibold", MINE),
        second(money0(i.amt) + " · " + when(i.wait), 13, { color: i.wait < 0 ? ACC : GRAY, ...MINE })));
const listOf = (v, title, pitch, wide, extra) => v.all.length
  ? List({ id: "pay", spacing: 0 }, Header({ height: 32, spacing: 4 }, t(title, 15, "semibold", { minScale: 0.8, ...LEFT }), extra || null), v.all.slice(0, 40).map(i => row(i, pitch, wide)))
  : VStack({ spacing: 6, ...FULL }, Icon("seal-check", { font: 28, style: "duotone", color: INK, fill: ACC }), t("ไม่มีรายการค้าง", 15, "semibold"));

widget = {
  layout: 2,
  initialState: { paid: {}, data: null, inc: {}, spent: {}, undo2: [] },
  leftOut: { small: ["pay"] },
  refreshMinutes: 60,
  async load(ctx) { const d = storage.get("data", null); ctx.state.data = d && Array.isArray(d.items) ? d : null; },
  timeline(ctx) { return midnights(ctx.now); },
  relevantNow(ctx) { const v = stateOf(ctx); return v.need > 0 && !v.ok; },
  actions: {
    async addIn(ctx, args) { const k = String(dayOf(ctx.now, ctx.timeZone)), a = +args?.a || 100; ctx.state.inc = { ...(ctx.state.inc || {}), [k]: ((ctx.state.inc || {})[k] || 0) + a }; ctx.state.undo2 = [...(ctx.state.undo2 || []), { t: "in", k, a }].slice(-30); },
    async pay(ctx, args) { if (!args?.key) return; const k = String(dayOf(ctx.now, ctx.timeZone)), a = (args.w ?? 0) <= 0 ? +args.a || 0 : 0;
      ctx.state.paid = { ...(ctx.state.paid || {}), [args.key]: true }; ctx.state.spent = { ...(ctx.state.spent || {}), [k]: ((ctx.state.spent || {})[k] || 0) + a }; ctx.state.undo2 = [...(ctx.state.undo2 || []), { t: "pay", k, key: args.key, a }].slice(-30); },
    async undo(ctx) { const u = [...(ctx.state.undo2 || [])], e = u.pop(); if (!e) return; ctx.state.undo2 = u;
      if (e.t === "in") ctx.state.inc = { ...ctx.state.inc, [e.k]: Math.max(0, (ctx.state.inc[e.k] || 0) - e.a) };
      else { const p = { ...ctx.state.paid }; delete p[e.key]; ctx.state.paid = p; ctx.state.spent = { ...ctx.state.spent, [e.k]: Math.max(0, (ctx.state.spent[e.k] || 0) - e.a) }; } },
  },
  render(ctx) {
    const f = ctx.family, H = ctx.height, v = stateOf(ctx);
    const undoBtn = (o = {}) => round("arrow-bend-up-left", "ย้อนกลับ", "undo", { hidden: !v.canUndo, ...o });
    const col = { ...root, align: "leading", spacing: 0, padding: { horizontal: 4, bottom: 4 } };
    if (f === "small") {
      const hero = t(v.free || v.ok ? "พอแล้ว" : "ขาด " + money0(v.left), 15, "bold", { color: v.ok || v.free ? DONE : ACC, ...MINE });
      const page = i => VStack({ align: "leading", spacing: 3, height: H - 68, maxWidth: "infinity" },
        hero, t(i.name + " " + money0(i.amt), 13, "regular", { lineLimit: 2, height: H - 68 - 60, frameAlign: "topLeading", color: GRAY, ...MINE }),
        HStack({ spacing: 8 }, main("+฿100", "addIn", { a: 100 }, { maxWidth: "infinity" }), undoBtn({ width: 36, height: 36 })));
      const head = Header({ height: 32 }, t("วันนี้", 15, "semibold", LEFT));
      return v.all.length ? VStack(col, List({ id: "pay", spacing: 0 }, head, v.all.slice(0, 40).map(page)))
        : VStack({ ...col, padding: { horizontal: 4, top: 4, bottom: 4 } }, listOf(v, "", 40, false), HStack({ spacing: 8 }, main("+฿100", "addIn", { a: 100 }, { maxWidth: "infinity" }), undoBtn({ width: 36, height: 36 })));
    }
    if (f === "medium") {
      return HStack({ ...col, spacing: 16, align: "top" },
        VStack({ align: "leading", spacing: 8, width: 112, maxHeight: "infinity" },
          HStack({ spacing: 0 }, ring(72, v), Spacer({ minLength: 0 })),
          Spacer({ minLength: 0 }),
          HStack({ spacing: 8 }, main("+100", "addIn", { a: 100 }, { maxWidth: "infinity" }), undoBtn())),
        VStack({ spacing: 0, ...FULL }, listOf(v, v.all.length + " รายการ", (H - 68) / 2, false)));
    }
    const top = d => HStack({ spacing: 16, align: "center", height: d, maxWidth: "infinity" }, ring(d, v),
      VStack({ align: "leading", spacing: 2, ...LEFT }, second(heroLabel(v), 15), t(heroValue(v), 28, "bold", { minScale: 0.7, color: v.ok || v.free ? DONE : INK, accentable: true, contentTransition: "numericText", ...MINE }),
        second(subLine(v), 15, { minScale: 0.85, ...MINE })));
    const buttons = HStack({ spacing: 8, maxWidth: "infinity" }, main("+฿100", "addIn", { a: 100 }, { maxWidth: "infinity" }), quiet("+฿500", "addIn", { a: 500 }, { maxWidth: "infinity" }), undoBtn({ width: 36, height: 36 }));
    const days = Array.from({ length: 7 }, (_, k) => ({ x: sayDay(v.today + k, "th-TH", { day: "numeric" }), y: Math.round(sumOf(v.all.filter(i => i.wait === k || (k === 0 && i.wait < 0 && i.wait >= -14)))) }));
    const bars = h => VStack({ align: "leading", spacing: 6, height: h, maxWidth: "infinity" }, t("ต้องจ่าย 7 วันข้างหน้า", 15, "semibold"),
      Chart({ type: "bar", data: days, color: ACC, barRadius: 6, yAxis: false, axisColor: MUTED, highlight: 0, maxWidth: "infinity", maxHeight: "infinity", privacy: true }));
    const title = "รายการจ่าย " + v.all.length;
    if (f === "extraWide") {
      return HStack({ ...col, spacing: 32, align: "top" },
        VStack({ align: "leading", spacing: 12, ...FULL, padding: { top: 4 } }, top(80), buttons, bars(H - 40 - 80 - 36 - 28)),
        VStack({ spacing: 0, ...FULL }, listOf(v, title, (H - 72) / 6, true)));
    }
    const xl = f === "extraLarge", chartH = xl ? 120 : 0, rows = xl ? 6 : 4;
    const pitch = (H - 48 - 80 - 12 - 36 - 12 - 32 - (xl ? chartH + 16 : 0)) / rows;
    return VStack({ ...col, padding: { horizontal: 4, top: 4, bottom: 8 } }, top(80), Spacer({ minLength: 12, maxHeight: 12 }), buttons, Spacer({ minLength: 12, maxHeight: 12 }),
      xl ? VStack({ margin: { bottom: 16 } }, bars(chartH)) : null,
      VStack({ spacing: 0, ...FULL }, listOf(v, title, pitch, true)));
  },
  extraWide: ctx => widget.render(ctx),
  control: ctx => { const v = stateOf(ctx); return { title: "เงินเข้า +100", value: v.free ? "ไม่มีจ่าย" : v.ok ? "พอแล้ว" : "ขาด " + money0(v.left), icon: "coins", action: "addIn", args: { a: 100 }, privacy: true }; },
  lockScreen: {
    circular: ctx => { const v = stateOf(ctx); return Gauge({ value: v.share, max: 1, valueLabel: v.ok || v.free ? "✓" : Math.round(v.share * 100) + "%", label: "เงินพอ", style: "circularCapacity", privacy: true }); },
    rectangular: ctx => { const v = stateOf(ctx);
      return VStack({ align: "leading", spacing: 2, maxWidth: "infinity", frameAlign: "leading" },
        Text(heroLabel(v), { font: 15, weight: "semibold", lineLimit: 1 }),
        Text(heroValue(v), { font: 15, lineLimit: 1, minScale: 0.6, privacy: true }),
        Progress({ value: v.share, total: 1 })); },
    inline: ctx => { const v = stateOf(ctx); return Text(v.free ? "วันนี้ไม่มีจ่าย" : v.ok ? "วันนี้เงินพอแล้ว" : "ยังขาด " + money0(v.left), { lineLimit: 1, privacy: true }); },
  },
};
