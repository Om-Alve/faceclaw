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
