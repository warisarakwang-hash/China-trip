// ICONS. `Icon(name, {style, fill})` draws Phosphor Icons by their names ("arrow-up-right"), in a square of 1.2 x the font. No SF Symbols, no logos. The drawing is smaller than its square: font 17 beside words and in buttons, 20 in a tile. Find a name: `check.mjs --icons coffee rain`.
// STYLES. No `style`: lines, for controls and beside words; bold at weight semibold or more, also an inherited one ("bold" and "regular" force it). "fill": solid, for the on state, tiny sizes and busy ground. "duotone": thin lines over a pale shape, for things (sun, cup, pet) from font 17 on: take it where icons tell rows or cells apart, and for an empty state. The prop `fill` gives that shape a second color: the thing's own or the accent. Keep it far from the lines' color in both modes, as in `Icon("sun", {font: 28, style: "duotone", color: "#3A2A00", fill: "#FFC53D"})`; under white lines take a middle or deep tone. A tinted or clear Home Screen drops that color: never show a state by it. 1 style for the things of a widget, plus "fill" for on. plus, minus, x, check, checks and dots-three keep lines: fill and duotone put them in a box. fill does so with waves, chart-line and list-checks too, and puts snowflake on a disc.
// AN IDEA that you may use, not a rule: if the widget is about 1 thing that an icon shows well (a cat, a plant, a coffee, a race, a target), 1 duotone icon of it in 2 colors, font 40 to 56, can name the subject in the FIRST picture. Pick its place by the direction: beside the title, beside the number, in a corner, in a ring, on a badge or a stamp. Look the thing up with `--icons`. Leave it out where you draw the thing, or where the number or the manner needs the room.
// Actions: plus minus x check checks plus-circle x-circle check-circle circle play pause stop shuffle arrow-clockwise (refresh) arrow-counter-clockwise (reset) arrow-bend-up-left (undo) arrows-clockwise pencil-simple trash copy export (share) magnifying-glass gear-six dots-three
// Arrows: arrow-up arrow-down arrow-left arrow-right arrow-up-right arrow-square-out caret-up caret-down caret-left caret-right trend-up trend-down
// State: warning warning-circle info question prohibit seal-check lock lock-open eye eye-slash bell bell-slash cloud-slash (offline) star heart flag push-pin thumbs-up smiley crown target trophy lightning lightbulb fire sparkle
// Time, sky, place: clock timer alarm hourglass calendar sun sun-horizon moon moon-stars cloud cloud-sun cloud-rain cloud-snow cloud-fog cloud-lightning drop wind snowflake umbrella thermometer globe map-pin house buildings tree leaf mountains waves
// Things: envelope chat phone user users book-open note file folder list-checks gift ticket key coffee fork-knife pill barbell bed bicycle car train airplane person-simple-run paw-print plant credit-card wallet coins chart-bar chart-line gauge camera music-note headphones game-controller dice-five cake wrench broom brain
// 4 names draw another thing than in Phosphor: memory a brain, notification a bell, share an arrow out of a box, book an open book. Names in older widgets (add, starFilled) still work. Weather in 2 or 3 colors: `skyGlyph` of parts.js, not mixed with the cloud icons. If no icon shows the thing: draw it, say it in a word, or leave it out: no icon of another meaning, no emoji in its place. A thin icon over 40 pt is no hero: take duotone or fill, or draw it.

// 1. FUNCTIONS. Copy into widget.js only those that you use, as they are, with those that they call. x, y, w, h, d, r are points from the top left. A part with x and y goes into pin(...).
// PARTS. Copy the ones that you need, as they are. x, y, w, h, d are points from the top left of the widget. A part with x and y goes into pin(...).
const FULL = { maxWidth: "infinity", maxHeight: "infinity" };
const pin = (...kids) => ZStack({ align: "topLeading", ...FULL, frameAlign: "topLeading" }, kids);
const box = (x, y, w, h, ...kids) => ZStack({ align: "topLeading", width: w, height: h, frameAlign: "topLeading", offset: { x, y } }, kids);   // a part with its own 0...1 room for Paths
const dice = seed => () => (seed = (seed * 16807) % 2147483647) / 2147483647;                                       // the same chance at each render
const draw = (d, w, h, paint) => Path({ d, width: w, height: h, ...paint });
const line = (color, lineWidth = 2) => ({ stroke: color, lineWidth, lineCap: "round" });
// system(): the parts of TYPE AND GRID in 1 palette, each color a {light, dark} pair or 1 value. With no argument: the white card. root: the props of the root. t: a text in the ink, second: in gray. hero: a value under its label. pair: a title over its gray line. chip: a value on a flat sign. tile: an icon on a plate. box: a group on the well color. main and quiet take o.icon and o.font. round: a button with only an icon. Its code is in the example.
// DATES AND COUNTS. Do not work out a date, a count of days, a streak or the moon anew: copy these, as they are. The first 5 (DAY, dayAt, FORMATS and formatOf, dayOf, partsOf) go with each of the others.
// A day is a whole number here: the count of calendar days since Jan 1 1970. Days add and subtract as numbers, with no hours, no zone and no change of the clocks between them. dayAt, dayOf, nextOccurrence and nextWeekday give such a day.
// now is ctx.now and zone is ctx.timeZone, each time. when: ms, seconds (as many APIs send them), a Date, a day, or a text of an API ("2026-11-30", "2026-11-30T18:00": the day as it stands there. With "Z" or "+01:00" at its end: that moment, in the zone).
const DAY = 86400000;
const dayAt = (year, month, day) => Date.UTC(year, month - 1, day) / DAY;                                           // month: 1 to 12. dayAt(2026, 11, 31) is Dec 1
const FORMATS = new Map(), formatOf = (locale, options) => { const key = locale + JSON.stringify(options); if (!FORMATS.has(key)) FORMATS.set(key, new Intl.DateTimeFormat(locale, options)); return FORMATS.get(key); };   // each format is made 1 time: to make one is slow
const dayOf = (when, zone) => {   // NaN when there is no date: null, "", a text that is no date. Guard it, and show a dash
  if (typeof when === "string" && /^\d{4}-\d{2}-\d{2}([T ][\d:.]+)?$/.test(when)) return dayAt(+when.slice(0, 4), +when.slice(5, 7), +when.slice(8, 10));
  if (typeof when === "number" && Math.abs(when) < 1e7) return when;   // a day already
  const date = new Date(typeof when === "number" && when >= 1e9 && when < 4e9 ? when * 1000 : when ?? NaN), p = {};   // 1e9 to 4e9 are the seconds of 2001 to 2096. As ms they would be 5 weeks of 1970
  if (isNaN(date)) return NaN;
  for (const { type, value } of formatOf("en-US", { timeZone: zone, year: "numeric", month: "numeric", day: "numeric" }).formatToParts(date)) p[type] = +value;
  return dayAt(p.year, p.month, p.day);
};
const partsOf = day => { const d = new Date(day * DAY); return { year: d.getUTCFullYear(), month: d.getUTCMonth() + 1, n: d.getUTCDate(), weekday: d.getUTCDay() }; };   // weekday: 0 is Sunday
const sayDay = (day, locale, options = { weekday: "short", month: "short", day: "numeric" }) => formatOf(locale, { ...options, timeZone: "UTC" }).format(new Date(day * DAY));   // the weekday and the date from 1 number: "Sat, Nov 14"
const daysUntil = (when, now, zone) => dayOf(when, zone) - dayOf(now, zone);                                        // calendar days: 0 is today, 1 is tomorrow, below 0 is past
const sayIn = n => (n === 0 ? "today" : n === 1 ? "tomorrow" : n === -1 ? "yesterday" : n > 0 ? "in " + n + " days" : -n + " days ago");
const count = (n, one, many = one + "s") => n + " " + (+n === 1 ? one : many);                                       // "1 day", "2 days", "0 days"
const nextOccurrence = (month, n, now, zone) => { const today = dayOf(now, zone), year = partsOf(today).year; for (let y = year; y <= year + 8; y++) { const day = dayAt(y, +month, +n); if (day >= today && partsOf(day).n === +n) return day; } return undefined; };   // a birthday, a holiday: today counts. Feb 29 waits for a leap year. Feb 30: undefined
const nextWeekday = (weekday, now, zone) => { const today = dayOf(now, zone); return today + (weekday - partsOf(today).weekday + 7) % 7; };   // today counts
const daysFrom = (first, n) => Array.from({ length: n }, (_, i) => first + i);                                      // a forecast: daysFrom(dayOf(now, zone), 5)
// For `timeline`: 1 picture ahead at the start of each of the next n days, by the iPhone's own clock and zone. No code runs by itself at midnight. With `refreshMinutes: 720` the list is made anew long before it ends, and each entry costs memory and time, so 3 are enough: timeline(ctx) { return midnights(ctx.now); }
const midnights = (now, n = 3) => Array.from({ length: n }, (_, i) => { const d = new Date(now); return { at: new Date(d.getFullYear(), d.getMonth(), d.getDate() + i + 1).getTime() + 1000, state: {} }; });
const weekOf = (day, firstWeekday = 0) => daysFrom(day - (partsOf(day).weekday - firstWeekday + 7) % 7, 7);         // the 7 days of the week that holds the day. firstWeekday: 0 Sunday, 1 Monday
const weekNumber = day => { const thursday = day - (partsOf(day).weekday + 6) % 7 + 3; return 1 + Math.floor((thursday - dayAt(partsOf(thursday).year, 1, 1)) / 7); };   // ISO 8601
const dayOfYear = day => day - dayAt(partsOf(day).year, 1, 1) + 1;
const daysInMonth = (year, month) => partsOf(dayAt(year, month + 1, 0)).n;
const monthGrid = (year, month, firstWeekday = 0) => { const first = weekOf(dayAt(year, month, 1), firstWeekday)[0], weeks = Math.ceil((dayAt(year, month + 1, 1) - first) / 7); return Array.from({ length: weeks }, (_, w) => daysFrom(first + w * 7, 7).map(day => ({ day, n: partsOf(day).n, inMonth: partsOf(day).month === (month + 11) % 12 + 1 }))); };   // rows of 7 cells. Leave a cell empty, or faint, when inMonth is false
const weekdayLabels = (locale, firstWeekday = 0, width = "narrow") => daysFrom(3 + firstWeekday, 7).map(day => sayDay(day, locale, { weekday: width }));   // the head of the grid, in the same order
// markOf(day): true (or 1, or a time) when the day is done, false when it has failed, undefined when it has no mark. Today with no mark is still open and does not end the streak. Today failed gives 0. The count stops at the first day that is not done, and after 10 years.
const streak = (markOf, today) => { if (markOf(today) === false) return 0; let n = 0; for (let day = markOf(today) ? today : today - 1; markOf(day) && n < 3660; day--) n++; return n; };
const bestStreak = (markOf, first, today) => { let best = 0, run = 0; for (let day = first; day <= today; day++) { run = markOf(day) ? run + 1 : 0; best = Math.max(best, run); } return best; };
const share = (part, whole) => (!(whole > 0) || !(part > 0) ? 0 : part >= whole ? 100 : Math.min(Math.max(Math.round(part / whole * 100), 1), 99));   // the % for the words, rounded. 100 only when all is done, 0 only when nothing is. The bar takes part / whole
// burst: the d of a star burst with n uneven spikes. inner: where the valleys lie, 0.05...0.45 of the box. The number goes wholly inside the valleys: a font of about inner x the box's size.
const burst = (n = 13, inner = 0.34, seed = 4) => { const r = dice(seed), d = [], m = Math.max(3, Math.min(48, Math.round(n))), k = Math.max(0.05, Math.min(0.45, inner));
  for (let i = 0; i < m * 2; i++) { const a = Math.PI * (i + (i % 2 ? 0 : (r() - 0.5) * 0.5)) / m - Math.PI / 2, q = i % 2 ? k * (0.92 + r() * 0.16) : 0.5 - r() * 0.09; d.push([i ? "L" : "M", 0.5 + Math.cos(a) * q, 0.5 + Math.sin(a) * q]); }
  return [...d, ["Z"]]; };
// outlined: any shape with an outline of t pt, made as a dark twin behind it. kids stand centered on it. On the flanks of thin spikes the line comes out thinner: take t 4 or 5 for a burst. Not for stamp and torn: the twin's bites do not line up.
const outlined = (d, w, h, fill, edge, t = 3, ...kids) => ZStack({ width: w, height: h }, draw(d, w, h, { fill: edge }), draw(d, Math.max(1, w - t * 2), Math.max(1, h - t * 2), { fill }), kids);
// scallop: the d of a round seal with n bumps on its rim. depth: how deep the valleys are, as a share of the box.
const scallop = (n = 24, depth = 0.035) => { const m = Math.max(6, Math.min(90, Math.round(n))), v = 0.5 - depth, c = 1 - v * Math.cos(Math.PI / m), at = (a, q) => [0.5 + Math.cos(a) * q, 0.5 + Math.sin(a) * q], d = [["M", ...at(0, v)]];
  for (let i = 0; i < m; i++) d.push(["Q", ...at(Math.PI * (2 * i + 1) / m, Math.min(0.5 / Math.cos(Math.PI / m), c)), ...at(Math.PI * (2 * i + 2) / m, v)]); return [...d, ["Z"]]; };

// 2. THE EXAMPLE for your build. Take its build and its finish (type, gaps, parts, calm), not its colors. For the very same subject keep its motif too.
// EXAMPLE, level 3. Build: money with dates: price chips lead the rows, the month is a line. The request: "subscription tracker: netflix 15.49 on the 3rd, spotify 11.99 on the 12th, icloud 2.99 on the 20th, gym 45 on the 1st, nyt 4 on the 25th. total per month and what's next - as a home screen widget"
// Level 3, flat plum: the sum, price chips that lead the rows, the month as a line with a dot for each charge; the next one is pink. Learn: dates that repeat, money, a shape beside rows.
// widget.json: "updates": [{"kind": "clock", "origin": "inferred", "every": 1440}]
// look: {"idea":"What is charged next, and what the month costs","hero":"The sum; price chips lead the rows, the month is a line with a dot for each charge, the next one pink","verdict":"in 6 days / tomorrow / today","archetype":"arc","palette":"plum, white ink, pink chips","type":"default, total 34"}
const SUBS = [{ name: "Netflix", cost: 15.49, day: 3 }, { name: "Spotify", cost: 11.99, day: 12 }, { name: "iCloud", cost: 2.99, day: 20 }, { name: "Gym", cost: 45, day: 1 }, { name: "NYT", cost: 4, day: 25 }];
// from parts.js, as they are
const FULL = { maxWidth: "infinity", maxHeight: "infinity" };
const pin = (...kids) => ZStack({ align: "topLeading", ...FULL, frameAlign: "topLeading" }, kids);
// from parts.js, as it is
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
const P = (light, dark) => ({ light, dark }), INK = "#FFFFFF", SOFT = P("#FFFFFFB3", "#FFFFFFB3"), LIT = "#FFA3C8", PAID = "#B67BBE", TONE = P("#7B2F86", "#692873"), LEFT = { maxWidth: "infinity", frameAlign: "leading" }, MINE = { monospacedDigit: true, privacy: true };
const { ground, t, second, tile, hero, pair, chip, root } = system({ ground: P("#4C1553", "#3D1043"), well: P("#3A0F40", "#2D0B32"), ink: INK, gray: SOFT, accent: LIT });
const money = (ctx, v) => new Intl.NumberFormat(ctx.locale, { style: "currency", currency: "USD" }).format(v);

// from parts.js, as it is
const midnights = (now, n = 3) => Array.from({ length: n }, (_, i) => { const d = new Date(now); return { at: new Date(d.getFullYear(), d.getMonth(), d.getDate() + i + 1).getTime() + 1000, state: {} }; });
widget = {
  layout: 2,
  initialState: {}, refreshMinutes: 720,
  timeline(ctx) { return midnights(ctx.now); },   // the mark of today moves on at midnight
  render(ctx) {
    const W = ctx.width, H = ctx.height, f = ctx.family;
    const now = new Date(ctx.now), y = now.getFullYear(), m = now.getMonth(), today = now.getDate(), days = new Date(y, m + 1, 0).getDate();
    const list = SUBS.map(s => { const here = Math.min(s.day, days) >= today, at = new Date(y, m + (here ? 0 : 1), Math.min(s.day, new Date(y, m + (here ? 1 : 2), 0).getDate()));
      return { ...s, at, paid: !here, wait: Math.round((at - new Date(y, m, today)) / 86400000) }; }).sort((a, b) => a.at - b.at);
    const next = list[0], total = SUBS.reduce((sum, s) => sum + s.cost, 0), left = list.filter(s => !s.paid).reduce((sum, s) => sum + s.cost, 0);
    const when = s => (s.wait === 0 ? "today" : s.wait === 1 ? "tomorrow" : "in " + s.wait + " days");
    const date = s => new Intl.DateTimeFormat(ctx.locale, { month: "short", day: "numeric" }).format(s.at);
    const most = Math.max(...SUBS.map(s => s.cost));
    // The month as a line of w: filled up to today, a dot of up to d for each charge. The square root keeps a small amount visible beside a large one.
    const month = (w, d, all) => { const place = n => d / 2 + (w - d) * (Math.min(n, days) - 1) / (days - 1), at = { height: 4, offset: { y: d / 2 - 2 } };
      return ZStack({ width: w, height: d + 22, label: "The charges of this month by day" }, pin(
        Capsule({ fill: TONE, width: w, ...at }), Capsule({ fill: PAID, width: place(today), ...at }),
        [...SUBS].sort((a, b) => b.cost - a.cost).map(s => { const on = s.name === next.name, r = Math.max(on ? d * 0.8 : d / 2, Math.sqrt(s.cost / most) * d), x = place(s.day);
          return [[ground, r + 4], [on ? LIT : Math.min(s.day, days) < today ? PAID : INK, r]].map(([fill, n]) => Circle({ fill, width: n, height: n, privacy: true, offset: { x: x - n / 2, y: (d - n) / 2 }, accentable: on && n === r })).concat(
            all || on ? Text(String(s.day), { font: 13, weight: "semibold", color: on ? LIT : SOFT, width: 20, offset: { x: Math.min(w - 20, Math.max(0, x - 10)), y: d + 6 } }) : []); }))); };
    const col = { ...root, align: "leading", spacing: 0 }, high = { ...col, padding: { horizontal: 4, bottom: 4 } }, xl = f === "extraLarge";
    const sum = hero("A month", money(ctx, total), 34, { minScale: 0.8, privacy: true });
    const price = (s, font, o) => chip(money(ctx, s.cost), font, { padding: 0, cornerRadius: 12, accentable: true, ...MINE, ...o });
    const cap = Header({ height: 32, spacing: 4 }, t("Next", 17, "semibold", LEFT));
    if (f === "small") return VStack(high, List({ id: "subs", spacing: 0 }, cap, list.map(s => VStack({ align: "leading", spacing: 0, height: H - 68, padding: { top: 2 }, maxWidth: "infinity" }, price(s, 17, { width: 84 }), Spacer({ minLength: 0 }), pair(s.name, when(s))))));
    if (f === "medium") return HStack({ ...high, spacing: 20, align: "top" }, VStack({ align: "leading", spacing: 0, width: 122, height: H - 36, padding: { top: 8 }, frameAlign: "leading" }, sum, Spacer({ minLength: 0 }), month(122, 12)),
      List({ id: "subs", spacing: 0 }, cap, list.map(s => HStack({ spacing: 10, height: (H - 68) / 2, frameAlign: "bottom", maxWidth: "infinity" }, price(s, 15, { width: 68 }), pair(s.name, when(s), 13)))));
    const soon = t(next.name + " " + when(next), 15, "regular", { color: LIT }), d = xl ? 22 : 18, head = xl ? 160 : 66, h = (H - 40 - head - d - 30) / list.length;
    const row = s => HStack({ spacing: 12, height: h, maxWidth: "infinity" }, price(s, 15, { width: 72, height: xl ? 40 : 32, cornerRadius: xl ? 12 : 10 }), xl ? pair(s.name, when(s)) : t(s.name, 15, "semibold", LEFT), second((s === next && !xl ? when(s) + " · " : "") + date(s), 15, { fixedSize: true, color: s === next ? LIT : SOFT }));
    return VStack(col, VStack({ align: "leading", spacing: 6, height: head, maxWidth: "infinity", frameAlign: "topLeading" },
        xl ? HStack({ spacing: 12, height: 44, align: "top", margin: { bottom: 10 } }, tile("credit-card"), VStack({ align: "leading", spacing: 6 }, t("Subscriptions", 17, "semibold"), soon)) : null, sum,
        xl ? second(money(ctx, left) + " still to come this month", 15, MINE) : null),
      List({ id: "subs", spacing: 0 }, list.map(row)), VStack({ margin: { top: 8 } }, month(W - 40, d, true)));
  },
};
