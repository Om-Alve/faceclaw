const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { loader } = require('./helpers/load-typescript.cjs');
const { Menu } = require('../.test-build/app/ui/menu-core.js');

const G2 = { name: 'G2', width: 640, height: 480, top: 96, band: 288 };
const G2_LOW = { name: 'G2 (low band)', width: 640, height: 480, top: 192, band: 288 };
const RAYNEO = { name: 'RayNeo iO', width: 540, height: 220, top: 0, band: 220 };
const TERMINUS_SIZES = [12, 14, 16, 18, 20, 22, 24, 28, 32];

function loadTerminusFonts() {
  const { BdfFont } = loader({}, { '@nativescript/core': {} })('app/graphics/bdffont.ts');
  const map = new Map();
  for (const size of TERMINUS_SIZES) {
    map.set(size, BdfFont.parse(fs.readFileSync(path.join(__dirname, `../app/fonts/terminus/ter-u${size}n.bdf`), 'utf8')));
  }
  return (requestedSize) => {
    let best = TERMINUS_SIZES[0];
    for (const candidate of TERMINUS_SIZES) {
      if (Math.abs(candidate - requestedSize) < Math.abs(best - requestedSize)) best = candidate;
    }
    return map.get(best);
  };
}

const fontForSize = loadTerminusFonts();

function createStereoEnv(screen) {
  const clock = { now: 1000 };
  const mocks = {};
  const load = loader({ Date: { now: () => clock.now }, Map, Set, WeakMap, Math, Float32Array, DataView, ArrayBuffer }, mocks);
  const graphics = load('app/graphics/image.ts');
  const drawnBoxes = [];

  // Record every drawText and drawImage call made onto a paintPart's lens canvas
  // so we can assert both that hints were actually drawn and that no drawn items overlap.
  const origDrawText = graphics.GrayImage.prototype.drawText;
  graphics.GrayImage.prototype.drawText = function (font, x, y, text, value) {
    if (text && text.trim()) {
      drawnBoxes.push({
        kind: 'text',
        text,
        value,
        x,
        y,
        width: Math.ceil(font.measureText(text)),
        height: font.lineHeight,
      });
    }
    return origDrawText.call(this, font, x, y, text, value);
  };
  const origDrawImage = graphics.GrayImage.prototype.drawImage;
  graphics.GrayImage.prototype.drawImage = function (src, x, y) {
    // Only track emblem/icon draws onto full-lens canvases (skip internal circle composition at 0,0).
    if (x > 0 || y > 0) {
      drawnBoxes.push({ kind: 'image', text: '<emblem>', x, y, width: src.width, height: src.height });
    }
    return origDrawImage.call(this, src, x, y);
  };

  const icon = (size) => {
    const image = new graphics.GrayImage(size, size, 0);
    image.fillRect(0, 0, size, size, 200);
    return image;
  };
  Object.assign(mocks, {
    '../../../graphics/ttf-font': { TtfFont: { load: (_path, size) => fontForSize(size) } },
    '../../../graphics/installed-fonts': { ensurePreinstalledFonts() {}, installedFontPath: (name) => name },
    '../../../graphics/ui-fonts': {
      getDefaultSmallFont: () => fontForSize(16),
      getDefaultMediumFont: () => fontForSize(20),
      getDefaultLargeFont: () => fontForSize(28),
    },
    '../../../graphics/icons': { renderIcon: (_name, size) => icon(size) },
    '../../../graphics/screen-size': { screenWidth: () => screen.width, screenHeight: () => screen.height },
    '../geometry': { minWindowTop: () => screen.top, minWindowHeight: () => screen.band, SHELL_OPAQUE_BLACK: 1 },
    '../../../graphics/glyph-wire': { encodeReplayDraws: (draws) => ({ records: new Uint8Array(0), count: draws.length }) },
    '../../menu-animation-pref': { menuAnimationDurationMs: (ms) => ms, nextAnimationToken: () => 1 },
    '../notice-view': { LISTENING_STATUS: 'Listening' },
  });

  const { encodeShellScene } = load('app/graphics/shell-scene.ts');
  const { readingParts, drawReadingRow, readingRowHeight } = load('app/ui/shell/stereo/reading-view.ts');
  const { listeningParts } = load('app/ui/shell/stereo/voice-view.ts');
  return { encodeShellScene, readingParts, drawReadingRow, readingRowHeight, listeningParts, drawnBoxes };
}

function rectsOverlap(a, b) {
  return a.x < b.x + b.width && b.x < a.x + a.width && a.y < b.y + b.height && b.y < a.y + a.height;
}

function assertPartsValidAndDisjoint(parts, screen, encodeShellScene, { ignoreSpeakingCover = false } = {}) {
  assert.doesNotThrow(() => encodeShellScene(parts.map((part, index) => ({ ...part, shellKey: index + 1 }))));
  const boxes = parts.map((p, index) => ({
    index,
    x: p.x,
    y: p.y,
    width: p.image.width,
    height: p.image.height,
  }));
  for (const box of boxes) {
    assert.ok(
      box.x >= 0 && box.y >= 0 && box.x + box.width <= screen.width && box.y + box.height <= screen.height,
      `${screen.name}: part ${box.index} (${box.x},${box.y} ${box.width}x${box.height}) exceeds ${screen.width}x${screen.height}`,
    );
  }
  for (let i = 0; i < boxes.length; i++) {
    for (let j = i + 1; j < boxes.length; j++) {
      // In voice-view, the last part (speaking corona) intentionally covers the first part (resting corona).
      if (ignoreSpeakingCover && i === 0 && j === boxes.length - 1) continue;
      assert.equal(
        rectsOverlap(boxes[i], boxes[j]),
        false,
        `${screen.name}: part ${i} (${JSON.stringify(boxes[i])}) overlaps part ${j} (${JSON.stringify(boxes[j])})`,
      );
    }
  }
}

function assertDrawnBoxesDisjoint(drawnBoxes, screen) {
  for (const box of drawnBoxes) {
    assert.ok(
      box.x >= 0 && box.y >= 0 && box.x + box.width <= screen.width && box.y + box.height <= screen.height,
      `${screen.name}: drawn "${box.text}" (${box.x},${box.y} ${box.width}x${box.height}) exceeds ${screen.width}x${screen.height}`,
    );
  }
  for (let i = 0; i < drawnBoxes.length; i++) {
    for (let j = i + 1; j < drawnBoxes.length; j++) {
      assert.equal(
        rectsOverlap(drawnBoxes[i], drawnBoxes[j]),
        false,
        `${screen.name}: "${drawnBoxes[i].text}" (${JSON.stringify(drawnBoxes[i])}) overlaps "${drawnBoxes[j].text}" (${JSON.stringify(drawnBoxes[j])})`,
      );
    }
  }
}

for (const screen of [G2, G2_LOW, RAYNEO]) {
  test(`Issue 36 (${screen.name}): reading view draws content.hint quietly when there is no menu and never overlaps`, () => {
    const env = createStereoEnv(screen);
    const hints = [
      'Click background · Double tap cancel',
      'Double tap close',
    ];
    for (const hint of hints) {
      env.drawnBoxes.length = 0;
      const parts = env.readingParts({
        title: 'Assistant',
        status: 'Replying...',
        text: 'Here is a streamed answer that spans several words across the reading view body.',
        menu: null,
        hint,
      });
      assertPartsValidAndDisjoint(parts, screen, env.encodeShellScene);
      assertDrawnBoxesDisjoint(env.drawnBoxes, screen);

      const renderedText = env.drawnBoxes.filter(b => b.kind === 'text').map(b => b.text).join(' ');
      const firstWord = hint.split(' ')[0];
      assert.ok(renderedText.includes(firstWord), `${screen.name}: reading view must draw hint "${hint}", got "${renderedText}"`);
      const hintBoxes = env.drawnBoxes.filter(b => b.kind === 'text' && b.value === 150);
      assert.ok(hintBoxes.length > 0, `${screen.name}: hint should be drawn quiet (STEREO_QUIET=150)`);
    }

    // When a menu IS present, content.hint must not be drawn.
    env.drawnBoxes.length = 0;
    const menu = new Menu({
      items: [{ label: 'Done', dim: false }, { label: 'Follow-up', dim: false }],
      selectedIndex: 0,
      wrap: true,
      rowGap: 0,
      highlight: false,
      getHeight: () => env.readingRowHeight(),
      draw: (row) => env.drawReadingRow(row),
    });
    const withMenuParts = env.readingParts({
      title: 'Assistant',
      status: '',
      text: 'All done.',
      menu,
      hint: 'Double tap close',
    });
    assertPartsValidAndDisjoint(withMenuParts, screen, env.encodeShellScene);
    assertDrawnBoxesDisjoint(env.drawnBoxes, screen);
    const withMenuText = env.drawnBoxes.filter(b => b.kind === 'text').map(b => b.text).join(' ');
    assert.equal(withMenuText.includes('Double tap'), false, `${screen.name}: hint must be hidden when menu is present`);
  });

  test(`Issue 36 (${screen.name}): voice view shows listening hint with and without words and never overlaps`, () => {
    const env = createStereoEnv(screen);
    const cases = [
      { status: 'Listening', words: '', hint: 'Pause to send', level: 0 },
      { status: 'Listening', words: 'Set a timer for five minutes', hint: 'Click send · Double tap cancel', level: 0.7 },
      { status: 'Thinking...', words: 'Summarize my last ten emails from Alice and draft a reply', hint: 'Click background · Double tap cancel', level: 0 },
      { status: 'Sending...', words: 'the quick brown fox jumps over the lazy dog '.repeat(8), hint: 'Double tap cancel', level: 1 },
    ];
    for (const content of cases) {
      env.drawnBoxes.length = 0;
      const parts = env.listeningParts(content);
      assertPartsValidAndDisjoint(parts, screen, env.encodeShellScene, { ignoreSpeakingCover: content.level > 0 });
      assertDrawnBoxesDisjoint(env.drawnBoxes, screen);

      const renderedText = env.drawnBoxes.filter(b => b.kind === 'text').map(b => b.text).join(' ');
      const firstWord = content.hint.split(' ')[0];
      assert.ok(
        renderedText.includes(firstWord),
        `${screen.name}: voice view must draw hint "${content.hint}" (words="${content.words.slice(0, 20)}"), got "${renderedText}"`,
      );
    }
  });
}
