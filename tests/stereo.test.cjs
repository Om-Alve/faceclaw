// The Stereo interface (app/ui/interface-style.ts): its wheel, its views as
// shell surfaces, its app drawer, and how it takes the view and the lens.
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { loader } = require('./helpers/load-typescript.cjs');

const G2 = { width: 640, height: 480, top: 96, band: 288 };
const RAYNEO = { width: 540, height: 220, top: 0, band: 220 };
/** Largest resource the glasses hold, and all of a display list's together. Keep in sync with ResourceCacheState.kt (ARENA_BYTES). */
const MAX_RESOURCE_BYTES = 64 * 1024;
const RESOURCE_ARENA_BYTES = 320 * 1024;

function stereo(screen = G2) {
  const clock = { now: 1000 };
  const mocks = { stereo: true };
  const load = loader({ Date: { now: () => clock.now }, Map, Set, WeakMap, Math, Float32Array, DataView, ArrayBuffer }, mocks);
  const { BdfFont } = loader({}, { '@nativescript/core': {} })('app/graphics/bdffont.ts');
  const font = BdfFont.parse(fs.readFileSync(path.join(__dirname, '../app/fonts/terminus/ter-u24n.bdf'), 'utf8'));
  const graphics = load('app/graphics/image.ts');
  const icon = (size) => { const image = new graphics.GrayImage(size, size, 0); image.fillRect(0, 0, size, size, 200); return image; };
  const icons = new Map();
  Object.assign(mocks, {
    '../../../graphics/ttf-font': { TtfFont: { load: () => font } },
    '../../../graphics/installed-fonts': { ensurePreinstalledFonts() {}, installedFontPath: (name) => name },
    '../../../graphics/ui-fonts': {},
    '../../../graphics/icons': { renderIcon: (_name, size) => icon(size) },
    '../../graphics/icons': { renderIcon: (_name, size) => {
      if (!icons.has(size)) icons.set(size, icon(size));
      return icons.get(size);
    } },
    '../../../graphics/screen-size': { screenWidth: () => screen.width, screenHeight: () => screen.height },
    '../geometry': { minWindowTop: () => screen.top, minWindowHeight: () => screen.band, SHELL_OPAQUE_BLACK: 1 },
    '../../../graphics/glyph-wire': { encodeReplayDraws: (draws) => ({ records: new Uint8Array(0), count: draws.length }) },
    '../../menu-animation-pref': { menuAnimationDurationMs: (ms) => ms, nextAnimationToken: () => 1 },
    '../notice-view': { LISTENING_STATUS: 'Listening' },
  });
  return { load, mocks, clock, graphics, icon };
}

test('the wheel goes round once it has an item for every place, and stops at its ends before that', () => {
  const { wheelIndex } = stereo().load('app/ui/shell/stereo/stereo-wheel.ts');
  assert.equal(wheelIndex(0, -1, 5), 4);
  assert.equal(wheelIndex(4, 2, 5), 1);
  assert.equal(wheelIndex(0, -1, 4), null);
  assert.equal(wheelIndex(3, 1, 4), null);
  assert.equal(wheelIndex(2, 1, 4), 3);
});

for (const [name, screen] of [['G2', G2], ['RayNeo iO', RAYNEO]]) {
  test(`${name}: the wheel fits the lens, slides for a step only, and takes touches`, () => {
    const { load, clock, graphics, icon } = stereo(screen);
    const { StereoWheel, wheelRegions } = load('app/ui/shell/stereo/stereo-wheel.ts');
    const frame = load('app/ui/shell/stereo/stereo-frame.ts').stereoFrame();
    const items = Array.from({ length: 9 }, (_, i) => { const image = icon(20); return { title: `App ${i}`, icon: () => image }; });
    const { wheel: region, text } = wheelRegions(frame);
    for (const rect of [region, text]) {
      assert.ok(rect.x >= 0 && rect.y >= 0 && rect.x + rect.width <= screen.width && rect.y + rect.height <= screen.height);
    }
    const wheel = new StereoWheel();
    const paint = (index) => { const image = new graphics.GrayImage(screen.width, screen.height, 0); wheel.paint(image, frame, items, index); return image; };
    const atRest = paint(0).draws.length;
    wheel.turn(1);
    assert.equal(paint(1).draws.length, atRest + 1, 'one display list turns the wheel');
    clock.now += 1000;
    assert.equal(paint(1).draws.length, atRest, 'and is gone when it has');
    assert.equal(wheel.hitTest(frame, region.x + 5, frame.centerY, items.length, 1), 1);
    assert.equal(wheel.hitTest(frame, region.x + region.width - 5, region.y + region.height - 2, items.length, 8), 1);
    assert.equal(wheel.hitTest(frame, text.x + 5, frame.centerY, items.length, 4), 4);
    assert.equal(wheel.hitTest(frame, screen.width - 1, screen.height - 1, items.length, 4), null);
  });

  test(`${name}: listening and reading views stay within what a shell surface may be, however much is said`, () => {
    const { load } = stereo(screen);
    const { encodeShellScene } = load('app/graphics/shell-scene.ts');
    const { listeningParts } = load('app/ui/shell/stereo/voice-view.ts');
    const words = 'the quick brown fox jumps over the lazy dog '.repeat(12);
    for (const content of [{ status: 'Listening', words: '', hint: 'Pause to send' }, { status: 'Sending...', words, level: 1 }]) {
      const parts = listeningParts(content);
      assert.doesNotThrow(() => encodeShellScene(parts.map((part, index) => ({ ...part, shellKey: index + 1 }))));
      for (const part of parts) {
        assert.ok(part.x >= 0 && part.y >= 0 && part.x + part.image.width <= screen.width && part.y + part.image.height <= screen.height,
          `${part.x},${part.y} ${part.image.width}x${part.image.height} is on the lens`);
      }
    }
  });

  test(`${name}: the voice wave's loop fits the glasses' memory and stays put while the voice rises over it`, () => {
    const { load, clock } = stereo(screen);
    const { voiceWave } = load('app/ui/shell/stereo/voice-wave.ts');
    const { scale } = load('app/ui/shell/stereo/stereo-frame.ts').stereoFrame();
    const at = (level) => voiceWave(200, 100, scale, level);
    const quiet = at(0), soft = at(0.25), loud = at(1);
    const list = (part) => part.image.draws.map((draw) => draw.presentation?.displayList).find(Boolean);
    const bytes = list(quiet.resting).resources.map((image) => 5 + Math.ceil(image.width / 2) * image.height);
    assert.ok(bytes.every((size) => size <= MAX_RESOURCE_BYTES), String(bytes));
    assert.ok(bytes.reduce((sum, size) => sum + size, 0) <= RESOURCE_ARENA_BYTES / 2, 'with room left for another view\'s');
    // A list of an expression a bar, sent again for each level, stopped the G2 from answering.
    assert.equal(list(quiet.resting).calls.length, bytes.length, 'the glasses only step through pictures');
    assert.equal(list(loud.resting), undefined, 'the glasses don\'t ripple what the voice covers');
    assert.equal(list(at(0).resting), list(quiet.resting), 'the loop is the same list each time, so it is not sent again');
    assert.deepEqual([...quiet.speaking], [], 'nothing covers it in silence');
    const light = (wave) => wave.speaking[0].image.pixels.reduce((sum, value) => sum + value, 0);
    assert.ok(light(loud) > light(soft), 'the wave grows with the voice');
    const { resting, speaking: [cover] } = loud;
    assert.ok(cover.x === resting.x && cover.image.width === resting.image.width && cover.y < resting.y &&
      cover.y + cover.image.height > resting.y + resting.image.height, 'and covers the one at rest');
    const before = [...soft.speaking[0].image.pixels];
    clock.now += 300;
    assert.notDeepEqual([...at(0.25).speaking[0].image.pixels], before, 'it ripples under a steady voice too');
  });
}

function drawer({ folders = {}, likely = [], running = [] } = {}) {
  const { load, graphics } = stereo();
  const { LauncherWheel } = load('app/apps/launcher/launcher-wheel.ts');
  const names = ['Blocks', 'Calendar', 'Compass', 'Music', 'Weather'];
  const app = (label) => ({ kind: 'app', appId: label.toLowerCase(), label, icon: 'app' });
  const state = { launched: [], left: 0, folders, likely };
  const wheel = new LauncherWheel({
    apps: () => names.map(app),
    entries: () => [...Object.keys(state.folders).map((name) => ({ kind: 'folder', label: name, name })),
      ...names.filter((name) => !Object.values(state.folders).flat().includes(name)).map(app)].sort((a, b) => a.label.localeCompare(b.label)),
    folderApps: (name) => (state.folders[name] ?? []).map(app),
    likely: (count) => state.likely.slice(0, count),
    isRunning: (appId) => running.includes(appId),
    launch: async (appId) => { state.launched.push(appId); },
    leave: () => { state.left++; },
  });
  /** What the wheel says of the selection. */
  const shown = () => {
    const image = new graphics.GrayImage(640, 480, 0);
    const texts = [];
    image.drawText = (_font, _x, _y, text) => texts.push(text);
    wheel.paint(image);
    return texts;
  };
  return { wheel, state, shown, input: (type) => wheel.handleInput({ type }) };
}

test('the drawer starts on the likeliest app and lists every app once', async () => {
  const { shown, input, state } = drawer({ likely: ['music', 'gone', 'compass'], running: ['compass'] });
  const seen = [];
  for (let i = 0; i < 5; i++) { seen.push(shown()); await input('scroll-down'); }
  assert.deepEqual(seen, [['Music'], ['Compass', 'Running'], ['Blocks'], ['Calendar'], ['Weather']]);
  assert.deepEqual(shown(), ['Music'], 'five go round');
  await input('scroll-up');
  await input('click');
  assert.deepEqual(state.launched, ['weather']);
  await input('double-click');
  assert.equal(state.left, 1);
});

test('a folder opens as a wheel of its own, and a double tap goes back onto it', async () => {
  const { wheel, shown, input, state } = drawer({ folders: { Go: ['Compass', 'Weather'] } });
  while (shown()[0] !== 'Go') await input('scroll-down');
  assert.deepEqual(shown(), ['Go', '2 apps']);
  assert.equal(wheel.selectedApp, null, 'the context menu has nothing to do with a folder');
  await input('click');
  assert.deepEqual(shown(), ['Compass']);
  await input('scroll-up');
  assert.deepEqual(shown(), ['Compass'], 'two apps don\'t go round');
  await input('scroll-down');
  assert.equal(wheel.selectedApp.appId, 'weather');
  await input('double-click');
  assert.deepEqual([shown()[0], state.left], ['Go', 0]);
  // Emptied while open (the context menu moved its last app out).
  await input('click');
  state.folders = {};
  assert.deepEqual(shown(), ['Blocks']);
});

test('the watch\'s swipes work the drawer as its ring gestures do', async () => {
  const { shown, input, state } = drawer();
  await input('swipe-down');
  assert.deepEqual(shown(), ['Calendar']);
  await input('swipe-right');
  await input('swipe-left');
  assert.deepEqual([state.launched, state.left], [['calendar'], 1]);
});

test('a layer that clears the view blacks out everything beneath it and paints none of it', () => {
  const { load, graphics, mocks } = stereo();
  Object.assign(mocks, { '../graphics/screen-size': {}, '../native/frame-timings': { spanCurrent: (_name, run) => run() } });
  const { LayerStack, noopLayerActions } = load('app/ui/layers.ts');
  let basePaints = 0;
  const stack = new LayerStack({ paint: () => { basePaints++; return new graphics.GrayImage(100, 100, 90); } }, noopLayerActions, { width: 640, height: 480 });
  const layer = { clearsView: true, paint: (_ctx, below) => below(), handleInput() {},
    paintParts: () => [{ image: new graphics.GrayImage(10, 10, 200), x: 5, y: 5 }, { image: new graphics.GrayImage(4, 4, 200), x: 50, y: 5 }] };
  stack.push(layer);
  const [clear, ...parts] = stack.paintUndimmed();
  assert.equal(basePaints, 0);
  assert.equal(clear.dimUnderneath, 0);
  assert.deepEqual(Array.from(clear.image.pixels), [1], 'a surface with no lit pixel would not be sent, nor its dim');
  assert.equal(parts.length, 2);
  const keys = stack.paintUndimmed().map((plane) => plane.shellKey);
  assert.equal(new Set(keys).size, 3);
  assert.deepEqual([...keys], [clear, ...parts].map((plane) => plane.shellKey), 'each surface keeps its key from paint to paint');
  layer.clearsView = false;
  assert.equal(stack.paintUndimmed().length, 3);
  assert.equal(basePaints, 1);
});

test('a layer too large for one surface is sent as bands, so the scene never fails and hides it', () => {
  const { load, graphics, mocks } = stereo();
  Object.assign(mocks, { '../graphics/screen-size': {}, '../native/frame-timings': { spanCurrent: (_name, run) => run() } });
  const { LayerStack, noopLayerActions } = load('app/ui/layers.ts');
  const { encodeShellScene } = load('app/graphics/shell-scene.ts');
  // The agent's card on the G2: a black box the width of the lens with its buttons at the bottom.
  const box = { x: 24, y: 104, width: 592, height: 272 }, button = { x: 40, y: 340, width: 200, height: 30 };
  const draw = (image) => {
    image.fillRect(box.x, box.y, box.width, box.height, 1);
    image.fillRect(button.x, button.y, button.width, button.height, 200);
    return image;
  };
  for (const retained of [false, true]) {
    const stack = new LayerStack({ paint: () => new graphics.GrayImage(640, 480, 0) }, noopLayerActions, { width: 640, height: 480 });
    const layer = { dimUnderneath: 0.5, handleInput() {}, paint: (_ctx, below) => {
      const image = draw(below());
      if (retained) image.drawDepthImage(new graphics.GrayImage(20, 20, 255), 60, 345, 0);
      return image;
    } };
    stack.push(layer);
    const own = () => stack.paintUndimmed().slice(1);
    const bands = own();
    assert.ok(bands.length > 1);
    assert.doesNotThrow(() => encodeShellScene(bands));
    assert.deepEqual([...bands.map((band) => band.dimUnderneath)], [0.5, ...bands.slice(1).map(() => 1)], 'what is beneath dims once');
    assert.deepEqual([...own().map((band) => band.shellKey)], [...bands.map((band) => band.shellKey)], 'each band keeps its key');
    assert.equal(new Set(bands.map((band) => band.shellKey)).size, bands.length);
    const joined = new graphics.GrayImage(640, 480, 0);
    for (const band of bands) joined.bitBlt(band.image, band.x, band.y, { transparentZero: true });
    const whole = layer.paint(null, () => new graphics.GrayImage(640, 480, 0)).withDrawsBaked();
    assert.deepEqual(Buffer.from(joined.pixels), Buffer.from(whole.pixels), 'the bands make the same picture');
  }
});

test('Navigate\'s map puts the wearer below the middle of a strip that fades out at its sides', () => {
  const { load, graphics, mocks } = stereo();
  Object.assign(mocks, { './maneuver-icons': {}, '../../ui/shell/stereo/stereo-text': {} });
  const { stereoMapSize, stereoMapFetchHeight, trimStereoMap } = load('app/apps/navigate/stereo-guidance.ts');
  const viewport = { width: 576, height: 288 };
  const follow = stereoMapSize(viewport, false), overview = stereoMapSize(viewport, true);
  assert.ok(follow.width < 0.3 * viewport.width && overview.width > follow.width && overview.width < viewport.width / 2);
  const fetched = stereoMapFetchHeight(follow.height);
  assert.ok(fetched / 2 > 0.55 * follow.height && fetched >= follow.height);
  const strip = trimStereoMap(new graphics.GrayImage(follow.width, fetched, 200), follow);
  assert.deepEqual([strip.width, strip.height], [follow.width, follow.height]);
  const row = Array.from(strip.pixels.subarray(0, strip.width));
  assert.ok(row[0] < row[5] && row[5] < row[20] && row[20] === 200 && row.at(-1) === row[0]);
});

test('a slice of a route is cut where it is asked to be, not at the nearest bend', () => {
  const { RouteFollower, haversineMeters } = loader({ Math })('app/apps/navigate/route-follower.ts');
  const follower = new RouteFollower({ coordinates: [[0, 0], [0, 0.01], [0.01, 0.01]], steps: [], distanceMeters: 2226, durationSec: 1 });
  const slice = follower.routeSliceAround(600, 250, 100);
  assert.equal(slice.length, 2, 'no bend within it');
  assert.ok(Math.abs(haversineMeters([0, 0], slice[0]) - 350) < 1);
  assert.ok(Math.abs(haversineMeters([0, 0], slice[1]) - 700) < 1);
  assert.equal(follower.routeSliceAround(1000, 250, 500).length, 3);
  assert.deepEqual(Array.from(follower.routeSliceAround(0, 250, 5000), (point) => [...point]), [[0, 0], [0, 0.01], [0.01, 0.01]]);
});
