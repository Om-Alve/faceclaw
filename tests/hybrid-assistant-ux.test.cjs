const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { loader } = require('./helpers/load-typescript.cjs');
const { Menu } = require('../.test-build/app/ui/menu-core.js');

const flush = () => new Promise(resolve => setImmediate(resolve));
const json = value => JSON.parse(JSON.stringify(value));
const chunk = (content, finish = null) =>
  `data: ${JSON.stringify({ choices: [{ index: 0, delta: { content }, finish_reason: finish }] })}`;
const fence = spec => '```faceclaw-ui\n' + JSON.stringify(spec) + '\n```';
const ctx = {
  localTime: 'Thu Jul 24, 3:15 PM',
  screenOn: true,
  foregroundApp: null,
  foregroundTitle: null,
  headsetBattery: 82,
};

function callTool(call, name, input, text = '') {
  const content = [...(text ? [{ type: 'text', text }] : []), { type: 'tool_use', id: `tool-${name}`, name, input }];
  call.options.onDone({ text, content, stopReason: 'tool_use' });
}

function finishHermes(request, text) {
  request.listener.onLine(chunk(text, 'stop'));
  request.listener.onLine('data: [DONE]');
}

// ---------------------------------------------------------------------------
// 1. session.ts onSurface sessionId forwarding

test('AssistantSession forwards sessionId in onSurface for Hermes model, delegated Hermes, and interactions', async () => {
  const llmCalls = [];
  const hermes = [];
  const frontDesk = options => {
    const call = { options, cancel() {} };
    llmCalls.push(call);
    return call;
  };
  const load = loader({
    global: { isIOS: false, isAndroid: true },
    setTimeout: (fn, ms) => setTimeout(fn, ms === 0 ? 0 : 1e9).unref(),
    clearTimeout,
  }, {
    './sse': {
      openSseRequest: (_url, body, headers, listener) => {
        const req = { body: JSON.parse(body), headers, listener, cancel() {} };
        hermes.push(req);
        return req;
      },
    },
    '../native/anthropic': { streamAnthropicMessage: frontDesk },
    '../native/openai': { streamOpenAiResponse: frontDesk },
    '../native/openai-chat': { streamOpenAiCompatibleChat: frontDesk },
    '../native/local-llm': {
      streamLocalModel: frontDesk,
      isLocalModelReady: () => false,
      isLocalModelSupported: () => true,
      LOCAL_MODEL: { id: 'qwen', label: 'Qwen' },
    },
    '../ui/shell/ambient-cards': { postAmbientCard() {}, dismissAmbientCard() {} },
    './bridge-client': { assistantBridge: {} },
    './tool-registry': { toolRegistry: { listTools: () => [], callTool: async () => ({ ok: true, content: 'ok' }) } },
  });
  const { AssistantSession } = load('app/assistant/session.ts');
  const card = { kind: 'card', id: 'c1', title: 'Status', lines: ['All good'] };

  // A. Hermes as direct model
  const hermesSession = new AssistantSession({
    kind: 'direct',
    llm: { selection: 'hermes', provider: 'hermes', model: 'hermes-agent', apiKey: 'hk', baseUrl: 'http://h:8642' },
  });
  const seenModel = [];
  hermesSession.sendUtterance('Show card', ctx, {
    onTextDelta() {}, onToolActivity() {}, onTurnDone() {}, onError: e => assert.fail(e),
    onSurface: (surface, sessionId) => seenModel.push({ id: surface.id, sessionId }),
  });
  finishHermes(hermes.at(-1), `Done.\n${fence(card)}`);
  assert.equal(seenModel.length, 1);
  assert.equal(seenModel[0].sessionId, hermesSession.history().hermesSessionId);

  // B. Delegated foreground Hermes (while base session is busy, so it gets a -bg-N session)
  const hybridSession = new AssistantSession({
    kind: 'direct',
    llm: { selection: 'hauku', provider: 'anthropic', model: 'haiku', apiKey: 'k' },
    hermesDelegation: { baseUrl: 'http://h:8642', apiKey: 'hk' },
  });
  hybridSession.sendUtterance('First bg', ctx, { onTextDelta() {}, onToolActivity() {}, onTurnDone() {}, onError() {} });
  callTool(llmCalls.at(-1), 'hermes_delegate', { task: 'Background research', background: true });
  await flush();
  const busyReq = hermes.at(-1);

  const seenDelegated = [];
  hybridSession.sendUtterance('Second fg', ctx, {
    onTextDelta() {}, onToolActivity() {}, onTurnDone() {}, onError: e => assert.fail(e),
    onSurface: (surface, sessionId) => seenDelegated.push({ id: surface.id, sessionId }),
  });
  callTool(llmCalls.at(-1), 'hermes_delegate', { task: 'Show card' });
  await flush();
  const fgReq = hermes.at(-1);
  finishHermes(fgReq, fence(card));
  assert.equal(seenDelegated.length, 1);
  assert.equal(seenDelegated[0].sessionId, fgReq.headers['X-Hermes-Session-Id']);
  assert.notEqual(seenDelegated[0].sessionId, busyReq.headers['X-Hermes-Session-Id']);

  // C. Direct sendHermesInteraction on that exact session
  const seenInteraction = [];
  hybridSession.sendHermesInteraction('Tap', ctx, {
    onTextDelta() {}, onToolActivity() {}, onTurnDone() {}, onError: e => assert.fail(e),
    onSurface: (surface, sessionId) => seenInteraction.push({ id: surface.id, sessionId }),
  }, seenDelegated[0].sessionId);
  finishHermes(hermes.at(-1), fence(card));
  assert.equal(seenInteraction.length, 1);
  assert.equal(seenInteraction[0].sessionId, seenDelegated[0].sessionId);
  finishHermes(busyReq, 'Done.');
});

// ---------------------------------------------------------------------------
// 2. Durable BackgroundTaskStore: persistence, cancellation, interrupted-on-restart

test('BackgroundTaskStore persists tasks, cancels live runs, and marks active tasks interrupted on restart', () => {
  let saved = '';
  let now = 1_700_000_000_000;
  const { BackgroundTaskStore, INTERRUPTED_RUNNING_ERROR, INTERRUPTED_CONFIRMATION_ERROR } =
    loader({})('app/assistant/background-tasks.ts');

  const store = new BackgroundTaskStore(val => { saved = val; }, '', () => now);
  let aborted = 0;
  const running = store.createTask({
    task: 'Research flights to Tokyo',
    status: 'running',
    source: 'hermes-delegate',
    conversationId: 'conv-1',
    hermesSessionId: 'faceclaw-s1',
    background: true,
  });
  store.attachLiveCancel(running.id, () => { aborted++; });

  const pending = store.createTask({
    task: 'Email Alice the itinerary',
    status: 'awaiting_confirmation',
    source: 'hermes-delegate',
    conversationId: 'conv-1',
    hermesSessionId: 'faceclaw-s1',
    background: false,
    confirmationReason: 'Sends a message or posts externally',
  });

  const toCancel = store.createTask({
    task: 'Check weather history',
    status: 'running',
    source: 'hermes-detached',
    conversationId: 'conv-2',
    hermesSessionId: 'faceclaw-s2',
    background: true,
  });
  let cancelledSecond = 0;
  store.attachLiveCancel(toCancel.id, () => { cancelledSecond++; });
  assert.equal(store.cancelTask(toCancel.id), true);
  assert.equal(cancelledSecond, 1);
  assert.equal(store.get(toCancel.id).status, 'cancelled');
  // Late completion cannot overwrite cancelled status.
  assert.equal(store.markCompleted(toCancel.id, 'Late result'), null);
  assert.equal(store.get(toCancel.id).status, 'cancelled');

  // Simulate app restart by loading the persisted JSON into a new store instance.
  now += 60_000;
  let savedAfterRestart = '';
  const reloaded = new BackgroundTaskStore(val => { savedAfterRestart = val; }, saved, () => now);
  const recRunning = reloaded.get(running.id);
  const recPending = reloaded.get(pending.id);
  const recCancelled = reloaded.get(toCancel.id);

  assert.equal(recRunning.status, 'interrupted');
  assert.equal(recRunning.error, INTERRUPTED_RUNNING_ERROR);
  assert.equal(recRunning.unread, true);
  assert.equal(recRunning.hermesSessionId, 'faceclaw-s1');
  assert.equal(recRunning.conversationId, 'conv-1');

  assert.equal(recPending.status, 'interrupted');
  assert.equal(recPending.error, INTERRUPTED_CONFIRMATION_ERROR);
  assert.equal(recPending.unread, true);

  assert.equal(recCancelled.status, 'cancelled');
  assert.ok(savedAfterRestart.includes('interrupted'), 'recovery is persisted immediately');
  assert.equal(aborted, 0);
});

// ---------------------------------------------------------------------------
// 3. Local high-confidence native fast path (zero LLM calls + ambiguity fallback)

test('local fast path handles timers, brightness, music, navigation, and activity with zero model calls and falls back on ambiguity', async () => {
  const { matchLocalFastPath, runLocalFastPath } = loader({})('app/assistant/local-fast-path.ts');

  const toolCalls = [];
  let brightness = 'auto';
  let prevCalls = 0;
  let openedActivity = 0;
  const registry = {
    listTools: () => [
      { name: 'timer.set', description: '', inputSchema: {} },
      { name: 'timer.list', description: '', inputSchema: {} },
      { name: 'timer.cancel', description: '', inputSchema: {} },
      { name: 'timer.add_time', description: '', inputSchema: {} },
      { name: 'alarm.set', description: '', inputSchema: {} },
      { name: 'stopwatch.control', description: '', inputSchema: {} },
      { name: 'media.play_pause', description: '', inputSchema: {} },
      { name: 'media.next', description: '', inputSchema: {} },
      { name: 'media.now_playing', description: '', inputSchema: {} },
      { name: 'nav.start_navigation', description: '', inputSchema: {} },
      { name: 'nav.stop_navigation', description: '', inputSchema: {} },
      { name: 'nav.route_status', description: '', inputSchema: {} },
    ],
    callTool: async (name, args) => {
      toolCalls.push({ name, args });
      return { ok: true, content: `ran:${name}` };
    },
  };
  const host = {
    getBrightness: () => brightness,
    setBrightness: val => { brightness = val; return { ok: true, label: val === 'auto' ? 'Auto' : `${val}%` }; },
    previousTrack: async () => { prevCalls++; return { ok: true, content: 'Previous track.' }; },
    openActivity: () => { openedActivity++; return { ok: true, content: 'Activity: 1 running.' }; },
    summarizeActivity: () => 'Activity: 1 running.',
    cancelRunningTask: () => ({ ok: true, content: 'Cancelled task.' }),
  };

  // Timer set with label
  const timerMatch = matchLocalFastPath('Set a 5 minute pasta timer');
  assert.ok(timerMatch);
  assert.equal(timerMatch.domain, 'timer');
  assert.equal(timerMatch.immediateStatus, 'Timer · 5m');
  const timerOutcome = await runLocalFastPath(timerMatch, registry, host);
  assert.equal(timerOutcome.handled, true);
  assert.deepEqual(json(toolCalls.at(-1)), { name: 'timer.set', args: { hours: 0, minutes: 5, seconds: 0, label: 'pasta' } });
  assert.ok(timerOutcome.result.quickActions.some(a => a.label === '+1 min'));

  // Brightness explicit + relative + auto
  const brightUp = await runLocalFastPath(matchLocalFastPath('make it brighter'), registry, host);
  assert.equal(brightUp.handled, true);
  assert.equal(brightness, 70);
  assert.match(brightUp.result.reply, /70%.*switched from Auto/i);

  const brightSet = await runLocalFastPath(matchLocalFastPath('set brightness to 30%'), registry, host);
  assert.equal(brightSet.handled, true);
  assert.equal(brightness, 30);

  const brightAuto = await runLocalFastPath(matchLocalFastPath('auto brightness'), registry, host);
  assert.equal(brightAuto.handled, true);
  assert.equal(brightness, 'auto');

  // Music transport + previous track
  const pauseMusic = await runLocalFastPath(matchLocalFastPath('pause music'), registry, host);
  assert.equal(pauseMusic.handled, true);
  assert.deepEqual(json(toolCalls.at(-1)), { name: 'media.play_pause', args: { target: 'paused' } });
  assert.equal(matchLocalFastPath('Hey Even, navigate to the nearest Starbucks').domain, 'navigation');

  const prevMusic = await runLocalFastPath(matchLocalFastPath('previous track'), registry, host);
  assert.equal(prevMusic.handled, true);
  assert.equal(prevCalls, 1);

  // Spotify requested when media.spotify_play is NOT registered -> falls back cleanly to model!
  const spotifyMatch = matchLocalFastPath('play Daft Punk on Spotify');
  assert.ok(spotifyMatch);
  const spotifyOutcome = await runLocalFastPath(spotifyMatch, registry, host);
  assert.equal(spotifyOutcome.handled, false, 'unregistered tool falls back to model');

  // Navigation
  const navMatch = matchLocalFastPath('walking directions to Central Park');
  assert.ok(navMatch);
  const navOutcome = await runLocalFastPath(navMatch, registry, host);
  assert.equal(navOutcome.handled, true);
  assert.deepEqual(json(toolCalls.at(-1)), {
    name: 'nav.start_navigation',
    args: { destination: 'Central Park', profile: 'walking' },
  });

  // Activity
  const actOutcome = await runLocalFastPath(matchLocalFastPath('show activity'), registry, host);
  assert.equal(actOutcome.handled, true);
  assert.equal(openedActivity, 1);
  for (const phrase of ['show pending approvals', 'Open Hermes activity', 'view my approvals', 'open activity', 'check hermes', 'show approvals']) {
    assert.equal(matchLocalFastPath(phrase).domain, 'activity');
  }
  assert.equal(matchLocalFastPath('Approve the order'), null);

  // Ambiguous / compound / contextual utterances MUST return null so the model handles them!
  for (const ambiguous of [
    'Navigate there',
    'Navigate to my dentist',
    'Navigate to that cafe Sarah mentioned',
    'Set a timer for 5 minutes and text Sarah',
    'How long should I set a timer for pasta?',
    'Set a timer',
    'Pause',
    'Play something upbeat',
    'What is the weather in Tokyo?',
  ]) {
    assert.equal(matchLocalFastPath(ambiguous), null, `should fall back to model: "${ambiguous}"`);
  }
});

test('AssistantSession executes fast path with zero LLM calls and records conversation context for follow-ups', async () => {
  const llmCalls = [];
  const toolCalls = [];
  const frontDesk = options => {
    const call = { options, cancel() {} };
    llmCalls.push(call);
    return call;
  };
  const registry = {
    listTools: () => [{ name: 'timer.set', description: '', inputSchema: {} }],
    callTool: async (name, args) => {
      toolCalls.push({ name, args });
      return { ok: true, content: 'Started a 3 minute timer (timer 1).' };
    },
  };
  const load = loader({
    global: { isIOS: false, isAndroid: true },
    setTimeout: (fn, ms) => setTimeout(fn, ms === 0 ? 0 : 1e9).unref(),
    clearTimeout,
  }, {
    './sse': {},
    '../native/anthropic': { streamAnthropicMessage: frontDesk },
    '../native/openai': { streamOpenAiResponse: frontDesk },
    '../native/openai-chat': { streamOpenAiCompatibleChat: frontDesk },
    '../native/local-llm': {
      streamLocalModel: frontDesk,
      isLocalModelReady: () => false,
      isLocalModelSupported: () => true,
      LOCAL_MODEL: { id: 'qwen', label: 'Qwen' },
    },
    '../ui/shell/ambient-cards': { postAmbientCard() {}, dismissAmbientCard() {} },
    './bridge-client': { assistantBridge: {} },
    './tool-registry': { toolRegistry: registry },
  });
  const { AssistantSession } = load('app/assistant/session.ts');
  const session = new AssistantSession({
    kind: 'direct',
    llm: { selection: 'hauku', provider: 'anthropic', model: 'haiku', apiKey: 'k' },
    fastPath: { enabled: true, host: {} },
  }, registry);

  const metaSeen = [];
  const toolsSeen = [];
  const doneSeen = [];
  session.sendUtterance('set a 3 minute timer', ctx, {
    onTextDelta() {},
    onToolActivity: label => toolsSeen.push(label),
    onTurnMeta: meta => metaSeen.push(meta),
    onTurnDone: result => doneSeen.push(result),
    onError: e => assert.fail(e),
  });
  await flush();

  assert.equal(llmCalls.length, 0, 'no model call for high-confidence fast path');
  assert.equal(toolCalls.length, 1);
  assert.deepEqual(toolsSeen, ['Timer · 3m']);
  assert.equal(doneSeen[0].stopReason, 'fast_path');
  assert.equal(metaSeen[0].fastPath, true);
  assert.equal(typeof metaSeen[0].elapsedMs, 'number');
  assert.equal(session.transcript.at(-1).text, 'Started a 3 minute timer (timer 1).');

  // Follow-up that needs the LLM sees the fast-path turn in history.
  session.sendUtterance('Actually make that a reminder too', ctx, {
    onTextDelta() {}, onToolActivity() {}, onTurnDone() {}, onError() {},
  });
  assert.equal(llmCalls.length, 1);
  assert.equal(llmCalls[0].options.messages[0].content, 'set a 3 minute timer');
  assert.equal(llmCalls[0].options.messages[1].content, 'Started a 3 minute timer (timer 1).');
});

// ---------------------------------------------------------------------------
// 4. Consequential delegation review / confirm / cancel (including tap responses)

test('delegation guard classifies consequential tasks and surface taps honestly without false positives on read-only tasks', () => {
  const guard = loader({})('app/assistant/delegation-guard.ts');

  for (const risky of [
    'Send an email to Alice saying I will be late',
    'Text Sam I am on my way',
    'Invite Alex to dinner',
    'Read my email and call Alex',
    'Send Sam my ETA',
    'Send it',
    'Book two tickets to Dune tonight',
    'Delete the draft folder',
    'Cancel my flight reservation',
    'Schedule a meeting with Bob tomorrow',
  ]) {
    assert.equal(guard.classifyHermesDelegation(risky).consequential, true, risky);
  }

  for (const safe of [
    'What is the address of my dentist?',
    'Tell me the address of my dentist',
    'Check my unread emails from Alice',
    'Research flights to Seattle tonight',
    'Recommend a good book on distributed systems',
    'Summarize today\'s Slack messages',
  ]) {
    assert.equal(guard.classifyHermesDelegation(safe).consequential, false, safe);
  }

  assert.equal(guard.classifySurfaceTapInteraction({
    kind: 'select', surfaceId: 'draft', title: 'Draft', itemId: 'okay', label: 'Approve', index: 0,
  }).consequential, true);

  // Model-flagged confirm=true always gates
  assert.equal(guard.classifyHermesDelegation('Check account status', true).consequential, true);

  // Consequential tap on a Hermes card is gated, including remote cards titled Confirm.
  assert.equal(guard.classifySurfaceTapInteraction({
    kind: 'action', surfaceId: 'email-1', title: 'Email from Alex', actionId: 'send_reply', label: 'Send reply',
  }).consequential, true);
  assert.equal(guard.classifySurfaceTapInteraction({
    kind: 'action', surfaceId: 'confirm-1', title: 'Confirm booking', actionId: 'confirm', label: 'Confirm',
  }).consequential, true);
  assert.equal(guard.classifySurfaceTapInteraction({
    kind: 'select', surfaceId: 'flights', title: 'Flight options', itemId: 'f1', label: '7:15 PM $84', index: 0,
  }).consequential, false);

  const card = guard.buildDelegationConfirmSurface({
    taskId: 't-1',
    task: 'Send an email to Alice',
    reason: 'Sends a message or posts externally',
  });
  assert.ok(card.lines.some(line => /Hermes runs its own tools directly/i.test(line)));
  assert.deepEqual(json(guard.parseDelegationConfirmActionId(card.actions[0].id)), { taskId: 't-1', decision: 'confirm' });
  assert.deepEqual(json(guard.parseDelegationConfirmActionId(card.actions[1].id)), { taskId: 't-1', decision: 'background' });
  assert.deepEqual(json(guard.parseDelegationConfirmActionId(card.actions[2].id)), { taskId: 't-1', decision: 'cancel' });
});

test('consequential delegation pauses before Hermes dispatch, handles tap cancel & confirm, and gates consequential Hermes taps end-to-end in shell', async () => {
  const llmCalls = [];
  const hermes = [];
  const cards = [];
  const settingsStore = new Map();
  const images = require('../.test-build/app/graphics/image.js');
  const font = { lineHeight: 12, ascent: 10, descent: 2, measureText: s => s.length * 6, drawText() {} };
  const gestures = loader({})('app/ui/gestures.ts');
  const layers = loader({}, {
    '../graphics/image': images,
    '../graphics/screen-size': { screenWidth: () => 640, screenHeight: () => 480 },
    '../graphics/plane': { dimPlanes: p => p },
    '../native/frame-timings': { spanCurrent: (_n, fn) => fn() },
    './dashboard-settings': {},
    '../native/voice-control': {},
    './gestures': gestures,
    './viewport': loader({})('app/ui/viewport.ts'),
  })('app/ui/layers.ts');

  const frontDesk = options => {
    const call = { options, cancel() {} };
    llmCalls.push(call);
    return call;
  };
  let lastSurfaceLayer = null;
  class StubSurfaceLayer {
    constructor(_actions, cbs) { this.cbs = cbs; this.stack = []; lastSurfaceLayer = this; }
    apply(spec, source) {
      if (spec.op === 'push') this.stack.push({ spec, source });
      else this.stack = [{ spec, source }];
    }
    hasSurface(id) { return this.stack.some(e => e.spec.id === id); }
    dismiss(id) {
      const before = this.stack.length;
      if (!id) this.stack = [];
      else this.stack = this.stack.filter(e => e.spec.id !== id);
      if (this.stack.length === 0) this.cbs.onClose();
      return this.stack.length !== before;
    }
    state() {
      const top = this.stack.at(-1);
      return { count: this.stack.length, top: top ? { id: top.spec.id, kind: top.spec.kind, title: top.spec.title } : null };
    }
    showing() { return this.stack.at(-1) ?? null; }
    paint(_ctx, below) { return below(); }
    handleInput() {}
    onRemoved() { this.cbs.onRemoved?.(); }
  }

  const load = loader({
    global: { isIOS: false, isAndroid: true },
    setTimeout: (fn, ms) => setTimeout(fn, ms === 0 ? 0 : 1e9).unref(),
    clearTimeout,
    setInterval: () => 0,
    clearInterval: () => {},
  }, {
    './sse': {
      openSseRequest: (_url, body, headers, listener) => {
        const req = { body: JSON.parse(body), headers, listener, cancelled: false, cancel() { this.cancelled = true; } };
        hermes.push(req);
        return req;
      },
    },
    '../native/anthropic': { streamAnthropicMessage: frontDesk },
    '../native/openai': { streamOpenAiResponse: frontDesk },
    '../native/openai-chat': { streamOpenAiCompatibleChat: frontDesk },
    '../native/local-llm': {
      streamLocalModel: frontDesk,
      isLocalModelReady: () => false,
      isLocalModelSupported: () => true,
      LOCAL_MODEL: { id: 'qwen', label: 'Qwen' },
    },
    '../ui/shell/ambient-cards': { postAmbientCard: c => cards.push(c), dismissAmbientCard() {} },
    './ambient-cards': {
      postAmbientCard: c => cards.push(c),
      dismissAmbientCard() {},
      onAmbientCardsChanged: () => () => {},
      setHermesResultHandler() {},
    },
    './bridge-client': { assistantBridge: {} },
    '../../assistant/tool-registry': { toolRegistry: { listTools: () => [], callTool: async () => ({ ok: true, content: '' }) } },
    './tool-registry': { toolRegistry: { listTools: () => [], callTool: async () => ({ ok: true, content: '' }) } },
    '../../graphics/shell-scene': { encodeShellScene: () => new Uint8Array([0, 0]) },
    '../../native/frame-timings': { runWithFrame: (_id, fn) => fn(), spanCurrent: (_n, fn) => fn() },
    '../../graphics/image': images,
    '../../graphics/plane': {},
    '../../graphics/ui-fonts': { getDefaultSmallFont: () => font },
    '../../graphics/textwrap': require('../.test-build/app/graphics/textwrap.js'),
    '../../g2/events': loader({})('app/g2/events.ts'),
    '../gestures': gestures,
    '../layers': layers,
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
      BRIGHTNESS_VALUES: ['auto', '2', '10', '20', '30', '40', '50', '60', '70', '80', '90', '100'],
      assistantBackendSetting: { get: () => 'direct' },
      assistantModelSetting: { get: () => 'hauku' },
      assistantHermesDelegationSetting: { get: () => true },
      assistantHermesUrlSetting: { get: () => 'http://hermes-host:8642' },
      assistantHermesKeySetting: { get: () => 'hk' },
      assistantConfirmDelegationSetting: { get: () => true },
      assistantFastPathSetting: { get: () => true },
      anthropicApiKeySetting: { get: () => 'k' },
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
      '../native/settings-store': {
        getStringSetting: (k, f) => (settingsStore.has(k) ? settingsStore.get(k) : f),
      },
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
  });

  const { shell } = load('app/ui/shell/shell.ts');
  shell.configure({ actions: layers.noopLayerActions, getScreenTimeoutMs: () => null, requestShellRender() {}, onScreenStateChanged() {} });
  shell.wake('sidebar');

  // 1. Consequential hermes.delegate pauses BEFORE dispatch and shows confirmation card!
  shell.sendToAssistant('Text Sam that I am running late', true);
  callTool(llmCalls.at(-1), 'hermes_delegate', { task: 'Text Sam: I am running late', background: false });
  await flush();

  assert.equal(hermes.length, 0, 'Hermes must NOT be called before user confirms');
  const tasks = shell.getBackgroundTasks();
  assert.equal(tasks.pendingConfirmationCount(), 1);
  const pendingTask = tasks.list()[0];
  assert.equal(pendingTask.status, 'awaiting_confirmation');
  assert.equal(shell.agentSurfaceState().top.title, 'Confirm Hermes task');

  // Tap Cancel on the confirmation card -> no Hermes call, task marked cancelled!
  const confirmSpec = lastSurfaceLayer.stack.at(-1).spec;
  const cancelAction = confirmSpec.actions.find(a => a.label === 'Cancel');
  lastSurfaceLayer.cbs.onInteract({
    kind: 'action',
    surfaceId: confirmSpec.id,
    title: confirmSpec.title,
    actionId: cancelAction.id,
    label: cancelAction.label,
  }, lastSurfaceLayer.stack.at(-1).source);
  assert.equal(hermes.length, 0);
  assert.equal(tasks.get(pendingTask.id).status, 'cancelled');

  assert.equal(shell.retryBackgroundTask(pendingTask.id, false), true);
  assert.equal(tasks.get(pendingTask.id).status, 'awaiting_confirmation');
  assert.equal(hermes.length, 0, 'retry needs a fresh decision');
  shell.cancelBackgroundTask(pendingTask.id);

  // 2. Second consequential delegation -> tap "Send in background" -> dispatches & completes!
  shell.sendToAssistant('Book two tickets to Dune', true);
  callTool(llmCalls.at(-1), 'hermes_delegate', { task: 'Book two tickets to Dune tonight', background: true });
  await flush();
  assert.equal(hermes.length, 0);
  const bgPending = tasks.list().find(t => t.status === 'awaiting_confirmation');
  assert.ok(bgPending);
  const confirmSpec2 = lastSurfaceLayer.stack.at(-1).spec;
  const bgAction = confirmSpec2.actions.find(a => a.label === 'Send in background');
  lastSurfaceLayer.cbs.onInteract({
    kind: 'action',
    surfaceId: confirmSpec2.id,
    title: confirmSpec2.title,
    actionId: bgAction.id,
    label: bgAction.label,
  }, lastSurfaceLayer.stack.at(-1).source);
  assert.equal(hermes.length, 1, 'dispatched to Hermes after tap confirm');
  assert.equal(tasks.get(bgPending.id).status, 'running');
  const hermesSid = hermes[0].headers['X-Hermes-Session-Id'];

  // Complete background task with a Hermes card -> stored on task record & follow-up is session-bound!
  const emailCard = {
    kind: 'card', id: 'email-draft', title: 'Draft for Sam', lines: ['Running 10m late.'],
    actions: [{ id: 'send_email', label: 'Send email' }],
  };
  const priorSurface = shell.agentSurfaceState().top;
  finishHermes(hermes[0], fence(emailCard));
  assert.deepEqual(shell.agentSurfaceState().top, priorSurface, 'background completion leaves the current view alone');
  assert.equal(tasks.get(bgPending.id).status, 'completed');
  assert.equal(tasks.get(bgPending.id).surface.id, 'email-draft');

  // Session-bound follow-up from Activity / phone routes straight to the task's exact Hermes session!
  const llmCountBeforeFollowUp = llmCalls.length;
  assert.equal(shell.followUpBackgroundTask(bgPending.id, 'Move it to 8pm instead', false), true);
  assert.equal(llmCalls.length, llmCountBeforeFollowUp, 'no front-desk LLM hop on session-bound follow-up');
  assert.equal(hermes.length, 2);
  assert.equal(hermes[1].headers['X-Hermes-Session-Id'], hermesSid);
  finishHermes(hermes[1], 'Moved to 8pm.');

  // 3. Consequential tap on a Hermes-drawn card ("Send email") is gated before sendHermesInteraction!
  assert.equal(shell.openBackgroundTaskSurface(bgPending.id), true);
  assert.equal(lastSurfaceLayer.stack.at(-1).source.sessionId, hermesSid);
  lastSurfaceLayer.cbs.onInteract({
    kind: 'action',
    surfaceId: 'email-draft',
    title: 'Draft for Sam',
    actionId: 'send_email',
    label: 'Send email',
  }, { kind: 'hermes', sessionId: hermesSid });
  assert.equal(hermes.length, 2, 'consequential surface tap paused before calling Hermes');
  assert.equal(shell.agentSurfaceState().top.title, 'Confirm Hermes task');

  // Confirming that tap dispatches straight to the original hermesSid!
  const tapConfirmSpec = lastSurfaceLayer.stack.at(-1).spec;
  const sendNowAction = tapConfirmSpec.actions.find(a => a.label === 'Send now');
  lastSurfaceLayer.cbs.onInteract({
    kind: 'action',
    surfaceId: tapConfirmSpec.id,
    title: tapConfirmSpec.title,
    actionId: sendNowAction.id,
    label: sendNowAction.label,
  }, lastSurfaceLayer.stack.at(-1).source);
  assert.equal(hermes.length, 3);
  assert.equal(hermes[2].headers['X-Hermes-Session-Id'], hermesSid);
  assert.match(hermes[2].body.messages[1].content, /\[Glasses UI\].*Send email/);
  finishHermes(hermes[2], 'Email sent.');
  assert.equal(shell.retryBackgroundTask(bgPending.id), false);
  shell.followUpBackgroundTask(bgPending.id, 'Send Sam my ETA', false);
  assert.equal(hermes.length, 3, 'phone follow-up is reviewed before dispatch');
  assert.equal(tasks.list()[0].status, 'awaiting_confirmation');
});

// ---------------------------------------------------------------------------
// 5. Glasses UX: progress labels, contextual quick actions, ActivityLayer, phone presenter

test('AssistantLayer formats tool progress, shows fast-path timing, and triggers contextual follow-ups', () => {
  const painted = [];
  const { AssistantLayer } = loader({ setInterval: () => 0, clearInterval: () => {} }, {
    '../gestures': { GESTURE_CLICK: '●', GESTURE_DOUBLE_CLICK: '●●', gestureHints: pairs => pairs.map(([g, a]) => `${g} ${a}`).join('   ') },
    '../layers': {},
    './notice-view': { LISTENING_STATUS: 'Listening', paintListening: (_image, options) => painted.push(options) },
    './input-dialog': {
      createInputDialogMenu: (items = []) => new Menu({ items, selectedIndex: 0, wrap: true, getHeight: () => 1, draw() {} }),
      paintInputDialog: (_image, options) => painted.push(options),
    },
  })('app/ui/shell/assistant.ts');

  const picked = [];
  const layer = new AssistantLayer({ requestRender() {} }, {
    onFollowUp: () => picked.push('follow-up'),
    onClose: () => picked.push('done'),
    onCancel: () => picked.push('cancel'),
  });
  layer.startTurn('Take me home');
  layer.onToolActivity('nav.start_navigation');
  layer.paint({}, () => ({}));
  assert.equal(painted.at(-1).status, 'Starting navigation...');
  assert.equal(painted.at(-1).words, 'Take me home', 'the request stays up while there is no reply');

  layer.setTurnMeta({ fastPath: true, elapsedMs: 7 });
  layer.setQuickActions([{ id: 'nav-stop', label: 'Stop navigation', onSelect: () => picked.push('stop-nav') }]);
  layer.onTextDelta('', 'Navigating to Home.');
  layer.onTurnDone();
  layer.paint({}, () => ({}));
  assert.equal(painted.at(-1).headerRight, 'Fast · 7ms');
  assert.equal(painted.at(-1).status, 'Instant');

  // Scroll to row 2 ("Stop navigation") and click
  layer.handleInput({ type: 'scroll-down' }, {});
  layer.handleInput({ type: 'scroll-down' }, {});
  layer.handleInput({ type: 'click' }, {});
  assert.deepEqual(picked, ['stop-nav']);
});

test('ActivityLayer lists tasks, supports detail inspection, cancellation, retry, and phone presenter formats banners', () => {
  const { BackgroundTaskStore } = loader({})('app/assistant/background-tasks.ts');
  const { summarizeActivityBanner, presentPhoneTask } = loader({})('app/phone-ui/assistant-activity-model.ts');
  const painted = [];
  const { ActivityLayer } = loader({ setInterval: () => 0, clearInterval: () => {} }, {
    '../../graphics/ui-fonts': { getDefaultSmallFont: () => ({ measureText: s => s.length * 6 }) },
    '../../graphics/textwrap': require('../.test-build/app/graphics/textwrap.js'),
    '../gestures': { GESTURE_CLICK: '●', GESTURE_DOUBLE_CLICK: '●●', GESTURE_SCROLL: '↕', gestureHints: pairs => pairs.map(([g, a]) => `${g} ${a}`).join('   ') },
    '../layers': {},
    './input-dialog': {
      createInputDialogMenu: (items = []) => new Menu({ items, selectedIndex: 0, wrap: true, getHeight: () => 1, draw() {} }),
      paintInputDialog: (_image, options) => painted.push(options),
    },
  })('app/ui/shell/activity-layer.ts');

  const store = new BackgroundTaskStore();
  assert.equal(summarizeActivityBanner(store).visible, false);

  const running = store.createTask({
    task: 'Research hotels in Kyoto',
    status: 'running',
    source: 'hermes-delegate',
    conversationId: 'c1',
    hermesSessionId: 's1',
    background: true,
  });
  const banner = summarizeActivityBanner(store);
  assert.equal(banner.visible, true);
  assert.match(banner.title, /Hermes running/);
  assert.equal(presentPhoneTask(running).canCancel, true);
  assert.equal(presentPhoneTask(running).canRetry, false);

  const events = [];
  const layer = new ActivityLayer({ requestRender() {} }, store, {
    onResolveConfirmation: (id, d) => events.push(['confirm', id, d]),
    onCancelTask: id => { events.push(['cancel', id]); store.cancelTask(id); },
    onRetryTask: id => events.push(['retry', id]),
    onFollowUpTask: id => events.push(['follow-up', id]),
    onOpenSurface: id => events.push(['surface', id]),
    onClose: () => events.push(['close']),
  });

  layer.paint({}, () => ({}));
  assert.equal(painted.at(-1).title, 'Activity');
  assert.match(painted.at(-1).status, /1 running/);

  // Click opens task detail on Back, so a stray tap cancels nothing; "Cancel task" is a scroll away.
  layer.handleInput({ type: 'click' }, {});
  layer.paint({}, () => ({}));
  assert.equal(painted.at(-1).title, 'Task · Running');
  layer.handleInput({ type: 'click' }, {});
  layer.paint({}, () => ({}));
  assert.equal(painted.at(-1).title, 'Activity');
  assert.deepEqual(events, []);
  layer.handleInput({ type: 'click' }, {});
  layer.handleInput({ type: 'scroll-down' }, {});
  layer.handleInput({ type: 'click' }, {});
  assert.deepEqual(events, [['cancel', running.id]]);
  assert.equal(store.get(running.id).status, 'cancelled');
  assert.equal(presentPhoneTask(store.get(running.id)).canRetry, true);
  layer.handleInput({ type: "double-click" }, {});
  for (let i = 0; i < 8; i++) {
    store.createTask({ task: 'Task ' + i, status: 'running', source: 'hermes-delegate', conversationId: 'c1', hermesSessionId: 's1', background: true });
  }
  layer.paint({}, () => ({}));
  assert.ok(painted.at(-1).menu.items.some(row => row.taskId === running.id), 'older entries remain accessible');
  layer.onRemoved();
});

test('systemMenuEntries shows Activity only when background tasks need attention', () => {
  let raw = '';
  const systemMenu = loader({}, {
    '../native/settings-store': {
      getStringSetting: (k, f) => (k === 'assistant.backgroundTasks' ? raw : f),
    },
  })('app/ui/system-menu.ts');

  assert.equal(systemMenu.systemMenuEntries({ closeable: true }).some(e => e.action === 'activity'), false);
  raw = JSON.stringify({ version: 1, tasks: [{ id: '1', status: 'running', unread: false }] });
  const entries = systemMenu.systemMenuEntries({ closeable: true });
  const act = entries.find(e => e.action === 'activity');
  assert.ok(act);
  assert.equal(act.label, 'Activity (1)');
  assert.equal(entries[0], act);
});

test('VoiceInputLayer shows mode-specific listening status and drives MicLevelMeter when available', () => {
  const painted = [];
  let micListener = null;
  let statusListener = null;
  const { VoiceInputLayer } = loader({
    global: { isIOS: false },
    setTimeout: () => 0,
    clearTimeout: () => {},
    setInterval: () => 0,
    clearInterval: () => {},
  }, {
    '../../native/voice-control': {
      voiceControlBridge: {
        onTranscript: () => () => {},
        onStatus: cb => { statusListener = cb; return () => {}; },
        onSpeechEnd: () => () => {},
        onMicLevel: cb => { micListener = cb; return () => { micListener = null; }; },
        cancelPushToTalk() {},
      },
    },
    '../../native/anthropic': { refineDictation: () => ({ cancel() {} }) },
    '../dashboard-settings': { anthropicApiKeySetting: { get: () => '' } },
    '../gestures': { GESTURE_CLICK: '●', GESTURE_DOUBLE_CLICK: '●●', gestureHints: () => '' },
    '../listening-header': {
      MicLevelMeter: class {
        width = 46;
        start(_req, _vis, src) { this.unsub = src.onMicLevel(() => {}); }
        stop() { this.unsub?.(); }
        mark() { return { width: 32, paint() {} }; }
      },
    },
    './notice-view': { LISTENING_STATUS: 'Listening', paintListening: (_image, options) => painted.push(options) },
    './input-dialog': {
      createInputDialogMenu: (items = []) => new Menu({ items, selectedIndex: 0, wrap: true, getHeight: () => 1, draw() {} }),
      paintInputDialog: (_image, options) => painted.push(options),
    },
  })('app/ui/shell/voice-input.ts');

  const layer = new VoiceInputLayer({
    actions: { requestRender() {}, startVoiceCapture() {}, stopVoiceCapture() {} },
    onClosed() {},
    dismiss() {},
    sendTargets: [{ id: 'assistant', label: 'Send', onSend() {} }],
    handsFree: true,
  });
  layer.startCapture();
  assert.ok(micListener, 'mic meter subscribed when onMicLevel is available');
  statusListener({ status: 'Listening...', listening: true, detail: '' });
  layer.paint({}, () => ({}));
  assert.equal(painted.at(-1).status, 'Listening');
  assert.match(painted.at(-1).hint, /^Pause to finish/, 'without auto-send a pause leads to the review menu');
  assert.ok(painted.at(-1).widget, 'the level mark shows while listening');
  layer.onRemoved();
  assert.equal(micListener, null, 'mic meter unsubscribed on close');
});

test('explicit play and pause commands only toggle when the state must change', async () => {
  let playbackState = 'paused', toggles = 0;
  const { registerSystemTools } = loader({ global: { isIOS: true } }, {
    '../native/calendar': {}, '../native/calendar-permissions': {},
    '../native/media-controller': { mediaControllerBridge: {
      start() {}, snapshot: () => ({ playbackState, canPlayPause: true }), playPause() { toggles++; },
    } },
    '../native/spotify': { spotifyService: () => null },
    '../native/notification-icons': {}, '../ui/shell/shell': {}, './tool-registry': {},
    '../ui/dashboard-settings': {}, './date-format': {},
  })('app/assistant/system-tools.ts');
  const tools = new Map();
  registerSystemTools({ registerSystemTool: (spec, handler) => tools.set(spec.name, handler) });
  const control = tools.get('media.play_pause');
  await control({ target: 'paused' });
  assert.equal(toggles, 0);
  await control({ target: 'playing' });
  assert.equal(toggles, 1);
  playbackState = 'playing';
  await control({ target: 'playing' });
  assert.equal(toggles, 1);
  await control({ target: 'paused' });
  assert.equal(toggles, 2);
});

test('clearing finished tasks keeps one whose approval is still waiting', () => {
  const { BackgroundTaskStore } = loader({})('app/assistant/background-tasks.ts');
  const store = new BackgroundTaskStore();
  const make = (surface) => {
    const task = store.createTask({ task: 'x', status: 'running', source: 'hermes-delegate', conversationId: 'c', hermesSessionId: 's', background: true });
    store.markCompleted(task.id, 'done', surface);
    return task.id;
  };
  const waiting = make({ kind: 'card', title: 'Send?', lines: [], draftId: 'd' });
  assert.equal(store.hasClearable(), false);
  const finished = make(null);
  assert.equal(store.clearFinished(), 1);
  assert.equal(store.get(finished), null);
  assert.ok(store.get(waiting));
  store.markRead(waiting);
  assert.equal(store.clearFinished(), 1);
});
