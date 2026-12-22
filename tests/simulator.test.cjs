const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const os = require("node:os");
const { spawnSync } = require("node:child_process");
const png = require("upng-js");

test("G2 preview drives real shell, input, voice, notifications and blanking", (t) => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "faceclaw-"));
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }));
  const script = "tools/simulator/smoke.json";
  const result = spawnSync(process.execPath, ["tools/simulator/run.cjs", script, "--out", dir], {
    encoding: "utf8",
  });
  assert.equal(result.status, 0, result.stderr);
  assert.doesNotMatch(result.stderr, /render failed/);
  const states = JSON.parse(fs.readFileSync(path.join(dir, "state.json")));
  const steps = JSON.parse(fs.readFileSync(script));
  const at = (name) => states[steps.findIndex((step) => step.capture === name)];
  assert.notDeepEqual(
    fs.readFileSync(path.join(dir, "sliding.png")),
    fs.readFileSync(path.join(dir, "move.png")),
  );
  assert.notEqual(at("move").selection.index, at("launcher").selection.index);
  assert.notEqual(at("open").foreground, "launcher");
  assert.ok(at("open").windows.some((w) => w.windowId === at("open").foreground));
  assert.ok(at("popup").notifications.includes("demo"));
  assert.ok(!at("sleep").notifications.includes("demo"));
  function levels(name) {
    const bytes = fs.readFileSync(path.join(dir, name + ".png"));
    const image = png.decode(Uint8Array.from(bytes).buffer);
    assert.deepEqual([image.width, image.height], [640, 480]);
    const rgba = new Uint8Array(png.toRGBA8(image)[0]);
    const values = new Set();
    for (let i = 1; i < rgba.length; i += 4) values.add(rgba[i]);
    return values;
  }
  assert.equal(levels("launcher").size, 16);
  assert.ok(levels("glance").size > 1);
  assert.deepEqual(levels("sleep"), new Set([0]));
});
