const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const { loader } = require('./helpers/load-typescript.cjs');
const { GrayImage } = require('../.test-build/app/graphics/image.js');
const { BdfFont } = loader({}, { '@nativescript/core': {} })('app/graphics/bdffont.ts');
const font = size => BdfFont.parse(fs.readFileSync(`app/fonts/terminus/ter-u${size}n.bdf`, 'utf8'));
const small = font(12), medium = font(16);

function home(width, height, smallFont = small, clockFont = medium) {
  let now = new Date(2026, 11, 15, 14, 5).getTime();
  let mode = 'minimal', format = '24h', visible = true, turn = null;
  let settingChanged, turnChanged, timer, layer, renders = 0;
  const opened = [];
  const settings = {
    launcherHomeModeSetting: { get: () => mode },
    timeFormatSetting: { get: () => format },
    onAnySettingChanged(fn) { settingChanged = fn; },
  };
  const { BackgroundTaskStore } = loader()('app/assistant/background-tasks.ts');
  const store = new BackgroundTaskStore(() => {}, '', () => now);
  const conversations = { onChanged(fn) { turnChanged = fn; }, current: () => ({ session: { activeTurn: () => turn } }) };
  const shell = {
    getAssistantConversations: () => conversations, getBackgroundTasks: () => store,
    isWindowVisible: () => visible,
    yieldFocusToSidebar: () => opened.push('sidebar'),
    openActivity: id => opened.push(id || 'activity'),
    openBackgroundTaskSurface: id => { opened.push('card:' + id); store.markRead(id); return true; },
  };
  class Frame extends GrayImage {
    rows = [];
    drawText(face, x, y, text, value) {
      assert.ok(x >= 0 && y >= 0 && x + face.measureText(text) <= width && y + face.lineHeight <= height,
        `clipped "${text}" at ${x},${y} on ${width}x${height}`);
      this.rows.push({ x, y, text, value });
      super.drawText(face, x, y, text, value);
    }
  }
  const stack = { getBaseSize: () => ({ width, height }), clearToBase() {} };
  const requestRender = () => { renders++; };
  const load = loader({
    Date: class extends Date { constructor() { super(now); } static now() { return now; } },
    setTimeout(run, delay) { timer = { run, delay }; return timer; },
    clearTimeout(id) { if (timer === id) timer = null; },
  }, {
    '../../graphics/ui-fonts': { getDefaultSmallFont: () => smallFont, getDefaultMediumFont: () => clockFont },
    '../../graphics/image': { GrayImage: Frame },
    '../../graphics/icons': {}, '../../graphics/glyph-wire': {}, '../../graphics/display-list': {},
    '../../ui/icon-grid': { IconGrid: class { constructor(options) { this.options = options; }
      // In row mode, where backing out leaves the grid.
      handleInput(event, ctx) { if (event.type === 'double-click') this.options.onBack(ctx); } enterRowMode() {} resetSelection() {} onFocus() {} paint() {} } },
    '../../ui/menu': {}, '../../ui/window-menu': {}, '../../ui/menu-animation-pref': {},
    '../../ui/dashboard-settings': settings, './dashboard-settings': settings, '../../ui/shell/shell': { shell },
    './launch-history-store': { recordAppLaunch() {}, currentLikelyApps: () => [] },
    './launcher-folders': { getFolderStateFingerprint: () => '' }, './folder-transition': {},
    '../../ui/shell/in-process-window': { createInProcessWindow(options) {
      layer = options.baseLayer;
      return { stack, requestRender, window: options };
    } },
  });
  const { createLauncherWindow } = load('app/apps/launcher/launcher-app.ts');
  const win = createLauncherWindow({ apps: () => [], launchApp: id => opened.push(id) });
  const ctx = { stack, actions: { requestRender } };
  const paint = () => layer.paint(ctx);
  return {
    win, store, opened, paint, rows: () => paint().rows.map(row => row.text),
    input: type => layer.handleInput({ type, source: 'ring' }, ctx),
    timer: () => timer, renders: () => renders, tick(ms) { now += ms; timer.run(); },
    setMode(value) { mode = value; settingChanged(); },
    setFormat(value) { format = value; settingChanged(); },
    setVisible(value) { visible = value; win.onForegroundChanged(value); },
    foreground(value) { turn = value ? { ...value, startedAtMs: now } : null; turnChanged(); },
    task(task, status = 'running') {
      return store.createTask({ task, status, source: 'hermes-detached', conversationId: 'c', hermesSessionId: 's', background: true });
    },
  };
}

for (const [width, height] of [[576, 260], [640, 480], [540, 164]]) {
  test(`Corner Minimal at ${width}×${height} leaves idle glass clear and bounds all live content`, async () => {
    const h = home(width, height);
    const frame = h.paint();
    assert.deepEqual(frame.rows.map(row => row.text), ['14:05', 'Tue 15 Dec']);
    assert.ok(frame.rows.every(row => row.x < width / 3 && row.y < height / 5));
    const pixels = frame.withDrawsBaked().pixels;
    assert.ok(pixels.some(value => value > 0));
    assert.ok(pixels.slice(width * Math.floor(height / 4)).every(value => value === 0));
    assert.equal(h.timer().delay, 60000);
    h.setFormat('12h');
    assert.equal(h.rows()[0], '2:05 PM');
    const run = h.task('**Reply to Manik**');
    assert.ok(h.rows().includes('Working…'));
    h.store.setLiveStep(run.id, 'Checking Slack…');
    assert.equal(h.timer().delay, 1000);
    h.tick(14000);
    assert.deepEqual(h.rows().slice(2), ['● Hermes   00:14', 'Reply to Manik', 'Checking Slack…', '● open']);
    await h.input('click');
    assert.equal(h.opened.pop(), run.id);
    const draft = h.task('Prepare reply');
    assert.match(h.rows()[2], /\+1 more/);
    h.store.markCompleted(draft.id, 'Ready', { kind: 'card', draftId: 'guard',
      title: '**Slack reply to Manik**', lines: ['**Hello** [Manik](https://example.org)', 'A long draft '.repeat(40)] });
    const approval = h.paint().rows.slice(2);
    assert.equal(approval[0].text, '! Approval needed');
    assert.equal(approval[0].value, 255);
    assert.equal(approval[1].text, 'Slack reply to Manik');
    assert.match(approval[2].text, /^Hello Manik/);
    assert.equal(approval.at(-1).text, '● review');
    assert.equal(approval.length, 5);
    await h.input('click');
    assert.equal(h.opened.pop(), 'card:' + draft.id);
    assert.match(h.rows()[2], /Hermes.*00:14/);
    const pending = h.task('Send a note', 'awaiting_confirmation');
    assert.equal(h.rows()[2], '! Approval needed');
    await h.input('click');
    assert.equal(h.opened.pop(), pending.id);
    h.store.cancelTask(pending.id);
    h.store.markCompleted(run.id, '**Reply sent**');
    assert.deepEqual(h.rows().slice(2), ['✓ Hermes   ● view', 'Reply sent']);
    await h.input('click');
    assert.equal(h.opened.pop(), run.id);
    h.store.markRead(run.id);
    assert.deepEqual(h.rows(), ['2:05 PM', 'Tue 15 Dec']);
  });
}

test('Corner gestures, live foreground chat, grid preference and sleep reset', async () => {
  const h = home(576, 260);
  await h.input('click');
  assert.equal(h.opened.pop(), 'activity');
  h.foreground({ task: 'Find my train', liveStep: 'Checking route...' });
  assert.ok(h.rows().includes('Checking route...'));
  await h.input('click');
  assert.equal(h.opened.pop(), 'ai-chat');
  h.foreground(null);
  assert.equal(h.rows().length, 2);
  await h.input('double-click');
  assert.equal(h.opened.pop(), 'sidebar');
  for (const gesture of ['scroll-up', 'scroll-down']) {
    await h.input(gesture);
    assert.equal(h.win.isMinimalHome(), false);
    assert.equal(h.timer(), null);
    await h.input('double-click');
    assert.equal(h.win.isMinimalHome(), true);
  }
  await h.input('scroll-down');
  h.win.setScreenOn(false);
  h.win.setScreenOn(true);
  assert.equal(h.win.isMinimalHome(), true);
  h.paint();
  h.setVisible(false);
  assert.equal(h.timer(), null);
  const before = h.renders();
  h.task('Background');
  assert.equal(h.renders(), before);
  h.setMode('grid');
  h.win.setScreenOn(false);
  h.win.setScreenOn(true);
  assert.equal(h.win.isMinimalHome(), false);
  h.setMode('minimal');
  assert.equal(h.win.isMinimalHome(), true);
});

test('largest supported font metrics keep one draft line and the cue inside a compact iO window', () => {
  const body = Object.assign(Object.create(small), { lineHeight: 21, ascent: 16 });
  const clock = Object.assign(Object.create(medium), { lineHeight: 29, ascent: 22 });
  for (const height of [164, 134]) {
    const h = home(540, height, body, clock);
    const draft = h.task('Draft');
    assert.equal(h.rows().at(-1), '● open');
    h.store.markCompleted(draft.id, 'Done', { kind: 'card', title: 'Reply', lines: ['Draft '.repeat(80)], draftId: 'd' });
    const rows = h.rows();
    assert.equal(rows.at(-1), '● review');
    assert.match(rows.at(-2), /^Draft/);
  }
});
