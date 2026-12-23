// Ten composed cards for ten different questions. All data is made up. Uses the parts in lens.js and options.js.
/** The main answer, as large as fits. */
const main = (big, sub) => { const z = Math.min(70, Math.floor(70 * 540 / wide(big, 70))); return [t("hero", L0 - 2, 122, big, z), t("sub", L0, 162, sub, 27, MID)]; };
/** How far along something is; `bad` marks the step that failed. */
const track = (names, at, y, bad = false) => names.flatMap((name, i) => {
  const x = 60 + (i * (580 - 60)) / (names.length - 1), last = i === names.length - 1, lit = i <= at, a = !i ? "left" : last ? "right" : "center";
  return [...(last ? [] : [ln(`tl${i}`, x + 16, y, 60 + ((i + 1) * 520) / (names.length - 1) - 16, y, i < at ? HI : LOW)]),
    ...(bad && i === at ? [ln("x1", x - 9, y - 9, x + 9, y + 9, HI, 4), ln("x2", x + 9, y - 9, x - 9, y + 9, HI, 4)] : [moon(`tm${i}`, x, y, i === at ? 11 : 8, lit ? 1 : 0, lit ? HI : MID)]),
    t(`tn${i}`, !i ? L0 : last ? R0 : x, y + 42, name, 24, i === at ? HI : MID, a)];
});
const row = (k, y, name, note, value) => [t(`${k}n`, L0, y, name, 30), t(`${k}o`, L0, y + 32, note, 24, MID), t(`${k}v`, R0, y + 12, value, 34, HI, "right")];
/** A card: its main answer, pages of support, and what can be done. `after` replaces the line under the answer once it is done. */
const card = ({ ask, uses, big, sub, pages: views, does = [], did = [] }) => {
  const c = paged(views.length, does, did);
  return { name: ask, ask, uses, start: c.start, input: c.input, view: (s) => [...main(big, sub), ...(s.act >= 0 ? c.foot(s) : [...views[s.page](), ...(views.length > 1 ? pages(views.length, s.page) : [])])] };
};

const NIGHTS = [["W", 6.2], ["T", 5.9], ["F", 7], ["S", 6.9], ["S", 6.8], ["M", 6.2], ["T", 7.17]], USUAL = 6.5, BASE = 398, PER_HOUR = 20;
const SPENT = [["Food", 16200, "₹16,200"], ["Travel", 14800, "₹14,800"], ["Home", 11300, "₹11,300"]];
const STEPS = [["Empty the tray", "Then slide it back in"], ["Add the descaler", "One sachet, then water to 1 litre"], ["Hold both buttons", "5 seconds, until they blink"], ["Wait 20 minutes", "It stops by itself. Tap to start a timer"], ["Rinse twice", "A full tank of fresh water each time"]];
const DRAFT = ["Not yet", "Send", "Change the words"], DRAFT_SUB = ["WhatsApp, kept as a draft", "WhatsApp, sent", "WhatsApp, not sent yet"], DRAFT_SAID = ["You'll find it in your tasks", "Sent just now", "Say what to change"];

const EXAMPLES = [
  { name: "Message", ask: "Tell Priya I'm running late", uses: "Draft, choices", start: { act: 0, done: false },
    input: (s, e) => s.done ? { act: 0, done: false } : e === "tap" ? { ...s, done: true } : e === "back" ? { ...s, act: 0 } : { ...s, act: clamp(s.act + e, 3) },
    view: (s) => [...main("Priya", s.done ? DRAFT_SUB[s.act] : "WhatsApp, not sent yet"), t("d1", L0, 230, "Running ten minutes late.", 32), t("d2", L0, 272, "Start without me.", 32), ...(s.done ? said(DRAFT_SAID[s.act]) : menu(DRAFT, s.act, L0, 340, 42))] },
  card({ ask: "What's my day like?", uses: "Rows", big: "11:00", sub: "Design review, in 18 minutes", does: ["Tell them I'm late", "Directions"], did: ["Hermes will show you a draft", "Opened in Navigate"],
    pages: [() => [t("rm", R0, 94, "Room 4", 30, HI, "right"), t("a1", L0, 278, "1:30", 32), t("a2", 176, 278, "Lunch with Sam", 30), t("b1", L0, 334, "4:00", 32), t("b2", 176, 334, "Dentist", 30), t("fr", L0, 398, "Free after 5:00", 26, MID)]] }),
  card({ ask: "Find me a flight back on Thursday", uses: "Comparison rows", big: "₹5,200", sub: "7:40 PM, nonstop, lands 10:25", does: ["Book the 7:40 PM", "See more flights"], did: ["Hermes will ask before paying", "Looking for more"],
    pages: [() => [t("rec", R0, 94, "Best fit", 26, MID, "right"), ...row("a", 270, "Cheaper", "1 stop, 6h 20m", "₹4,100"), ...row("b", 366, "Earlier", "5:15 PM, nonstop", "₹6,900")]] }),
  card({ ask: "What can I eat at Sora tonight?", uses: "Rows, second page", big: "3 dishes", sub: "vegetarian, from their menu", does: ["Book a table for 7:00", "Open menu on phone"], did: ["Hermes will ask before booking", "Opened on your phone"],
    pages: [() => [["Avocado roll", "₹420"], ["Miso eggplant", "₹510"], ["Vegetable gyoza", "₹380"]].flatMap(([n, v], i) => [t(`f${i}`, L0, 268 + i * 58, n, 30), t(`p${i}`, 580, 268 + i * 58, v, 30, HI, "right")]),
      () => [t("af", L0, 232, "Ask before ordering", 25, MID), t("g1", L0, 292, "Miso soup", 30), t("h1", L0, 324, "Usually made with fish stock", 24, MID), t("g2", L0, 380, "Mushroom rice", 30), t("h2", L0, 412, "May have fish stock", 24, MID)]] }),
  card({ ask: "Where's my package?", uses: "Steps, fact", big: "4 to 6 PM", sub: "Headphones, today", does: ["Tell me when it's close", "Leave it at the desk"], did: ["Hermes will let you know", "Hermes is asking the courier"],
    pages: [() => [...track(["Sent", "In the city", "On its way", "Here"], 2, 268), t("cl", L0, 384, "Delivery code", 25, MID), t("cv", 232, 388, "4821", 40)]] }),
  card({ ask: "How much have I spent this month?", uses: "Bars", big: "₹42,300", sub: "spent, ₹7,700 left", does: ["Show the biggest ones", "Warn me at ₹45,000"], did: ["Opened on your phone", "You'll hear from Hermes"],
    pages: [() => SPENT.flatMap(([n, v, s], i) => [t(`c${i}`, L0, 268 + i * 62, n, 28), box(`b${i}`, 164, 251 + i * 62, (v / SPENT[0][1]) * 270, 16, i ? MID : HI), t(`v${i}`, R0, 268 + i * 62, s, 28, HI, "right")])] }),
  card({ ask: "How did I sleep?", uses: "Trend", big: "7h 10m", sub: "40 minutes more than usual", does: ["Show the whole month", "Remind me at 10:30 PM"], did: ["Opened on your phone", "Reminder set for 10:30 PM"],
    pages: [() => [...NIGHTS.flatMap(([d, h], i) => { const now = i === NIGHTS.length - 1, x = 62 + i * 78; return [box(`n${i}`, x, BASE - h * PER_HOUR, 34, h * PER_HOUR, now ? HI : LOW, 6), t(`d${i}`, x + 17, 432, d, 24, now ? HI : MID, "center")]; }), ln("us", L0, BASE - USUAL * PER_HOUR, R0, BASE - USUAL * PER_HOUR, MID, 2)]] }),
  card({ ask: "Did the deploy go through?", uses: "Steps with a failure, fact", big: "Failed", sub: "Stopped at tests, 4 minutes ago", does: ["Ask Hermes to fix it", "Run it again"], did: ["You'll see the change first", "Running again"],
    pages: [() => [...track(["Build", "Tests", "Live"], 1, 268, true), t("w1", L0, 384, "2 of 318 tests failed", 30), t("w2", L0, 418, "Login and checkout", 25, MID)]] }),
  { name: "Steps", ask: "How do I descale the coffee machine?", uses: "Instructions, one page a step", start: { at: 0, done: false },
    input: (s, e) => s.done ? { ...s, done: false } : e === "tap" ? (s.at === 3 ? { ...s, done: true } : { ...s, at: clamp(s.at + 1, 5) }) : e === "back" ? { ...s, at: clamp(s.at - 1, 5) } : { ...s, at: clamp(s.at + e, 5) },
    view: (s) => [...main(STEPS[s.at][0], `Step ${s.at + 1} of 5`), t("how", L0, 268, s.done ? "Timer started, 20:00" : STEPS[s.at][1], 28), ...STEPS.flatMap((_, i) => [...(i ? [ln(`l${i}`, 60 + i * 60 - 46, 372, 60 + i * 60 - 14, 372, i <= s.at ? HI : LOW)] : []), moon(`s${i}`, 60 + i * 60, 372, i === s.at ? 11 : 7, i <= s.at ? 1 : 0, i <= s.at ? HI : MID)])] },
  card({ ask: "Who am I meeting at three?", uses: "Facts", big: "Meera Shah", sub: "Design lead at Northwind", does: ["Send the budget numbers", "Open my last notes"], did: ["Hermes will show you a draft", "Opened on your phone"],
    pages: [() => [t("wh", R0, 162, "3:00 PM", 27, HI, "right"), t("l1", L0, 250, "You promised", 24, MID), t("v1", L0, 288, "The budget numbers", 34), t("l2", L0, 356, "Last met", 24, MID), t("v2", L0, 394, "4 Nov, on the rebrand", 34)]] }),
];
