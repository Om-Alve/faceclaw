const fs = require("node:fs");
const path = require("node:path");
const assert = require("node:assert/strict");
const { session } = require("./session.cjs");
// Objects are partial matches. Arrays (including an empty overlay stack) are exact.
function check(actual, expected, where) {
  if (expected && typeof expected === "object" && !Array.isArray(expected)) {
    for (const [key, value] of Object.entries(expected)) check(actual?.[key], value, where + "." + key);
  } else
    assert.deepStrictEqual(
      actual,
      expected,
      where + " expected " + JSON.stringify(expected) + ", got " + JSON.stringify(actual),
    );
}
async function run() {
  const [file, flag, out] = process.argv.slice(2);
  if (!file || flag !== "--out" || !out) throw Error("Usage: npm run sim:run -- script.json --out DIR");
  const steps = JSON.parse(fs.readFileSync(file, "utf8"));
  assert.ok(Array.isArray(steps), "Expected a JSON array");
  fs.mkdirSync(out, { recursive: true });
  const sim = await session();
  const states = [];
  try {
    for (const step of steps) {
      const state = await sim.step(step);
      states.push(state);
      if (step.capture) {
        if (!/^[\w-]+$/.test(step.capture)) throw Error("Invalid capture name");
        fs.writeFileSync(path.join(out, step.capture + ".png"), sim.png());
      }
      if (step.assert) check(state, step.assert, "Step " + states.length);
    }
  } finally {
    fs.writeFileSync(path.join(out, "state.json"), JSON.stringify(states, null, 2));
  }
}
run().catch((e) => {
  console.error(e);
  process.exitCode = 1;
});
