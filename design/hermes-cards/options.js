// The five ways, as working state machines. All data is made up.
const L0 = 48, R0 = 592;
const clamp = (v, n) => Math.max(0, Math.min(n - 1, v));
const pages = (n, at) => Array.from({ length: n }, (_, i) => dot(`pg${i}`, 618, 240 + (i - (n - 1) / 2) * 18, i === at ? 4.5 : 3, i === at ? HI : LOW));
/** Choices, one under the other as the ring scrolls. */
const menu = (rows, sel, x, y, step = 44, z = 26) => [dot("sel", x + 5, y + sel * step - z * 0.34, 5), ...rows.map((r, i) => t(`m${i}`, x + 26, y + i * step, r, z, i === sel ? HI : MID))];
const said = (text) => [moon("okm", L0 + 12, 364, 11, 1), t("ok", L0 + 38, 373, text, 26)];
const glance = (time, day) => [t("gt", 146, 88, time, 57, HI, "center"), t("gd", 146, 126, day, 23, MID, "center"), t("gw", 494, 88, "24°", 57, HI, "center"), t("gs", 494, 126, "Clear", 23, MID, "center")];
const CLAIMS = [
  { name: "Hotel", sum: "₹9,800", says: "Approved 19 Dec", state: "Approved", fill: 0.5, r: 84 },
  { name: "Taxi", sum: "₹8,600", says: "Sent 18 Dec", state: "Waiting", fill: 0, r: 79 },
  { name: "Dinner", sum: "₹4,200", says: "Paid 15 Dec", state: "Paid", fill: 1, r: 55 },
];
const FLIGHT_DO = ["Remind me at check-in", "Add to calendar", "Open on phone"], FLIGHT_DID = ["Reminder set for Sun 10 Jan", "Added to your calendar", "Opened on your phone"];
const CLAIM_DO = ["Remind the approver", "Tell me when it's paid", "Open on phone"], CLAIM_DID = ["Hermes will show you a draft", "Hermes will let you know", "Opened on your phone"];

/** Scroll turns pages, tap offers what can be done, tap does it, back goes up a level. */
const paged = (count, does, did) => ({
  start: { page: 0, act: -1, done: -1 },
  input(s, e) {
    if (s.done >= 0) return { ...s, act: -1, done: -1 };
    if (s.act >= 0) return e === "tap" ? { ...s, done: s.act } : e === "back" ? { ...s, act: -1 } : { ...s, act: clamp(s.act + e, does.length) };
    return e === "tap" ? (does.length ? { ...s, act: 0 } : s) : e === "back" ? { ...s, page: 0 } : { ...s, page: clamp(s.page + e, count) };
  },
  foot: (s) => s.done >= 0 ? said(did[s.done]) : menu(does, s.act, L0, 296),
});
/** One selection that the ring moves; a tap may act on it. */
const stops = (count, did = []) => ({
  start: { at: 0, done: false },
  input: (s, e) => s.done ? { ...s, done: false } : e === "tap" ? { ...s, done: !!did[s.at] } : e === "back" ? { ...s, at: 0 } : { ...s, at: clamp(s.at + e, count) },
});

const hero = (big, sub, small) => small
  ? [t("hero", L0, 92, big, 38), t("sub", L0 + wide(big, 38) + 18, 92, sub, 26, MID)]
  : [t("hero", L0 - 3, 122, big, 70), t("sub", L0, 162, sub, 27, MID)];
const fact = (k, x, y, label, value, z = 38) => [t(`${k}l`, x, y, label, 24, MID), t(`${k}v`, x, y + z + 4, value, z)];

const flightCard = paged(2, FLIGHT_DO, FLIGHT_DID), claimCard = paged(2, CLAIM_DO, CLAIM_DID), otherCard = paged(1, [], []);
const composed = [
  { name: "Flight", ...flightCard, view: (s) => {
    const acting = s.act >= 0;
    if (acting) return [...hero("6:10 AM", "Tuesday 12 Jan"), ...flightCard.foot(s)];
    if (s.page) return [...hero("6:10 AM", "Tuesday 12 Jan", true), ...fact("a", L0, 190, "Seat", "14A, window"), ...fact("b", 346, 190, "Booking", "X4K9QT"), ...fact("c", L0, 316, "Checked bag", "15 kg"), ...fact("d", 346, 316, "Check-in opens", "Sun 10 Jan"), ...pages(2, 1)];
    return [...hero("6:10 AM", "Tuesday 12 Jan"), t("no", R0, 94, "6E 2134", 30, HI, "right"), t("tm", R0, 130, "Terminal 1", 25, MID, "right"),
      dot("ja", 58, 312, 8), ln("jl", 74, 312, 292, 312, MID), ic("jp", "plane", 320, 312, 32), ln("jr", 348, 312, 566, 312, MID), moon("jb", 582, 312, 8, 0),
      t("fr", L0, 362, "Bengaluru", 30), t("to", R0, 362, "Delhi", 30, HI, "right"), t("la", R0, 398, "8:55 AM", 25, MID, "right"), ...pages(2, 0)];
  } },
  { name: "Reimbursements", ...claimCard, view: (s) => {
    if (s.act >= 0) return [...hero("₹18,400", "still to come"), ...claimCard.foot(s)];
    if (s.page) return [...hero("₹18,400", "still to come", true), ...CLAIMS.flatMap((c, i) => [t(`n${i}`, L0, 200 + i * 78, c.name, 30), t(`y${i}`, L0, 232 + i * 78, c.says, 24, MID), t(`v${i}`, R0, 212 + i * 78, c.sum, 34, HI, "right")]), ...pages(2, 1)];
    return [...hero("₹18,400", "still to come"), box("m1", L0, 268, 286, 14), box("m2", L0 + 294, 268, 250, 14, LOW), t("a1", L0, 324, "₹9,800", 34), t("a2", L0, 356, "Approved", 24, MID), t("b1", L0 + 294, 324, "₹8,600", 34), t("b2", L0 + 294, 356, "Waiting for approval", 24, MID), t("pd", L0, 412, "₹4,200 already paid", 24, MID), ...pages(2, 0)];
  } },
  { name: "Anything else", ...otherCard, view: () => [...hero("Yes", "in your hand baggage only"), box("m1", L0, 268, 402, 14), ln("lim", R0, 254, R0, 296, HI, 3), t("a1", L0, 326, "74 Wh", 34), t("a2", L0, 358, "Your power bank", 24, MID), t("b1", R0, 326, "100 Wh", 34, HI, "right"), t("b2", R0, 358, "The limit", 24, MID, "right")] },
];

const opens = (does, did) => ({
  start: { open: false, act: 0, done: -1 },
  input: (s, e) => s.done >= 0 ? { ...s, done: -1, open: false } : !s.open ? (e === "tap" ? { ...s, open: true, act: 0 } : s) : e === "tap" ? { ...s, done: s.act } : e === "back" ? { ...s, open: false } : { ...s, act: clamp(s.act + e, does.length) },
  foot: (s) => s.done >= 0 ? said(did[s.done]) : menu(does, s.act, L0, 334, 42),
});
const DAY = [
  ["6:10", "Sun 10 Jan", "Check-in is open", "Tap and Hermes checks you in", "Checked in, seat 14A kept"],
  ["9:30", "Mon 11 Jan", "Leave at 3:30 AM", "45 minutes to Terminal 1", "Alarm set for 2:45 AM"],
  ["4:52", "Tue 12 Jan", "Boards in 33 min", "Gate 12, seat 14A", ""],
  ["5:10", "Tue 12 Jan", "Gate not confirmed", "Last checked 20 min ago. Tap to check", "Still Gate 12, checked now"],
  ["9:02", "Tue 12 Jan", "Bags on belt 5", "Landed in Delhi at 8:55 AM", ""],
];
const flightLine = opens(FLIGHT_DO, FLIGHT_DID), claimLine = opens(CLAIM_DO, CLAIM_DID);
const strip = (big, sub, s) => s.open ? [t("hero", L0, 112, big, 50), t("sub", L0, 150, sub, 25, MID)] : [moon("mk", L0 + 13, 361, 12, 1), t("hero", L0 + 44, 372, big, 34), t("sub", L0 + 44, 406, sub, 25, MID)];
const line = [
  { name: "Flight", ...flightLine, view: (s) => [...strip("Tue 12 Jan, 6:10 AM", "Bengaluru to Delhi, 6E 2134", s), ...(s.open ? [...fact("a", L0, 206, "Terminal", "1"), ...fact("b", 202, 206, "Seat", "14A"), ...fact("c", 356, 206, "Booking", "X4K9QT"), ...flightLine.foot(s)] : [])] },
  { name: "Reimbursements", ...claimLine, view: (s) => [...strip("₹18,400 still to come", "2 claims open, 1 paid", s), ...(s.open ? [...CLAIMS.flatMap((c, i) => [t(`l${i}`, L0 + i * 186, 206, c.name, 24, MID), t(`v${i}`, L0 + i * 186, 246, c.sum, 34), t(`z${i}`, L0 + i * 186, 276, c.state, 24, MID)]), ...claimLine.foot(s)] : [])] },
  { name: "On the day", ...stops(DAY.length, DAY.map((d) => d[4])), view: (s) => { const [time, day, big, sub, did] = DAY[s.at]; return [...glance(time, day), moon("mk", L0 + 13, 361, 12, s.at === 3 && !s.done ? 0 : 1), t("hero", L0 + 44, 372, s.done ? did : big, 34), ...(s.done ? [] : [t("sub", L0 + 44, 406, sub, 25, MID)])]; } },
];

const TRIP = [
  { name: "Journey", big: "6:10 AM", a: "Lands 8:55 AM, 2h 45m", b: "Flight 6E 2134", does: ["Remind me at check-in", "Share with someone"], did: ["Reminder set for Sun 10 Jan", "Hermes will ask who"] },
  { name: "Airport", big: "Terminal 1", a: "Be there by 4:10 AM", b: "Gate is given on the day", does: ["Tell me when to leave", "Directions"], did: ["You'll hear at 3:15 AM", "Opened in Navigate"] },
  { name: "Booking", big: "X4K9QT", a: "Seat 14A, window", b: "15 kg checked bag", does: ["Send code to my phone", "Change seat"], did: ["Sent to your phone", "Hermes is finding seats"] },
];
const KINDS = [
  { name: "Waiting", big: "₹8,600", a: "Taxi to the client", b: "Sent 18 Dec", fill: 0, step: 0, does: ["Remind the approver", "Show the receipt"], did: ["Hermes will show you a draft", "Opened on your phone"] },
  { name: "Approved", big: "₹9,800", a: "Hotel, two nights", b: "Approved 19 Dec", fill: 0.5, step: 1, does: ["Tell me when it's paid", "Show the receipt"], did: ["Hermes will let you know", "Opened on your phone"] },
  { name: "Paid", big: "₹4,200", a: "Client dinner", b: "Paid 15 Dec", fill: 1, step: 2, does: ["Show the receipt"], did: ["Opened on your phone"] },
];
const explore = (name, groups, title, sub) => ({
  name, start: { at: 0, in: false, act: 0, done: false },
  input: (s, e) => s.done ? { ...s, done: false, in: false } : s.in
    ? e === "tap" ? { ...s, done: true } : e === "back" ? { ...s, in: false } : { ...s, act: clamp(s.act + e, groups[s.at].does.length) }
    : e === "tap" ? { ...s, in: true, act: 0 } : e === "back" ? { ...s, at: 0 } : { ...s, at: clamp(s.at + e, groups.length) },
  view: (s) => {
    const g = groups[s.at], top = [t("title", L0, 92, title, 34), t("tsub", L0 + wide(title, 34) + 16, 92, sub, 25, MID)];
    const y = 214, step = 58;
    if (!s.in) return [...top, ...groups.flatMap((q, i) => [q.fill === undefined ? dot(`d${i}`, 56, y - 9 + i * step, i === s.at ? 5 : 3, i === s.at ? HI : LOW) : moon(`d${i}`, 58, y - 9 + i * step, 11, q.fill, i === s.at ? HI : MID), t(`g${i}`, 84, y + i * step, q.name, 28, i === s.at ? HI : MID)]),
      t("big", 290, 232, g.big, 54), t("ga", 292, 278, g.a, 26), t("gb", 292, 314, g.b, 25, MID)];
    const steps = g.step === undefined ? [t("ga", L0, 222, g.a, 26), t("gb", L0, 258, g.b, 25, MID)]
      : [ln("s0", 58, 232, 320, 232, MID), ...["Sent", "Approved", "Paid"].flatMap((w, i) => [moon(`d${i}`, 58 + i * 131, 232, 11, i <= g.step ? 1 : 0), t(`w${i}`, i ? 58 + i * 131 : L0, 274, w, 24, i <= g.step ? HI : MID, i ? "center" : "left")])];
    return [t("big", L0, 116, g.big, 54), t("gn", L0, 156, g.step === undefined ? g.name : g.a, 25, MID), ...steps, ...(s.done ? said(g.did[s.act]) : menu(g.does, s.act, L0, 340))];
  },
});
const explorer = [explore("Flight", TRIP, "Delhi", "Tue 12 Jan"), explore("Reimbursements", KINDS, "₹18,400", "still to come")];

const STOPS = [
  ["plane", "Trip", "Tue 12 Jan", "BLR → DEL, 6:10 AM", "Reminder set for check-in"], ["clock", "Time", "6:10 AM", "Lands 8:55 AM", "Added to your calendar"], ["door", "Terminal", "Terminal 1", "Gate is given on the day", "Opened in Navigate"],
  ["seat", "Seat", "14A", "Window", "Hermes is finding seats"], ["ticket", "Booking", "X4K9QT", "Flight 6E 2134", "Code sent to your phone"],
];
const PURSE = [[4200 / 22600, "Total", "₹18,400", "still to come, 2 claims open", ""], ...CLAIMS.map((c) => [c.fill, c.name, c.sum, `${c.name}, ${c.says[0].toLowerCase()}${c.says.slice(1)}`, c.fill === 1 ? "" : "Hermes will let you know"])];
const wheel = (name, list) => ({ name, ...stops(list.length, list.map((x) => x[4])), view: (s) => {
  const parts = list.flatMap(([mark, label], i) => {
    const d = i - s.at, far = Math.abs(d); if (far > 2) return [];
    const x = 104 + [0, 26, 54][far], y = 240 + Math.sign(d) * [0, 104, 164][far], size = [84, 32, 26][far], o = far ? LOW + 0.1 : HI;
    return [typeof mark === "string" ? ic(`${typeof mark}${i}`, mark, x, y, size, o) : moon(`${typeof mark}${i}`, x, y, size / 2, mark, o), ...(far ? [t(`n${i}`, x + 28, y + 8, label, 23, far === 1 ? MID : LOW)] : [])];
  });
  const [, , big, sub, did] = list[s.at];
  return [...parts, t("big", 246, 246, big, 64), ...(s.done ? [t("ok", 249, 292, did, 26)] : [t("sub", 249, 292, sub, 26, MID)]), t("ix", R0, 92, `${s.at + 1} of ${list.length}`, 24, MID, "right")];
} });

const hx = (h) => L0 + ((h - 3.25) / 5.85) * (R0 - L0);
const MORNING = [[3.5, "3:30 AM", "Leave home"], [4.17, "4:10 AM", "Be at Terminal 1"], [5.42, "5:25 AM", "Boarding"], [6.17, "6:10 AM", "Takes off, 6E 2134"], [8.92, "8:55 AM", "Lands in Delhi"]];
const ruler = { name: "Flight", ...stops(5, []), start: { at: 3, done: false }, view: (s) => {
  const [h, time, what] = MORNING[s.at], x = hx(h);
  return [t("day", R0, 92, "Tue 12 Jan", 25, MID, "right"), t("big", L0 - 3, 122, time, 70), t("what", L0, 164, what, 28),
    ln("r", L0, 310, R0, 310, LOW), ln("air", hx(6.17), 310, hx(8.92), 310, HI, 7), ...MORNING.map(([m], i) => dot(`p${i}`, hx(m), 310, i === s.at ? 11 : 6, i === s.at ? HI : MID)),
    ln("cur", x, 262, x, 290, HI, 3), ...[4, 5, 6, 7, 8, 9].map((m) => t(`h${m}`, hx(m), 366, `${m}`, 24, MID, "center"))];
} };
const coins = { name: "Reimbursements", ...stops(4, []), view: (s) => {
  const c = CLAIMS[s.at - 1], xs = [150, 338, 494], base = 404;
  return [...(c ? [t("big", L0 - 3, 122, c.sum, 70), t("what", L0, 164, `${c.name}, ${c.state.toLowerCase()}`, 28)] : [t("big", L0 - 3, 122, "₹18,400", 70), t("what", L0, 164, "still to come", 28)]),
    ...CLAIMS.map((q, i) => { const lit = c ? s.at - 1 === i : q.fill < 1; return moon(`c${i}`, xs[i], base - q.r, q.r, q.fill, lit ? HI : LOW, 0.5); }), ...CLAIMS.map((q, i) => t(`cn${i}`, xs[i], 438, q.name, 24, (c ? s.at - 1 === i : q.fill < 1) ? HI : MID, "center"))];
} };
const cabin = { name: "My seat", ...stops(1, []), view: () => {
  const parts = [t("big", L0 - 3, 122, "14A", 70), t("what", L0, 164, "Window, left side", 28), t("fw", R0, 92, "Front of plane ↑", 24, MID, "right")];
  const cx = (c) => 142 + c * 66 + (c > 2 ? 44 : 0);
  [13, 14, 15].forEach((r, i) => { const y = 226 + i * 66; parts.push(t(`r${r}`, 70, y + 32, `${r}`, 24, r === 14 ? HI : MID)); for (let c = 0; c < 6; c++) parts.push(r === 14 && c === 0 ? box("me", cx(c), y, 48, 44, HI, 10) : { k: `s${r}${c}`, type: "seat", n: { x: cx(c), y, o: r === 14 ? MID : OFF + 0.1 } }); });
  "ABCDEF".split("").forEach((l, c) => parts.push(t(`l${l}`, cx(c) + 24, 440, l, 24, c ? MID : HI, "center")));
  return parts;
} };

const OPTIONS = [
  { name: "Composed cards", best: "Both reviewers' pick", scenes: composed,
    text: "The answer is the biggest thing on the lens, with at most two supporting parts under it. Hermes chooses the parts and the phone lays them out. Flights and claims get layouts tuned by hand.",
    try: "Scroll for page two. Tap for what you can do about it.",
    parts: "Main answer, facts, rows, journey, meter, choices.", good: "Any question, with the whole answer in one look.", weak: "Covers more of your view than the others." },
  { name: "One line that opens", best: "Quietest", scenes: line,
    text: "Every answer starts as two lines at the bottom, so the middle of your view stays clear. Tap and it grows into the details. Flights can stay on the home screen and change as the day gets closer.",
    try: "Tap to open it. In “On the day”, scroll to move through time.",
    parts: "Answer line, detail row, choices, timed stages, “last checked” time.", good: "Walking around, and being told at the right moment.", weak: "Details always cost a tap. Gate changes need Hermes to check in the background, which has to be built." },
  { name: "Explorer", best: "Deepest", scenes: explorer,
    text: "The answer is sorted into groups on the left. Scrolling shows each group's contents on the right at once. Tap goes inside, where you can act on that one thing.",
    try: "Scroll the groups. In Reimbursements, tap Waiting.",
    parts: "Groups, preview, step tracker, choices for each item.", good: "Following up: nudging a claim, changing a seat.", weak: "More to learn, and too much for a simple question." },
  { name: "Answer wheel", best: "Easiest to read", scenes: [wheel("Flight", STOPS), wheel("Reimbursements", PURSE)],
    text: "One big fact at a time, on the same wheel as your running apps. It opens on a summary, and the names beside the symbols say what is next. Claims are moons: empty when sent, half when approved, full when paid.",
    try: "Scroll through it. Tap acts on the fact in front.",
    parts: "Summary stop, fact stop, moon status, position count.", good: "Reading mid-stride, and it already feels like the app.", weak: "You can't compare two facts side by side." },
  { name: "Picture answers", noTap: true, best: "Most visual", scenes: [ruler, coins, cabin],
    text: "The answer is a picture you can read: your morning drawn to scale, claims sized by amount, your seat in the cabin. Hermes sends only the numbers and the phone draws, so it always fits.",
    try: "Scroll along the morning, or across the claims.",
    parts: "Time ruler, sized moons, seat map; later, comparison bars and trends.", good: "Understanding time and amounts without reading.", weak: "Only works for questions that have a picture. The rest need another option." },
];
