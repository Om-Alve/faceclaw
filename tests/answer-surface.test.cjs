// Hermes's answer cards: what is taken, what is saved of a broken one, and
// what one says in words.
const test = require("node:test");
const assert = require("node:assert/strict");
const { loader } = require("./helpers/load-typescript.cjs");

const load = loader({});
const { formatAmount, salvageAnswer, MAX_ANSWER_PARTS, MAX_ANSWER_ROWS } = load("app/assistant/answer-surface.ts");
const { validateAgentSurface, summarizeAgentSurface, isApprovalCardSurface } = load("app/assistant/agent-surface.ts");

function parseAgentSurface(raw) {
  const read = validateAgentSurface(raw);
  if (!read.ok) throw new Error(read.error);
  return read.surface;
}

const answer = (extra = {}) => ({ kind: "answer", title: "Claims", main: { value: "₹27,150", note: "still to come" }, ...extra });

test("amounts read as the wearer writes them", () => {
  assert.equal(formatAmount(9800, "₹"), "₹9,800");
  assert.equal(formatAmount(1234567, "₹"), "₹12,34,567");
  assert.equal(formatAmount(1234567, "$"), "$1,234,567");
  assert.equal(formatAmount(-12.5, "$"), "-$12.50");
  assert.equal(formatAmount(12, "km"), "12 km");
  assert.equal(formatAmount(70.4, "kg"), "70.4 kg");
  assert.equal(formatAmount(70.45, "kg"), "70.45 kg");
  assert.equal(formatAmount(64, "%"), "64%");
  assert.equal(formatAmount(0.1 + 0.2), "0.30");
});

test("the phone adds up the amounts", () => {
  const spec = parseAgentSurface(answer({ main: { sum: [18400, 6250, 2500], unit: "₹", note: "still to come" } }));
  assert.equal(spec.main.value, "₹27,150");
  assert.equal(spec.main.note, "still to come");
});

test("every part says itself in words", () => {
  const spec = parseAgentSurface(answer({
    side: { value: "3", note: "claims" },
    parts: [
      { type: "facts", items: [{ label: "Seat", value: "14A" }] },
      { type: "rows", items: [{ lead: "9:30", label: "Standup", value: "15 min", note: "Meet" }] },
      { type: "journey", from: { place: "BLR", time: "6:10" }, to: { place: "DEL", time: "8:55" }, by: "plane" },
      { type: "meter", items: [{ label: "Food", amount: 9800 }], of: 40000, unit: "₹" },
    ],
  }));
  const words = summarizeAgentSurface(spec);
  for (const said of ["₹27,150, still to come", "3, claims", "Seat 14A", "9:30 Standup 15 min (Meet)", "BLR 6:10 to DEL 8:55", "Food ₹9,800 of ₹40,000"]) {
    assert.ok(words.includes(said), `${words} should say ${said}`);
  }
});

test("wrong pieces are named", () => {
  const bad = (extra, path) => assert.throws(() => parseAgentSurface(answer(extra)), (error) => error.message.includes(path));
  bad({ main: { note: "no value" } }, "main.value");
  bad({ main: { sum: ["12"] } }, "main.sum[0]");
  bad({ parts: [{ type: "pie" }] }, "parts[0].type");
  bad({ parts: [{ type: "facts", items: [{ label: "Seat" }] }] }, "parts[0].items[0].value");
  bad({ parts: [{ type: "meter", items: [{ label: "Food", amount: -1 }] }] }, "parts[0].items[0].amount");
  bad({ parts: Array(MAX_ANSWER_PARTS + 1).fill({ type: "facts", items: [{ label: "a", value: "b" }] }) }, "parts");
});

test("an unknown way to travel only costs its symbol", () => {
  const spec = parseAgentSurface(answer({ parts: [{ type: "journey", from: { place: "A" }, to: { place: "B" }, by: "rocket" }] }));
  assert.equal(spec.parts[0].by, undefined);
});

test("what can be drawn of a broken card is, and nothing at all of one without an answer", () => {
  const rows = Array.from({ length: MAX_ANSWER_ROWS + 5 }, (_, index) => ({ label: `Row ${index}` }));
  const saved = parseAgentSurface(salvageAnswer(answer({
    title: undefined,
    side: { note: "nothing" },
    parts: [{ type: "pie" }, { type: "rows", items: rows }, { type: "facts", items: [{ label: "x".repeat(900), value: "1" }] }],
    actions: [{ label: "Later" }, { id: "x" }, "no"],
  })));
  assert.equal(saved.title, "₹27,150");
  assert.equal(saved.side, undefined);
  assert.equal(saved.parts.map((part) => part.type).join(), "rows,facts");
  assert.equal(saved.parts[0].items.length, MAX_ANSWER_ROWS);
  assert.equal(JSON.stringify(saved.actions), JSON.stringify([{ id: "Later", label: "Later" }]));
  assert.equal(salvageAnswer(answer({ main: {} })), null);
  assert.equal(salvageAnswer({ kind: "card" }), null);
});

test("steps say what is done, where it is, and where it failed", () => {
  const steps = (extra) => parseAgentSurface(answer({ parts: [{ type: "steps", items: ["Build", { label: "Tests" }, "Live"], ...extra }] }));
  const words = (extra) => summarizeAgentSurface(steps(extra));
  assert.ok(words({ done: 1 }).includes("Build (done), Tests (now), Live (to come)"));
  assert.ok(words({ done: 1, failed: true }).includes("Tests (failed)"));
  // Nothing can have failed once all of it is done.
  assert.equal(steps({ done: 9, failed: true }).parts[0].failed, undefined);
  assert.equal(steps({}).parts[0].done, 0);
  assert.throws(() => steps({ done: "two" }), /parts\[0\]\.done/);
  assert.throws(() => steps({ done: 1.5 }), /parts\[0\]\.done/);
});

test("the examples Hermes is given are ones that are taken", () => {
  const { HERMES_SURFACE_PROMPT } = load("app/prompts.ts");
  const examples = [...HERMES_SURFACE_PROMPT.matchAll(/Example: (\{.*?\})\.(?= [A-Z])/g)].map(([, json]) => parseAgentSurface(JSON.parse(json)));
  assert.equal(examples.map(({ kind }) => kind).join(), "answer,card");
  assert.ok(isApprovalCardSurface(examples[1]));
  assert.equal(examples[1].to, "Priya");
});

test("hours round once, to the nearest minute", () => {
  for (const [hours, words] of [[7.1667, "7h 10m"], [0.5, "30m"], [7, "7h"], [59.6 / 60, "1h"], [-1.25, "-1h 15m"], [0, "0m"]]) {
    assert.equal(formatAmount(hours, "h"), words);
  }
});

test("comparisons, trends and instructions say what matters in words", () => {
  const parts = [
    { type: "bars", items: [{ label: "Travel", amount: 0 }], unit: "₹" },
    { type: "trend", values: [7, 5, 9, 6], usual: 6.5, unit: "h", labels: ["Mon", "Thu"] },
    { type: "instructions", items: [{ label: "Rinse", note: "Twice" }, { label: "Dry" }] },
  ];
  const words = summarizeAgentSurface(parseAgentSurface(answer({ parts })));
  assert.match(words, /Travel ₹0/);
  assert.match(words, /first 7h, latest 6h, highest 9h, lowest 5h, usual 6h 30m/);
  assert.match(words, /1. Rinse: Twice, 2. Dry/);
  for (const labels of [["one"], ["one", "two", "three"]]) {
    const trend = parseAgentSurface(answer({ parts: [{ type: "trend", values: [-3, 0], labels }] })).parts[0];
    assert.equal(trend.labels, undefined);
  }
});

test("bad amounts, readings and instructions name the field", () => {
  const bad = (part, field) => assert.throws(() => parseAgentSurface(answer({ parts: [part] })), error => error.message.includes("parts[0]." + field));
  bad({ type: "bars", items: [{ label: "A", amount: -1 }] }, "items[0].amount");
  bad({ type: "bars", items: Array(7).fill({ label: "A", amount: 0 }) }, "items");
  bad({ type: "trend", values: [1] }, "values");
  bad({ type: "trend", values: [1, NaN] }, "values[1]");
  bad({ type: "trend", values: [0, 2], usual: "2" }, "usual");
  bad({ type: "trend", values: [0, 2], labels: ["A", ""] }, "labels[1]");
  bad({ type: "instructions", items: [{}] }, "items[0].label");
  bad({ type: "instructions", items: [{ label: "A", note: "a".repeat(201) }] }, "items[0].note");
});

test("salvage keeps the latest readings with their dates, and room for a step's note", () => {
  const values = Array.from({ length: 50 }, (_, i) => i);
  const long = "a".repeat(300);
  const { parts } = parseAgentSurface(salvageAnswer(answer({ parts: [
    { type: "trend", values, labels: values.map(i => "Day " + i) },
    { type: "trend", values, labels: ["First", "Last"] },
    { type: "instructions", items: Array(14).fill({ label: long, note: long }) },
    { type: "bars", items: Array(7).fill({ label: long, amount: 0 }), unit: long },
  ] })));
  assert.equal(parts[0].values.join(), values.slice(2).join());
  assert.equal(parts[0].labels[0], "Day 2");
  assert.equal(parts[1].labels, undefined);
  assert.equal(parts[2].items.length, 12);
  assert.equal(parts[2].items[0].note.length, 200);
  assert.equal(parts[2].items[0].label.length, 80);
  assert.equal(parts[3].items.length, 6);
  assert.equal(parts[3].unit.length, 8);
});

for (const [width, height] of [[640, 480], [540, 220]]) {
  test(`bars, trends and whole steps fit without overlapping at ${width} by ${height}`, () => {
    const read = loader({ global: { isAndroid: true }, DataView, ArrayBuffer }, {
      stereo: true,
      "@nativescript/core": {},
      "../native/font-renderer": require("../tools/simulator/raster.cjs"),
      "../../../graphics/installed-fonts": {
        ensurePreinstalledFonts() {},
        installedFontPath: name => require("node:path").join(__dirname, "../app/fonts/ttf", name),
      },
      "../../../graphics/ui-fonts": {},
      "../../../graphics/icons": {},
      "../../../graphics/screen-size": { screenWidth: () => width, screenHeight: () => height },
      "../geometry": { minWindowTop: () => 0, minWindowHeight: () => height },
    });
    const { GrayImage } = read("app/graphics/image.ts");
    const { answerCardParts, answerCardPages } = read("app/ui/shell/stereo/answer-card.ts");
    const words = [];
    const draw = GrayImage.prototype.drawText;
    GrayImage.prototype.drawText = function (font, x, y, text, ink) {
      const baseline = y + font.ascent;
      const rect = { text, x, right: x + font.measureText(text), top: baseline - font.sizePx * 0.8, bottom: baseline + font.sizePx * 0.2 };
      assert.ok(x >= 0 && rect.top >= 0 && rect.right <= width && rect.bottom <= height, text);
      for (const prev of words) {
        assert.ok(rect.x >= prev.right || prev.x >= rect.right || rect.top >= prev.bottom || prev.top >= rect.bottom, text + " overlaps " + prev.text);
      }
      words.push(rect);
      draw.call(this, font, x, y, text, ink);
    };
    const render = part => {
      const content = { main: { value: "Today" }, parts: [part], choices: [] };
      const lines = [];
      for (let page = 0; page < answerCardPages(content); page++) {
        words.length = 0;
        const planes = answerCardParts(content, { page, choice: null, working: false });
        for (const plane of planes) assert.ok(plane.x >= 0 && plane.y >= 0 && plane.x + plane.image.width <= width && plane.y + plane.image.height <= height);
        lines.push(...words.map(word => word.text));
      }
      return lines.join(" ");
    };
    const label = "The drive to the airport and back through town";
    assert.ok(render({ type: "bars", items: [{ label, amount: 1.5 }, { label: "Bus", amount: 0 }], unit: "h" }).includes(label));
    render({ type: "bars", items: Array(6).fill({ label: "Taxi", amount: 0 }), unit: "₹" });
    const trend = render({ type: "trend", values: Array.from({ length: 48 }, (_, i) => 70 - i / 10),
      labels: Array.from({ length: 48 }, (_, i) => "Day " + i), usual: 67, unit: "kg" });
    for (const text of ["Day 0", "Day 47", "70 kg", "65.3 kg", "Usual", "67 kg"]) assert.ok(trend.includes(text), trend);
    render({ type: "trend", values: [6.2, 5.9, 7, 6.9, 6.8, 6.2, 7.17], labels: [..."WTFSSMT"], unit: "h", usual: 6.5 });
    const week = render({ type: "trend", values: [-1, -3, -4, 0, 2, 1, -3], labels: ["Mon", "Tue", "Wed", "Thu", "Fri", "Sat", "Sun"], unit: "°C", usual: 0 });
    // Evenly spaced, whether or not there is room for all of them.
    assert.match(week, width === 640 ? /Sun Fri Wed Mon$/ : /Sun Sat Fri Thu Wed Tue Mon$/);
    const heading = "Mix the flour and water until no dry spots remain in the bottom of the bowl";
    const note = "Use warm water and stir slowly. ".repeat(7).slice(0, 200).trim();
    const steps = render({ type: "instructions", items: [{ label: heading, note }, { label: "Wait", note: "W".repeat(200) }] });
    assert.ok(steps.includes(heading) && steps.includes(note), steps);
    assert.ok(steps.replaceAll(" ", "").endsWith("W".repeat(200)));
  });
}
