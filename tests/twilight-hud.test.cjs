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
  assert.deepEqual(activities, ['Thinking...', 'jev_personal_navigate', 'Opening WhatsApp chat...']);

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
    },
    '../../../ui/metrics': require('../.test-build/app/ui/metrics.js'),
    '../../../ui/shell/shell': {
      shell: { getBackgroundTasks: () => ({ list: () => tasks, onChanged: () => () => {} }) },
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
