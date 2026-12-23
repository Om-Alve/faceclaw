// Twilight G2 HUD capabilities: approval card arming/expiry/single-use/voice-edit,
// Tailscale diagnostics + live tool progress, Markdown stripping + paginated answers,
// quiet-hours whispers, NOW.md parsing, and the Twilight Glanceboard widget.
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { loader } = require('./helpers/load-typescript.cjs');

const graphics = require('../.test-build/app/graphics/image.js');
const { BdfFont } = loader({}, { '@nativescript/core': {} })('app/graphics/bdffont.ts');
const font = BdfFont.parse(fs.readFileSync(path.join(__dirname, '../app/fonts/terminus/ter-u12n.bdf'), 'utf8'));
const json = value => JSON.parse(JSON.stringify(value));

const G2 = { screenWidth: 640, screenHeight: 480, top: 96, height: 288 };

function surfaceEnv(initialNow = 10_000) {
  let nowMs = initialNow;
  const geometry = { minWindowTop: () => G2.top, minWindowHeight: () => G2.height, screenWidth: () => G2.screenWidth, SHELL_OPAQUE_BLACK: 1 };
  const { AgentSurfaceLayer } = loader({}, {
    '../../graphics/ui-fonts': { getDefaultSmallFont: () => font },
    '../../graphics/textwrap': require('../.test-build/app/graphics/textwrap.js'),
    '../menu-core': require('../.test-build/app/ui/menu-core.js'),
    '../metrics': require('../.test-build/app/ui/metrics.js'),
    './geometry': geometry,
    // A draft drawn on one page, with its choices.
    './stereo/answer-card': { answerCardPages: () => 1, answerCardIsWhole: () => true, answerCardParts: () => [] },
  })('app/ui/shell/agent-surface-layer.ts');
  const interactions = [], expired = [], voiceEdits = [];
  let closed = 0;
  const layer = new AgentSurfaceLayer({ requestRender() {} }, {
    now: () => nowMs,
    onInteract: (event, source) => interactions.push({ event: json(event), source }),
    onExpired: (meta, source) => expired.push({ meta: json(meta), source }),
    onVoiceEdit: (meta, source) => voiceEdits.push({ meta: json(meta), source }),
    onClose: () => { closed++; },
  });
  const input = type => layer.handleInput({ type, source: 'ring', timestampMs: nowMs }, {});
  const paint = () => layer.paint({}, () => new graphics.GrayImage(G2.screenWidth, G2.screenHeight, 0)).withDrawsBaked();
  return {
    layer, interactions, expired, voiceEdits, input, paint,
    advance: ms => { nowMs += ms; },
    closed: () => closed,
  };
}

test('approval card enforces 500ms arming delay, allows immediate cancel, and makes draftId single-use', () => {
  const { validateAgentSurface } = loader({})('app/assistant/agent-surface.ts');
  const { buildDelegationConfirmSurface } = loader({})('app/assistant/delegation-guard.ts');
  const raw = buildDelegationConfirmSurface({ taskId: 'task-1', task: 'WhatsApp Devopam saying hi', reason: 'Sends a message' });
  const validated = validateAgentSurface(raw);
  assert.equal(validated.ok, true);
  assert.equal(validated.surface.armDelayMs, 500);
  assert.equal(validated.surface.expiresInSec, 90);
  assert.equal(validated.surface.draftId, 'task-1');
  assert.equal(validated.surface.voiceEdit, true);

  const env = surfaceEnv(1000);
  env.layer.apply(validated.surface, 'confirmation');

  // Tap at t=200ms (during 500ms arming window) -> blocked!
  env.advance(200);
  env.input('click');
  assert.equal(env.interactions.length, 0, 'confirm tap blocked during 500ms arming guard');

  // Tap at t=550ms -> fires once; a rapid duplicate tap is ignored (single-use draftId).
  env.advance(350);
  env.input('click');
  env.input('click');
  assert.equal(env.interactions.length, 1);
  assert.match(env.interactions[0].event.actionId, /:confirm$/);

  // Cancel works immediately even at t=50ms.
  const envCancel = surfaceEnv(1000);
  envCancel.layer.apply(validated.surface, 'confirmation');
  envCancel.advance(50);
  envCancel.input('scroll-down'); // Send in background
  envCancel.input('scroll-down'); // Cancel
  envCancel.input('click');
  assert.equal(envCancel.interactions.length, 1);
  assert.match(envCancel.interactions[0].event.actionId, /:cancel$/);
  env.layer.onRemoved();
  envCancel.layer.onRemoved();
});

test('approval card auto-cancels after 90s expiry and supports long-press voice edit', () => {
  const { buildDelegationConfirmSurface } = loader({})('app/assistant/delegation-guard.ts');
  const card = buildDelegationConfirmSurface({ taskId: 'task-2', task: 'Text Sarah running 10 mins late' });
  const env = surfaceEnv(10_000);
  env.layer.apply(card, 'confirmation');

  // Long-press triggers voice edit callback with draftId.
  env.input('long-press');
  assert.equal(env.voiceEdits.length, 1);
  assert.equal(env.voiceEdits[0].meta.draftId, 'task-2');

  // At 89s, not expired yet; at 90s, expires cleanly without ever firing onInteract.
  env.advance(89_000);
  assert.equal(env.layer.checkExpiry(), false);
  env.advance(1_000);
  assert.equal(env.layer.checkExpiry(), true);
  assert.equal(env.interactions.length, 0, 'expiry never auto-sends');
  assert.equal(env.expired.length, 1);
  assert.equal(env.expired[0].meta.draftId, 'task-2');
  assert.equal(env.closed(), 1);
  env.layer.onRemoved();
});

test('BackgroundTaskStore.updatePendingTask revises awaiting_confirmation text cleanly', () => {
  const { BackgroundTaskStore } = loader({})('app/assistant/background-tasks.ts');
  const store = new BackgroundTaskStore(() => {}, '');
  const task = store.createTask({
    task: 'Text Sarah running 10 mins late',
    status: 'awaiting_confirmation',
    source: 'hermes-delegate',
    conversationId: 'c1',
    hermesSessionId: 's1',
    background: false,
  });
  assert.equal(store.updatePendingTask(task.id, 'Text Sarah running 15 mins late'), true);
  assert.equal(store.get(task.id).task, 'Text Sarah running 15 mins late');
  assert.equal(store.get(task.id).summary, 'Text Sarah running 15 mins late');
});

test('Hermes Tailscale URL detection, Tailscale failure hint, and live tool progress events', () => {
  const requests = [];
  const hermes = loader({ setTimeout, clearTimeout, JSON, Object, String, Number, Error }, {
    './sse': { openSseRequest: (url, body, headers, listener) => {
      const request = { url, body: JSON.parse(body), headers, listener, cancel() {} };
      requests.push(request);
      return request;
    } },
  })('app/native/hermes.ts');

  assert.equal(hermes.isTailscaleUrl('http://100.75.142.121:8642/v1'), true);
  assert.equal(hermes.isTailscaleUrl('https://twilight.tail1234.ts.net/v1'), true);
  assert.equal(hermes.isTailscaleUrl('http://100.63.0.1:8642/v1'), false);
  assert.equal(hermes.isTailscaleUrl('http://192.168.1.50:8642/v1'), false);
  assert.equal(hermes.hermesHealthUrl('http://100.75.142.121:8642/v1'), 'http://100.75.142.121:8642/health');
  assert.equal(hermes.hermesNowUrl('http://100.75.142.121:8642'), 'http://100.75.142.121:8642/now');

  const errors = [], activities = [];
  hermes.streamHermesChat({
    apiKey: 'k', model: 'hermes-agent', system: 's', baseUrl: 'http://100.75.142.121:8642/v1', sessionId: 's1',
    messages: [{ role: 'user', content: 'hi' }],
    onToolActivity: label => activities.push(label),
    onDone() {},
    onError: msg => errors.push(msg),
  });
  const req = requests[0];
  req.listener.onLine(`data: ${JSON.stringify({ choices: [{ index: 0, delta: { reasoning_content: 'planning' } }] })}`);
  req.listener.onLine(`data: ${JSON.stringify({ choices: [{ index: 0, delta: { tool_calls: [{ function: { name: 'jev_personal_navigate' } }] } }] })}`);
  req.listener.onLine(`data: ${JSON.stringify({ status: 'Opening WhatsApp chat...' })}`);
  assert.deepEqual(activities, ['Thinking...', 'Working on it', 'Opening WhatsApp chat...']);

  req.listener.onFailure('timeout');
  assert.match(errors[0], /Tailscale VPN/i);
});

test('stripHudMarkdown cleans formatting without breaking math, and AssistantLayer paginates long answers', () => {
  const { stripHudMarkdown, paginateHudLines } = loader({})('app/assistant/hud-text.ts');
  assert.equal(
    stripHudMarkdown('## Summary\n**Done** with `deploy` and [docs](https://example.com).\n2 * 3 = 6'),
    'Summary\nDone with deploy and docs.\n2 * 3 = 6',
  );
  assert.deepEqual(json(paginateHudLines(['a', 'b', 'c', 'd', 'e'], 2)), [['a', 'b'], ['c', 'd'], ['e']]);

  const painted = [];
  const { AssistantLayer } = loader({}, {
    '../../assistant/hud-text': { stripHudMarkdown },
    '../../assistant/progress-labels': { formatElapsedBadge: () => '', formatToolActivityLabel: l => l },
    '../gestures': { GESTURE_CLICK: '●', GESTURE_DOUBLE_CLICK: '●●', gestureHints: pairs => pairs.map(([g, a]) => `${g} ${a}`).join('   ') },
    '../layers': {},
    './input-dialog': {
      createInputDialogMenu: items => ({ items, selectedIndex: 0, setItems(next) { this.items = next; }, select(i) { this.selectedIndex = i; }, handleInput() {} }),
      paintInputDialog: (_image, options) => {
        painted.push(options);
        options.onPageInfo?.({ page: options.pageIndex ?? 0, pages: 3 });
      },
    },
    './notice-view': {},
  })('app/ui/shell/assistant.ts');

  const layer = new AssistantLayer({ requestRender() {} }, { onFollowUp() {}, onCancel() {}, onClose() {} });
  layer.startTurn();
  layer.onTextDelta('**Hello**', '**Hello**');
  layer.onTurnDone();
  layer.paint({}, () => ({}));
  assert.equal(painted.at(-1).text, 'Hello');
  assert.equal(painted.at(-1).pageIndex, 0);
  // After page info reports 3 pages, headerRight shows 1/3 and swipe-left advances to 2/3.
  layer.paint({}, () => ({}));
  assert.equal(painted.at(-1).headerRight, '1/3');
  layer.handleInput({ type: 'swipe-left' }, {});
  layer.paint({}, () => ({}));
  assert.equal(painted.at(-1).headerRight, '2/3');
  assert.equal(painted.at(-1).pageIndex, 1);
  layer.onRemoved();
});

test('Twilight client quiet hours, NOW.md parsing, health probe, and ui.show_whisper DND gating', async () => {
  const twilight = loader({}, { './sse': {} })('app/assistant/twilight-client.ts');
  assert.equal(twilight.isInQuietHours(new Date('2026-12-15T23:30:00'), 22, 8), true);
  assert.equal(twilight.isInQuietHours(new Date('2026-12-15T06:15:00'), 22, 8), true);
  assert.equal(twilight.isInQuietHours(new Date('2026-12-15T14:00:00'), 22, 8), false);
  assert.equal(twilight.isInQuietHours(new Date('2026-12-15T23:30:00'), 0, 0), false);

  const fromMd = twilight.parseTwilightNow('# NOW\n- **Follow up** with Rahul\n- Book flights for [Tokyo](https://x.test)\n');
  assert.deepEqual(json(fromMd.loops), ['Follow up with Rahul', 'Book flights for Tokyo']);

  const fromJson = twilight.parseTwilightNow(JSON.stringify({ next_event: '14:00 Sync w/ Rahul', loops: ['Send **deck**'] }));
  assert.equal(fromJson.nextEvent, '14:00 Sync w/ Rahul');
  assert.deepEqual(json(fromJson.loops), ['Send deck']);

  // Online with /now
  const online = await twilight.fetchTwilightStatus({
    baseUrl: 'http://100.75.142.121:8642/v1',
    fetcher: async url => url.endsWith('/health')
      ? { ok: true, status: 200, text: async () => '{"status":"ok"}' }
      : { ok: true, status: 200, text: async () => '- Ship G2 HUD\n' },
  });
  assert.equal(online.online, true);
  assert.deepEqual(json(online.loops), ['Ship G2 HUD']);

  // Offline on Tailscale sets tailscaleHint
  const offline = await twilight.fetchTwilightStatus({
    baseUrl: 'http://100.75.142.121:8642/v1',
    fetcher: async () => { throw new Error('network unreachable'); },
  });
  assert.equal(offline.online, false);
  assert.equal(offline.tailscaleHint, true);

  // ui.show_whisper suppresses non-urgent whispers in quiet hours, allows urgent
  const { ToolRegistry } = loader({ setTimeout, clearTimeout })('app/assistant/tool-registry.ts');
  const { registerUiTools } = loader({}, {
    './twilight-client': { isInQuietHours: () => true },
  })('app/assistant/ui-tools.ts');
  const shown = [];
  const registry = new ToolRegistry();
  registerUiTools(registry, {
    showAgentSurface: s => { shown.push(s); return { ok: true }; },
    dismissAgentSurface: () => false,
    agentSurfaceState: () => ({ count: shown.length, top: null }),
  });
  const quiet = await registry.callTool('ui.show_whisper', { title: 'Morning briefing', lines: ['Sunny'] }, { proactive: true });
  assert.equal(quiet.ok, true);
  assert.match(quiet.content, /quiet hours/i);
  assert.equal(shown.length, 0);

  const urgent = await registry.callTool('ui.show_whisper', { title: 'Meeting in 5m', lines: ['Rahul'], urgent: true }, { proactive: true });
  assert.equal(urgent.ok, true);
  assert.equal(shown.length, 1);
  assert.equal(shown[0].title, 'Meeting in 5m');
});

test('TwilightWidget paints status, approvals, and NOW loops cleanly on G2 and RayNeo iO slots', async () => {
  const tasks = [{ id: 't1', status: 'awaiting_confirmation', summary: 'WhatsApp Devopam' }];
  const { TwilightWidget } = loader({}, {
    '../../../assistant/twilight-client': {
      TWILIGHT_POLL_INTERVAL_MS: 60_000,
      fetchTwilightStatus: async () => ({
        configured: true, online: true, checkedAtMs: 1, tailscaleHint: true,
        nextEvent: '14:00 Sync w/ Rahul', loops: ['Ship G2 HUD', 'Review PR'],
      }),
    },
    '../../../graphics/textwrap': require('../.test-build/app/graphics/textwrap.js'),
    '../../../ui/dashboard-settings': {
      assistantHermesUrlSetting: { get: () => 'http://100.75.142.121:8642/v1' },
      assistantHermesKeySetting: { get: () => 'k' },
      onAnySettingChanged: () => () => {},
    },
    '../../../ui/metrics': require('../.test-build/app/ui/metrics.js'),
    '../../../ui/shell/shell': {
      shell: { getBackgroundTasks: () => ({ list: () => tasks, pendingApprovalCount: () => 1, runningCount: () => 0, onChanged: () => () => {} }) },
    },
    '../glance-font': { glanceFont: { small: () => font } },
  })('app/apps/glanceboard/widgets/twilight-widget.ts');

  const widget = new TwilightWidget();
  let renders = 0;
  widget.start(() => { renders++; });
  await new Promise(resolve => setImmediate(resolve));
  assert.ok(renders >= 1);
  for (const [w, h] of [[288, 144], [269, 109]]) {
    const img = new graphics.GrayImage(w, h, 0);
    widget.paint(img, { padding: 8 });
    const baked = img.withDrawsBaked();
    assert.ok(baked.pixels.some(p => p === 255), `approval highlight draws on ${w}x${h}`);
  }
  widget.stop();
});

test('AgentSurfaceLayer emits approvedDraft on armed approval cards, and BackgroundTaskStore counts unread approvals', () => {
  const env = surfaceEnv(1_000);
  const approvalCard = {
    kind: 'card',
    id: 'slack-manik',
    title: 'Slack DM: Manik',
    lines: ['Hi Manik!'],
    draftId: 'draft-42',
    armDelayMs: 500,
    expiresInSec: 90,
    actions: [{ id: 'send', label: 'Send' }, { id: 'cancel', label: 'Cancel' }],
  };
  env.layer.apply(approvalCard, { kind: 'hermes', sessionId: 'sid-1' });
  env.advance(600);
  env.input('scroll-down'); // From Not yet to Send
  env.input('click');
  assert.equal(env.interactions.length, 1);
  assert.equal(env.interactions[0].event.actionId, 'send');
  assert.equal(env.interactions[0].event.approvedDraft, true);

  // Cancel on an approval card is NOT marked approvedDraft
  env.layer.apply({ ...approvalCard, draftId: 'draft-43' }, { kind: 'hermes', sessionId: 'sid-1' });
  env.input('scroll-down');
  env.input('scroll-down');
  env.input('click');
  assert.equal(env.interactions.length, 2);
  assert.equal(env.interactions[1].event.actionId, 'cancel');
  assert.equal(env.interactions[1].event.approvedDraft, undefined);

  // BackgroundTaskStore counts both awaiting_confirmation and unread approval cards
  const { BackgroundTaskStore } = loader({})('app/assistant/background-tasks.ts');
  const store = new BackgroundTaskStore(() => {});
  const t = store.createTask({
    task: 'Message Manik', status: 'running', source: 'hermes-delegate',
    conversationId: 'c1', hermesSessionId: 'sid-1', background: true,
  });
  assert.equal(store.pendingApprovalCount(), 0);
  store.markCompleted(t.id, 'Draft ready', approvalCard, 'sid-1');
  assert.equal(store.pendingApprovalCount(), 1, 'unread approval card counts as pending approval');
  store.markRead(t.id);
  assert.equal(store.pendingApprovalCount(), 0, 'marking read clears pending approval badge');
});

test('pure Hermes runs without pre-blocking, armed approval cards skip double-confirm, and top-bar badge renders clearly', async () => {
  const hermes = [];
  const cards = [];
  const settingsStore = new Map();
  let lastSurfaceLayer = null;
  class StubSurfaceLayer {
    constructor(_actions, cbs) { this.cbs = cbs; this.stack = []; lastSurfaceLayer = this; }
    apply(spec, source) { this.stack.push({ spec, source }); return true; }
    hasSurface(id) { return this.stack.some(e => (e.spec.id ?? 'default') === id); }
    dismiss(id) {
      const before = this.stack.length;
      this.stack = id ? this.stack.filter(e => (e.spec.id ?? 'default') !== id) : [];
      if (!this.stack.length && before) this.cbs.onClose();
      return this.stack.length !== before;
    }
    state() {
      const top = this.stack.at(-1);
      return { count: this.stack.length, top: top ? { id: top.spec.id ?? 'default', kind: top.spec.kind, title: top.spec.title } : null };
    }
    showing() { return this.stack.at(-1) ?? null; }
    onRemoved() { this.cbs.onRemoved?.(); }
  }
  const { shell, renderActivityTrayBadge } = loader({ setTimeout, clearTimeout, setInterval: () => 0, clearInterval() {} }, {
    '@nativescript/core': {},
    '../native/anthropic': { streamAnthropicMessage: () => ({ cancel() {} }) },
    '../native/openai': { streamOpenAiResponse: () => ({ cancel() {} }), streamOpenAiChat: () => ({ cancel() {} }) },
    '../native/openai-chat': { streamOpenAiCompatibleChat: () => ({ cancel() {} }) },
    '../native/hermes': {
      HERMES_AGENT_MODEL: 'hermes-agent',
      normalizeHermesUrl: u => u || null,
      streamHermesChat: (opts) => { hermes.push(opts); return { cancel() {} }; },
    },
    '../native/settings-store': {
      getStringSetting: (k, f) => (settingsStore.has(k) ? settingsStore.get(k) : f),
      setStringSetting: (k, v) => { settingsStore.set(k, v); },
    },
    '../native/local-llm': {
      streamLocalModel: () => ({ cancel() {} }),
      isLocalModelReady: () => false,
      isLocalModelSupported: () => true,
      LOCAL_MODEL: { id: 'qwen', label: 'Qwen' },
    },
    '../ui/shell/ambient-cards': { postAmbientCard: c => cards.push(c), dismissAmbientCard() {} },
    './ambient-cards': { postAmbientCard: c => cards.push(c), dismissAmbientCard() {}, onAmbientCardsChanged: () => () => {}, setHermesResultHandler() {} },
    './bridge-client': { assistantBridge: {} },
    '../../assistant/tool-registry': { toolRegistry: { listTools: () => [], callTool: async () => ({ ok: true, content: '' }) } },
    './tool-registry': { toolRegistry: { listTools: () => [], callTool: async () => ({ ok: true, content: '' }) } },
    '../../graphics/shell-scene': { encodeShellScene: () => new Uint8Array([0, 0]) },
    '../../native/frame-timings': { runWithFrame: (_id, fn) => fn(), spanCurrent: (_n, fn) => fn() },
    '../../graphics/image': graphics,
    '../../graphics/plane': {},
    '../../graphics/ui-fonts': { getDefaultSmallFont: () => font },
    '../../graphics/textwrap': require('../.test-build/app/graphics/textwrap.js'),
    '../../g2/events': loader({})('app/g2/events.ts'),
    '../metrics': require('../.test-build/app/ui/metrics.js'),
    '../menu-core': require('../.test-build/app/ui/menu-core.js'),
    '../menu': { MenuLayer: class {} },
    '../input-monitor': loader({})('app/ui/input-monitor.ts'),
    './voice-input': { VoiceInputLayer: class { startCapture() {} onRemoved() {} } },
    './keyboard-input': {},
    './voice-activity': { voiceActivity: { setActive() {} } },
    './agent-surface-layer': { AgentSurfaceLayer: StubSurfaceLayer },
    '../../native/settings-store': {
      getStringSetting: (k, f) => (settingsStore.has(k) ? settingsStore.get(k) : f),
      setStringSetting: (k, v) => { settingsStore.set(k, v); },
    },
    '../notifications': {},
    '../dashboard-settings': new Proxy({
      BRIGHTNESS_VALUES: ['auto', '50', '100'],
      assistantBackendSetting: { get: () => 'direct' },
      assistantModelSetting: { get: () => 'hermes' },
      assistantHermesDelegationSetting: { get: () => true },
      assistantHermesUrlSetting: { get: () => 'http://100.75.142.121:8642/v1' },
      assistantHermesKeySetting: { get: () => 'hk' },
      assistantConfirmDelegationSetting: { get: () => true },
      assistantFastPathSetting: { get: () => true },
      anthropicApiKeySetting: { get: () => '' },
      openAiApiKeySetting: { get: () => '' },
      assistantSkipConfirmationSetting: { get: () => false },
      timeFormatSetting: { get: () => '24h' },
      batteryIndicatorSettingsKey: () => 'b',
      onAnySettingChanged: () => () => {},
      brightnessSetting: { get: () => 'auto', set() {} },
      wakeWordActionSetting: { get: () => 'voice-input' },
    }, { get: (t, p) => (p in t ? t[p] : { get: () => '' }) }),
    '../../g2/wake-gestures': require('../.test-build/app/g2/wake-gestures.js'),
    '../wake-gesture-settings': { wakeGestures: () => ({}), wakeGestureDestination: () => 'default', wakeListenUntil: () => 'click' },
    '../long-press-settings': { longPressActionSetting: { get: () => 'voice-input' }, longPressListenUntilSetting: { get: () => 'click' } },
    '../system-menu': loader({}, {
      '../native/settings-store': { getStringSetting: (k, f) => (settingsStore.has(k) ? settingsStore.get(k) : f) },
    })('app/ui/system-menu.ts'),
    './chrome-layer': { ShellChromeLayer: class {}, sameStatusItem: () => false },
    './modal-layer': {},
    './tool-debug-layer': {},
    './brightness-picker-layer': {},
    './notification-modal-queue': loader({})('app/ui/shell/notification-modal-queue.ts'),
    './notification-popup-timeout': {},
    '../../native/notification-icons': {},
    '../../native/notification-sources': {},
    '../../assistant/date-format': { formatDateTime: () => 'now' },
    './geometry': {
      sidebarWidth: () => 64, minWindowTop: () => 96, minWindowHeight: () => 288,
      switcherPosition: () => 'left', uiDepth: () => 0, screenWidth: () => 640, screenHeight: () => 480,
      appViewportRect: () => ({ x: 64, y: 124, width: 576, height: 260 }),
    },
  })('app/ui/shell/shell.ts');

  shell.configure({
    actions: { requestRender() {}, showAlert() {}, push() {}, pop() {}, dismiss() {} },
    getScreenTimeoutMs: () => null,
    requestShellRender() {},
    onScreenStateChanged() {},
  });

  // 1. Pure Hermes mode from AI Chat (showOverlay = false): dispatches directly so Hermes can draft
  shell.sendToAssistant('Send a message to Manik on Slack saying hi', false);
  assert.equal(hermes.length, 1, 'pure Hermes mode does not block before Hermes drafts');
  assert.equal(shell.getBackgroundTasks().pendingConfirmationCount(), 0);

  // Hermes replies with a guarded Approval Card
  const approvalSpec = {
    kind: 'card',
    id: 'slack-manik',
    title: 'Send Slack DM: Manik',
    lines: ['Hi Manik!'],
    draftId: 'draft-1',
    armDelayMs: 500,
    expiresInSec: 90,
    voiceEdit: true,
    actions: [{ id: 'send', label: 'Send' }, { id: 'cancel', label: 'Cancel' }],
  };
  hermes[0].onDone({ text: 'Draft ready.\n```faceclaw-ui\n' + JSON.stringify(approvalSpec) + '\n```' });
  assert.equal(shell.agentSurfaceState().top.id, 'slack-manik');

  // 2. Tapping Send on the armed approval card skips double-confirmation and dismisses the card
  const { source, spec: shownSpec } = lastSurfaceLayer.stack.at(-1);
  assert.equal(shell.getBackgroundTasks().pendingApprovalCount(), 1, 'the card is kept until it is answered');
  lastSurfaceLayer.cbs.onRetire(shownSpec);
  assert.equal(shell.getBackgroundTasks().pendingApprovalCount(), 0);
  lastSurfaceLayer.cbs.onInteract({
    kind: 'action',
    surfaceId: 'slack-manik',
    title: 'Send Slack DM: Manik',
    actionId: 'send',
    label: 'Send',
    approvedDraft: true,
  }, source);
  assert.equal(hermes.length, 2, 'approvedDraft tap dispatches straight to Hermes without second confirmation');
  assert.equal(shell.agentSurfaceState().count, 0, 'consumed approval card is dismissed');
  hermes[1].onDone({ text: 'Sent!' });

  // 3. Tapping Cancel on a card titled "Send Slack DM: Manik" is never blocked by "Send" in the title
  shell.showAgentSurface(approvalSpec, source);
  lastSurfaceLayer.cbs.onInteract({
    kind: 'action',
    surfaceId: 'slack-manik',
    title: 'Send Slack DM: Manik',
    actionId: 'cancel',
    label: 'Cancel',
  }, source);
  assert.equal(hermes.length, 3, 'Cancel tap dispatches straight to Hermes');
  hermes[2].onDone({ text: 'Cancelled.' });

  // The direct overlay can detach through real shell input, then open the durable result.
  shell.sendToAssistant('Prepare a draft');
  assert.ok(shell.assistantLayer);
  hermes.at(-1).onToolActivity('slack_search');
  const session = shell.getAssistantConversations().current().session;
  assert.equal(session.status, 'Running slack search...');
  await shell.receiveInput({ type: 'click', source: 'ring', timestampMs: Date.now() });
  assert.equal(shell.assistantLayer, null);
  const tasks = shell.getBackgroundTasks();
  assert.equal(tasks.runningCount(), 1);
  const [detached] = tasks.list();
  assert.equal(session.isTurnActive(), false);
  assert.equal(detached.liveStep, 'Running slack search...');
  hermes.at(-1).onToolActivity('calendar.list_events');
  assert.equal(detached.liveStep, 'Checking calendar...');
  shell.openActivity();
  const livePane = shell.activityLayer;
  assert.equal(livePane.selectedTaskId, detached.id);
  const other = tasks.createTask({ task: 'Other', status: 'running', source: 'hermes-detached',
    conversationId: '', hermesSessionId: 'other', background: true });
  shell.stack.push({ onRemoved() {} });
  shell.openActivity(other.id);
  assert.equal(shell.activityLayer, livePane);
  assert.ok(shell.stack.topMatches(layer => layer === livePane));
  assert.equal(livePane.selectedTaskId, other.id);
  tasks.cancelTask(other.id);
  shell.stack.clearToBase();
  hermes.at(-1).onDone({ text: '```faceclaw-ui\n' + JSON.stringify(approvalSpec) + '\n```' });
  assert.equal(tasks.pendingApprovalCount(), 1);
  assert.equal(cards.at(-1).title, 'Approval ready');
  assert.equal(detached.liveStep, undefined);
  shell.openActivity();
  const activity = shell.activityLayer;
  assert.equal(activity.selectedTaskId, detached.id);
  shell.openActivity();
  assert.equal(shell.activityLayer, activity);
  await shell.receiveInput({ type: 'double-click', source: 'ring', timestampMs: Date.now() });
  assert.equal(tasks.pendingApprovalCount(), 1);
  assert.equal(shell.openBackgroundTaskSurface(detached.id), true);
  assert.equal(tasks.pendingApprovalCount(), 1, 'opening it is not answering it');
  assert.equal(lastSurfaceLayer.stack.at(-1).source.sessionId, detached.hermesSessionId);
  lastSurfaceLayer.cbs.onRetire(detached.surface);
  assert.equal(tasks.pendingApprovalCount(), 0);
  assert.equal(shell.openBackgroundTaskSurface(detached.id), false);

  // 4. Readable top-bar badges render crisp non-empty images wider than the old 11x11 diamond
  for (const counts of [
    { approvals: 1, running: 0, unread: 0 },
    { approvals: 0, running: 1, unread: 0 },
    { approvals: 0, running: 0, unread: 1 },
  ]) {
    const badge = renderActivityTrayBadge(counts).withDrawsBaked();
    assert.ok(badge.width > 30, `badge renders text wider than 30px (got ${badge.width})`);
    assert.ok(badge.pixels.some(p => p >= 180), 'badge has visible ink');
  }
});

function hudHarness(screen) {
  const load = loader({}, {
    '../../graphics/image': graphics,
    '../../graphics/ui-fonts': { getDefaultSmallFont: () => font },
    '../../graphics/textwrap': require('../.test-build/app/graphics/textwrap.js'),
    '../menu-core': require('../.test-build/app/ui/menu-core.js'),
    '../metrics': require('../.test-build/app/ui/metrics.js'),
    './geometry': { minWindowTop: () => screen.top, minWindowHeight: () => screen.height,
      screenWidth: () => screen.screenWidth, SHELL_OPAQUE_BLACK: 1 },
    '../graphics/image': graphics, '../graphics/screen-size': {},
    '../graphics/plane': {}, '../native/frame-timings': { spanCurrent: (_name, fn) => fn() },
  });
  const { LayerStack } = load('app/ui/layers.ts');
  const stack = new LayerStack({}, {});
  const paint = layer => {
    const image = new graphics.GrayImage(screen.screenWidth, screen.screenHeight);
    const drawn = [];
    const draw = image.drawText.bind(image);
    image.drawText = (font, x, y, text, value) => {
      drawn.push({ x, y, text, value });
      draw(font, x, y, text, value);
    };
    layer.paint({}, () => image);
    return drawn;
  };
  return { load, stack, paint };
}

const rayNeo = { screenWidth: 540, screenHeight: 220, top: 28, height: 164 };

test('finished answers reserve the Next page row and paint the badge on frame one without another render', async () => {
  for (const screen of [G2, rayNeo]) {
    const { load, paint, stack } = hudHarness(screen);
    const { AssistantLayer } = load('app/ui/shell/assistant.ts');
    let renders = 0;
    const layer = new AssistantLayer({ requestRender() { renders++; } }, {
      onClose: () => assert.fail('page swipe closed the layer'), onFollowUp() {}, onCancel() {},
    });
    stack.push(layer);
    layer.startTurn();
    const lines = Array.from({ length: 36 }, (_, i) => 'Line ' + i);
    layer.onTextDelta('', lines.join('\n'));
    layer.onTurnDone();
    const initial = renders;
    const drawn = paint(layer);
    assert.equal(renders, initial);
    const pages = layer.totalPages;
    assert.ok(pages > 1);
    assert.ok(drawn.some(row => row.text === '1/' + pages));
    assert.ok(drawn.some(row => row.text === 'Next page (1/' + pages + ')'));
    const pageLines = rows => rows.filter(row => row.text.startsWith('Line ')).map(row => row.text);
    await stack.handleInput({ type: 'swipe-left', source: 'watch' });
    const second = paint(layer);
    assert.ok(second.some(row => row.text === '2/' + pages));
    assert.equal(pageLines(second)[0], lines[pageLines(drawn).length]);
    await stack.handleInput({ type: 'swipe-right', source: 'watch' });
    assert.deepEqual(pageLines(paint(layer)), pageLines(drawn));
    await stack.handleInput({ type: 'swipe-down', source: 'watch' });
    await stack.handleInput({ type: 'swipe-down', source: 'watch' });
    await stack.handleInput({ type: 'click', source: 'ring' });
    assert.deepEqual(pageLines(paint(layer)), pageLines(second));
  }
});

test('approval hints, dimmed actions, text pages and exact expiry work on both displays', () => {
  for (const screen of [G2, rayNeo]) {
    const { load, paint } = hudHarness(screen);
    const { AgentSurfaceLayer } = load('app/ui/shell/agent-surface-layer.ts');
    const { buildDelegationConfirmSurface } = load('app/assistant/delegation-guard.ts');
    const card = buildDelegationConfirmSurface({ taskId: 'draft', task: '**Send** `hello`' });
    let now = 0, expired = false;
    const layer = new AgentSurfaceLayer({ requestRender() {} }, {
      now: () => now, onInteract: () => assert.fail('expired draft dispatched'),
      onExpired: () => { expired = true; }, onClose() {}, onVoiceEdit() {},
    });
    layer.apply(card, 'confirmation');
    const locked = paint(layer);
    assert.ok(locked.some(row => /edit.*close/.test(row.text)));
    assert.ok(locked.some(row => row.text === 'Send hello'));
    assert.ok(locked.some(row => row.text === 'Arming…'));
    const send = rows => rows.find(row => row.text === 'Send now').value;
    now = card.armDelayMs;
    const active = paint(layer);
    assert.ok(send(locked) < send(active));
    if (screen === G2) assert.equal(locked.find(row => row.text === 'Cancel').value, active.find(row => row.text === 'Cancel').value);
    now = card.expiresInSec * 1000;
    layer.handleInput({ type: 'click' }, {});
    assert.ok(expired);

    layer.apply({ ...card, lines: Array.from({ length: 8 }, (_, i) => '**Line** ' + i) }, 'confirmation');
    const first = paint(layer);
    if (screen === rayNeo) {
      assert.ok(first.some(row => /1\/\d/.test(row.text)));
      layer.handleInput({ type: 'swipe-left' }, {});
      assert.ok(paint(layer).some(row => /2\/\d/.test(row.text)));
    }
    layer.apply({ kind: 'list', title: 'List', items: [{ id: 'a', label: '**A**', detail: '`Detail`' }] });
    assert.ok(paint(layer).some(row => row.text === 'Detail'));
    layer.apply({ kind: 'briefing', title: 'Brief', pages: [{ heading: '**Heading**', lines: ['`Body`'] }] });
    assert.ok(paint(layer).some(row => row.text === 'Body'));
  }
});

test('Activity preserves guarded unread cards through list and detail, and phone highlights the right task', () => {
  const { load, paint } = hudHarness(rayNeo);
  const { ActivityLayer } = load('app/ui/shell/activity-layer.ts');
  const { BackgroundTaskStore } = load('app/assistant/background-tasks.ts');
  const { summarizeActivityBanner } = load('app/phone-ui/assistant-activity-model.ts');
  const store = new BackgroundTaskStore();
  const start = task => store.createTask({ task, status: 'running', source: 'hermes-detached',
    conversationId: 'conv', hermesSessionId: 'session', background: true });
  const draft = start('**Send**');
  const spec = { kind: 'card', draftId: 'd', title: '**Review**', lines: ['Hello'] };
  store.markCompleted(draft.id, '`Ready`', spec);
  const regular = start('Research');
  store.markCompleted(regular.id, 'Answer');
  const layer = new ActivityLayer({ requestRender() {} }, store, {
    onClose() {}, onOpenSurface(id) { store.markRead(id); },
  });
  assert.equal(store.unreadCount(), 1);
  assert.equal(store.attentionCount(), 1);
  const input = type => layer.handleInput({ type }, {});
  let list = paint(layer);
  if (!list.some(row => row.text === 'Approval ready: Review')) {
    input('scroll-down');
    list = paint(layer);
  }
  assert.ok(list.some(row => row.text.includes('! Approval (1)')));
  assert.ok(list.some(row => row.text === 'Approval ready: Review'));
  assert.ok(list.some(row => row.text.startsWith('[!] Send')));
  input('click');
  const detail = paint(layer);
  assert.ok(detail.some(row => row.text === 'Review & approve'));
  assert.ok(detail.some(row => row.text === 'Ready'));
  assert.ok(detail.some(row => row.text.includes('back')));
  input('double-click');
  assert.equal(store.pendingApprovalCount(), 1);
  start('Running');
  assert.match(summarizeActivityBanner(store).title, /approval ready/i);
  input('click');
  paint(layer);
  input('click');
  assert.equal(store.pendingApprovalCount(), 0);
  store.retireApproval(spec);
  assert.equal(draft.surface, null);
  layer.onRemoved();
});

test('Twilight responds to server settings, ignores superseded probes and prioritizes unread approvals', async () => {
  let url = 'first', key = 'old', changed;
  const pending = [];
  const { BackgroundTaskStore } = loader({})('app/assistant/background-tasks.ts');
  const store = new BackgroundTaskStore();
  const { TwilightWidget } = loader({}, {
    '../../../assistant/twilight-client': { fetchTwilightStatus: options =>
      new Promise(resolve => pending.push({ options, resolve })) },
    '../../../ui/dashboard-settings': {
      assistantHermesUrlSetting: { get: () => url }, assistantHermesKeySetting: { get: () => key },
      onAnySettingChanged(fn) { changed = fn; return () => { changed = null; }; },
    },
    '../../../ui/shell/shell': { shell: { getBackgroundTasks: () => store } },
    '../glance-font': { glanceFont: { small: () => font } },
  })('app/apps/glanceboard/widgets/twilight-widget.ts');
  const widget = new TwilightWidget();
  const paint = () => {
    const rows = [];
    widget.paint({ width: 269, height: 109, drawText(_font, _x, _y, text) { rows.push(text); } }, { padding: 8 });
    return rows;
  };
  widget.start(() => {});
  changed();
  assert.equal(pending.length, 1);
  url = 'second'; changed();
  key = 'new'; changed();
  assert.equal(pending.length, 3);
  assert.deepEqual(json(pending[2].options), { baseUrl: 'second', apiKey: 'new' });
  pending[2].resolve({ configured: true, online: true, loops: [] });
  pending[0].resolve({ configured: true, online: false, loops: ['Stale'] });
  await new Promise(resolve => setImmediate(resolve));
  const create = task => store.createTask({ task, status: 'running', source: 'hermes-detached', conversationId: '', hermesSessionId: 's', background: true });
  const draft = create('Draft');
  store.markCompleted(draft.id, 'Review', { kind: 'card', draftId: 'id', title: 'Review', lines: [] });
  const done = create('**Result**');
  store.markCompleted(done.id, 'Done');
  const rows = paint();
  assert.ok(rows.includes('1 APPROVAL'));
  assert.ok(rows.includes('! Approve: Review'));
  assert.ok(rows.includes('✓ Result'));
  assert.ok(!rows.some(row => row.includes('Stale')));
  create('Working');
  assert.ok(!paint().includes('✓ Result'));
  widget.stop();
  assert.equal(changed, null);
});

test('live steps repaint focused Activity without persisting, reordering or reviving stale progress', () => {
  for (const screen of [G2, rayNeo]) {
    const { load, paint } = hudHarness(screen);
    const { BackgroundTaskStore } = load('app/assistant/background-tasks.ts');
    const { ActivityLayer } = load('app/ui/shell/activity-layer.ts');
    const saves = [];
    const tasks = new BackgroundTaskStore(value => saves.push(value));
    const input = { task: 'Reply to Manik', status: 'running', source: 'hermes-detached',
      conversationId: 'c', hermesSessionId: 's', background: true };
    const first = tasks.createTask(input);
    const other = tasks.createTask({ ...input, task: 'Another task' });
    tasks.markCompleted(other.id, 'Unread');
    let renders = 0;
    const layer = new ActivityLayer({ requestRender() { renders++; } }, tasks, {}, first.id);
    assert.equal(other.unread, true);
    const count = saves.length;
    tasks.setLiveStep(first.id, 'Checking Slack…');
    tasks.setLiveStep(first.id, 'Checking Slack…');
    assert.equal(renders, 1);
    assert.equal(saves.length, count);
    const drawn = paint(layer);
    assert.ok(drawn.some(row => row.text.includes('Checking Slack…')));
    assert.ok(drawn.some(row => row.text === 'Cancel task'));
    assert.ok(drawn.some(row => row.text === 'Reply to Manik'));
    tasks.markRead(other.id);
    assert.doesNotMatch(saves.at(-1), /liveStep|Checking Slack/);
    const restored = new BackgroundTaskStore(() => {}, saves.at(-1));
    assert.equal(restored.get(first.id).status, 'interrupted');
    assert.equal(restored.get(first.id).liveStep, undefined);
    tasks.cancelTask(first.id);
    tasks.setLiveStep(first.id, 'Too late');
    assert.equal(first.liveStep, undefined);
    layer.handleInput({ type: 'double-click' }, {});
    assert.ok(paint(layer).some(row => row.text === 'Activity'));
    layer.onRemoved();
  }
});

test('long confirmation pages include the final instruction and voice edit', () => {
  for (const screen of [G2, rayNeo]) {
    const { load, paint } = hudHarness(screen);
    const { AgentSurfaceLayer } = load('app/ui/shell/agent-surface-layer.ts');
    const { buildDelegationConfirmSurface } = load('app/assistant/delegation-guard.ts');
    const task = 'Send ' + 'quarterly earnings '.repeat(100) + 'to Carol (Edit: Friday)';
    const card = buildDelegationConfirmSurface({ taskId: 'long', task });
    const layer = new AgentSurfaceLayer({ requestRender() {} }, { onInteract() {}, onClose() {}, onVoiceEdit() {} });
    layer.apply(card, 'confirmation');
    const pages = layer.currentPageCount(layer.top());
    assert.ok(pages > 1);
    const shown = [];
    for (let i = 0; i < pages; i++) {
      const rows = paint(layer);
      assert.ok(rows.some(row => row.text.includes(`${i + 1}/${pages}`)));
      shown.push(...rows.map(row => row.text));
      layer.handleInput({ type: 'swipe-left' }, {});
    }
    assert.match(shown.join(' '), /Friday/);
  }
});
