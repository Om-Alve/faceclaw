const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const os = require("node:os");
const { spawnSync } = require("node:child_process");
const png = require("upng-js");

function run(t, script) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "faceclaw-"));
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }));
  const result = spawnSync(process.execPath, ["tools/simulator/run.cjs", script, "--out", dir], {
    encoding: "utf8",
  });
  assert.equal(result.status, 0, result.stderr);
  assert.doesNotMatch(result.stderr, /render failed/);
  const states = JSON.parse(fs.readFileSync(path.join(dir, "state.json")));
  const steps = JSON.parse(fs.readFileSync(script));
  const file = (name) => fs.readFileSync(path.join(dir, name + ".png"));
  /** The levels of the pixels in a rectangle of a capture, row by row. */
  function pixels(name, { x = 0, y = 0, width = 640, height = 480 } = {}) {
    const image = png.decode(Uint8Array.from(file(name)).buffer);
    assert.deepEqual([image.width, image.height], [640, 480]);
    const rgba = new Uint8Array(png.toRGBA8(image)[0]);
    const values = [];
    for (let row = y; row < y + height; row++)
      for (let column = x; column < x + width; column++) values.push(rgba[(row * 640 + column) * 4 + 1]);
    return values;
  }
  return {
    file,
    pixels,
    levels: (name) => new Set(pixels(name)),
    at: (name) => states[steps.findIndex((step) => step.capture === name)],
  };
}

test("Stereo drives the glance, the wheels, voice, notifications and blanking", (t) => {
  const { at, file, levels, pixels } = run(t, "tools/simulator/smoke.json");
  assert.notDeepEqual(file("sliding"), file("move"));
  assert.notDeepEqual(file("drawer"), file("move"));
  assert.notDeepEqual(file("running"), file("running-next"));
  assert.notEqual(at("open").foreground, "launcher");
  assert.notEqual(at("switched").foreground, at("open").foreground);
  // The voice view comes up over an app with nothing of it left in view.
  const corner = { x: 0, y: 0, width: 200, height: 480 };
  assert.ok(pixels("switched", corner).some((value) => value > 0));
  assert.deepEqual(new Set(pixels("voice", corner)), new Set([0]));
  assert.ok(at("popup").notifications.includes("demo"));
  assert.ok(!at("sleep").notifications.includes("demo"));
  assert.ok(levels("glance").size > 1);
  assert.deepEqual(levels("sleep"), new Set([0]));
});

test("Classic drives real shell, input, voice, notifications and blanking", (t) => {
  const { at, file, levels } = run(t, "tools/simulator/smoke-classic.json");
  assert.notDeepEqual(file("sliding"), file("move"));
  assert.notEqual(at("move").selection.index, at("launcher").selection.index);
  assert.notEqual(at("open").foreground, "launcher");
  assert.ok(at("open").windows.some((w) => w.windowId === at("open").foreground));
  assert.ok(at("popup").notifications.includes("demo"));
  assert.ok(!at("sleep").notifications.includes("demo"));
  assert.equal(levels("launcher").size, 16);
  assert.ok(levels("glance").size > 1);
  assert.deepEqual(levels("sleep"), new Set([0]));
});
