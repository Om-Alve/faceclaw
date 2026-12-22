const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { loader } = require('./helpers/load-typescript.cjs');
const graphics = require('../.test-build/app/graphics/image.js');
const { BdfFont } = loader({}, { '@nativescript/core': {} })('app/graphics/bdffont.ts');
const face = (size) => BdfFont.parse(fs.readFileSync(path.join(__dirname, `../app/fonts/terminus/ter-u${size}n.bdf`), 'utf8'));

const BOTTOM_MARGIN = 8;
const G2 = { width: 640, height: 480, top: 96, band: 288 };
const RAYNEO = { width: 540, height: 220, top: 28, band: 164 };

function harness(screen, small = face(16), large = face(24)) {
  const load = loader({}, {
    '../../graphics/image': graphics, '../graphics/image': graphics,
    '../../graphics/ui-fonts': { getDefaultSmallFont: () => small, getDefaultMediumFont: () => large },
    '../../graphics/textwrap': require('../.test-build/app/graphics/textwrap.js'),
    '../metrics': require('../.test-build/app/ui/metrics.js'),
    './geometry': { minWindowTop: () => screen.top, minWindowHeight: () => screen.band, screenWidth: () => screen.width,
      windowFooterHeight: () => 0, SHELL_OPAQUE_BLACK: 1 },
    '../gestures': { GESTURE_CLICK: '●', GESTURE_DOUBLE_CLICK: '●●', gestureHints: (pairs) => pairs.map(([g, a]) => `${g} ${a}`).join('   ') },
    '../layers': {},
  });
  const canvas = () => {
    const image = new graphics.GrayImage(screen.width, screen.height, 0);
    image.rows = [];
    const draw = image.drawText.bind(image);
    image.drawText = (font, x, y, text, value) => {
      assert.ok(x >= 0 && x + font.measureText(text) <= screen.width, `"${text}" runs off the side`);
      image.rows.push({ font, x, y, text, value });
      draw(font, x, y, text, value);
    };
    return image;
  };
  return { load, canvas, small, large };
}

for (const [name, screen] of [['G2', G2], ['RayNeo iO', RAYNEO]]) {
  test(`${name}: a notice sits at the bottom of the band, two lines at most, and leaves the rest clear`, () => {
    const { load, canvas } = harness(screen);
    const { paintNotice } = load('app/ui/shell/notice-view.ts');
    const image = canvas();
    const rect = paintNotice(image, { source: 'A very long application name '.repeat(6), text: 'word '.repeat(200), hint: '● open   ●● clear' });
    assert.equal(rect.y + rect.height, screen.top + screen.band - BOTTOM_MARGIN);
    assert.equal(image.rows.length, 4, 'hint, source and two lines');
    assert.match(image.rows.at(-1).text, /…$|\.\.\.$/, 'a cut message says so');
    const pixels = image.withDrawsBaked().pixels;
    assert.ok(pixels.subarray(0, screen.width * rect.y).every((value) => value === 0));
    const short = paintNotice(canvas(), { source: 'Slack', text: 'On my way' });
    assert.ok(short.height < rect.height, 'a short notice takes less of the view');
  });

  test(`${name}: the listening view grows upward with speech and keeps the newest words`, () => {
    const { load, canvas, large } = harness(screen);
    const { paintListening } = load('app/ui/shell/notice-view.ts');
    const show = (words) => { const image = canvas(); return { image, rect: paintListening(image, { status: 'Listening', words, hint: 'Pause to send' }) }; };
    const quiet = show(''), few = show('Find dinner'), long = show(Array.from({ length: 90 }, (_, i) => `word${i}`).join(' '));
    assert.ok(quiet.rect.height < few.rect.height && few.rect.height < long.rect.height);
    assert.equal(quiet.rect.y + quiet.rect.height, long.rect.y + long.rect.height, 'the bottom edge stays put');
    assert.ok(long.rect.y >= screen.top, 'stays in the window band');
    const words = long.image.rows.filter((row) => row.font === large);
    assert.ok(words.length >= 1 && words.length <= 3);
    assert.match(words.at(-1).text, /word89$/);
    assert.ok(long.image.rows.every((row) => row.y + row.font.lineHeight <= long.rect.y + long.rect.height), 'nothing spills below');
  });
}

test('a notification shows as a line: a tap opens it in full, a double tap clears it and those behind it', async () => {
  const { load, canvas } = harness(G2);
  const { NotificationPopupLayer } = load('app/ui/shell/notification-popup-layer.ts');
  const make = (summary) => {
    const events = [];
    const layer = new NotificationPopupLayer({
      summary: () => summary, waiting: () => 2,
      full: { paint: () => { events.push('full'); return canvas(); }, handleInput: (event) => { events.push(event.type); } },
      onDismissAll: () => events.push('clear'), onInput: () => {}, onRemoved: () => events.push('removed'),
    });
    return { layer, events, send: (type) => layer.handleInput({ type }, { actions: { requestRender() {} } }) };
  };
  const line = make({ source: 'WhatsApp', text: 'Priya: running late' });
  const image = canvas();
  line.layer.paint({}, () => image);
  assert.ok(image.rows.some((row) => row.text === 'Priya: running late'));
  assert.ok(image.rows.some((row) => row.text.startsWith('+2 more')));
  await line.send('double-click');
  assert.deepEqual(line.events, ['clear']);

  const opened = make({ source: 'WhatsApp', text: 'Priya: running late' });
  await opened.send('click');
  assert.deepEqual(opened.events, [], 'the opening tap does not also press an action');
  opened.layer.paint({}, canvas);
  await opened.send('click');
  assert.deepEqual(opened.events, ['full', 'click']);

  const alert = make(null);
  alert.layer.paint({}, canvas);
  assert.deepEqual(alert.events, ['full'], "an app's own alert opens in full");
});

test('clearing a notification drops the queue without opening the next', () => {
  const { NotificationModalQueue } = loader()('app/ui/shell/notification-modal-queue.ts');
  const opened = [];
  let slept = 0;
  const queue = new NotificationModalQueue({ open: (key) => { opened.push(key); return key; }, isAvailable: () => true, sleep: () => { slept++; } });
  queue.post('a', true); queue.post('b', false); queue.post('c', false);
  queue.dismissedAll('stale');
  assert.equal(queue.queuedKeys().length, 2, 'a popup that is no longer showing clears nothing');
  queue.dismissedAll('a');
  assert.deepEqual(opened, ['a']);
  assert.equal(slept, 1, 'the screen it woke goes back to sleep');
  assert.equal(queue.isShowing(), false);
});
