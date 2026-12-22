const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const vm = require('node:vm');
const ts = require('typescript');
const path = require('node:path');

function load(file, context = {}) {
  const sandbox = { exports: {}, console, ...context };
  sandbox.global = sandbox;
  vm.runInNewContext(ts.transpileModule(fs.readFileSync(path.join(__dirname, '..', file), 'utf8'), {
    compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2020 },
  }).outputText, sandbox);
  return sandbox.exports;
}

const types = () => load('app/native/wear-bridge-types.ts');

function createRemote(options = {}) {
  const {
    phase = 'connected',
    preview = false,
    glassesLocked = false,
    screenOn = true,
    assistantAvailable = true,
    assistantBusy = false,
    mirrorAssistant = true,
    acceptsText = true,
  } = options;

  const bridge = {
    messageListener: null,
    connectionListener: null,
    acks: [],
    events: [],
    isAvailable: () => true,
    onMessage(listener) { this.messageListener = listener; return () => {}; },
    onWatchConnection(listener) {
      this.connectionListener = listener;
      listener({ reachable: true, watchName: 'Watch' });
      return () => {};
    },
    publishState() {},
    sendEvent(event) { this.events.push(event); },
    sendToWatch() {},
    sendAck(_node, seq, ok, message) { this.acks.push({ seq, ok, message }); },
  };

  const calls = {
    assistant: [],
    text: [],
    wake: [],
    launchApp: [],
    focusWindow: [],
    closeWindow: [],
    render: 0,
  };

  let currentScreenOn = screenOn;
  let currentAssistantBusy = assistantBusy;
  const fgWindow = {
    windowId: 'win-1',
    title: 'Terminal',
    appId: 'terminal',
    closeable: true,
    receiveTextInput: acceptsText ? () => {} : undefined,
  };

  const shell = {
    onAssistantActivity() {},
    onAlertShown() {},
    getBatteryLevels: () => ({ watch: null, watchCharging: null }),
    setBatteryLevels() {},
    foregroundWindow: () => fgWindow,
    getForegroundApp: () => ({ appId: fgWindow.appId, title: fgWindow.title }),
    getWindows: () => [fgWindow],
    isScreenOn: () => currentScreenOn,
    wake: (target) => {
      calls.wake.push(target);
      currentScreenOn = true;
      return true;
    },
    sleep: () => { currentScreenOn = false; },
    isAssistantAvailable: () => assistantAvailable,
    getAssistantConversations: () => ({
      current: () => ({ session: { isTurnActive: () => currentAssistantBusy } }),
    }),
    sendToAssistant: (text) => { calls.assistant.push(text); },
    sendTextToForegroundWindow: (text) => { calls.text.push(text); },
    focusWindow: (id) => { calls.focusWindow.push(id); },
    closeWindow: (id) => { calls.closeWindow.push(id); },
    closeAssistant: () => true,
  };

  const setting = (value) => ({ get: () => value });
  const state = {
    phase,
    status: '',
    glassesLocked,
    glassesWorn: null,
    silentMode: false,
    lastHeadsetBattery: null,
  };

  const { WearRemote } = load('app/g2/wear-remote.ts', {
    Date,
    setTimeout: () => 0,
    clearTimeout() {},
    setInterval: () => 0,
    Number, Math, JSON,
    require: (id) => ({
      '../analytics/analytics': { flagAnalyticsEvent() {} },
      '../apps/evenhub/installed-apps': { getInstalledEvenHubApps: () => [], installedEvenHubAppId: (x) => x },
      '../apps/launcher/launch-history-store': { recordAppLaunch() {} },
      '../native/wear-bridge': { wearBridge: bridge, WEAR_PATHS: types().WEAR_PATHS },
      '../ui/dashboard-settings': {
        glassesModelName: () => 'G2',
        onAnySettingChanged() {},
        watchCanUnlockSetting: setting(true),
        watchCrownClockwiseNextSetting: setting(false),
        watchMirrorAssistantSetting: setting(mirrorAssistant),
        watchRemoteEnabledSetting: setting(true),
        watchVibrateOnInputSetting: setting(true),
        watchSoundEffectsSetting: setting(false),
      },
      '../ui/shell/shell': { shell },
      '../ui/shell/voice-activity': { voiceActivity: { subscribe() {}, isActive: () => false } },
      '../version': { FACECLAW_VERSION: 'test' },
    })[id] ?? {},
  });

  const remote = new WearRemote({
    apps: () => [{ appId: 'timer', title: 'Timer' }],
    injectInput: async () => {},
    launchApp: async (appId) => { calls.launchApp.push(appId); },
    connect: async () => {},
    disconnect: async () => {},
    setGlassesLocked() {},
    requestShellRender() { calls.render++; },
    previewInputActive: () => preview,
    getState: () => state,
    appendLog() {},
  });

  const deliver = (pathName, payload) => bridge.messageListener({ path: pathName, payload, nodeId: 'watch-1' });
  return {
    remote, bridge, shell, calls, state, deliver,
    setScreenOn: (v) => { currentScreenOn = v; },
    setAssistantBusy: (v) => { currentAssistantBusy = v; },
  };
}

const settle = () => new Promise((resolve) => setImmediate(resolve));

test('issue 6: watch assistant and text messages are refused when locked or disconnected', async () => {
  const locked = createRemote({ phase: 'connected', glassesLocked: true });
  locked.deliver('/faceclaw/assistant', { text: 'hello', seq: 1 });
  locked.deliver('/faceclaw/text', { text: 'ls', seq: 2 });
  locked.deliver('/faceclaw/command', { command: 'launch-app', appId: 'timer', seq: 3 });
  locked.deliver('/faceclaw/command', { command: 'focus-window', windowId: 'win-1', seq: 4 });
  locked.deliver('/faceclaw/command', { command: 'close-window', windowId: 'win-1', seq: 5 });
  await settle();
  assert.deepEqual(locked.calls.assistant, []);
  assert.deepEqual(locked.calls.text, []);
  assert.deepEqual(locked.calls.launchApp, []);
  assert.deepEqual(locked.calls.focusWindow, []);
  assert.deepEqual(locked.calls.closeWindow, []);
  assert.equal(locked.bridge.acks.length, 5);
  for (const ack of locked.bridge.acks) {
    assert.equal(ack.ok, false);
    assert.match(ack.message, /locked/i);
  }

  const disconnected = createRemote({ phase: 'disconnected', preview: false });
  disconnected.deliver('/faceclaw/assistant', { text: 'hello', seq: 10 });
  disconnected.deliver('/faceclaw/text', { text: 'ls', seq: 11 });
  await settle();
  assert.deepEqual(disconnected.calls.assistant, []);
  assert.deepEqual(disconnected.calls.text, []);
  assert.equal(disconnected.bridge.acks.length, 2);
  for (const ack of disconnected.bridge.acks) {
    assert.equal(ack.ok, false);
    assert.match(ack.message, /not connected/i);
  }

  const preview = createRemote({ phase: 'disconnected', preview: true, glassesLocked: false });
  preview.deliver('/faceclaw/assistant', { text: 'hello', seq: 20 });
  preview.deliver('/faceclaw/text', { text: 'ls', seq: 21 });
  await settle();
  assert.deepEqual(preview.calls.assistant, ['hello']);
  assert.deepEqual(preview.calls.text, ['ls']);
  assert.equal(preview.bridge.acks[0].ok, true);
  assert.equal(preview.bridge.acks[1].ok, true);
});

test('issue 28: second watch question while assistant is busy is refused with a reason', async () => {
  const remote = createRemote({ phase: 'connected', assistantBusy: true });
  remote.deliver('/faceclaw/assistant', { text: 'second question', seq: 1 });
  await settle();
  assert.deepEqual(remote.calls.assistant, []);
  assert.equal(remote.bridge.acks.length, 1);
  assert.equal(remote.bridge.acks[0].ok, false);
  assert.match(remote.bridge.acks[0].message, /working|busy|previous/i);

  remote.setAssistantBusy(false);
  remote.deliver('/faceclaw/assistant', { text: 'next question', seq: 2 });
  await settle();
  assert.deepEqual(remote.calls.assistant, ['next question']);
  assert.equal(remote.bridge.acks[1].ok, true);
});

test('issue 29: assistant query with reply mirroring off tells the watch the answer is on the glasses and clears thinking', async () => {
  const remote = createRemote({ phase: 'connected', mirrorAssistant: false });
  remote.deliver('/faceclaw/assistant', { text: 'what time is it', seq: 7 });
  await settle();
  assert.deepEqual(remote.calls.assistant, ['what time is it']);
  assert.equal(remote.bridge.acks.length, 1);
  assert.equal(remote.bridge.acks[0].ok, true);
  assert.match(remote.bridge.acks[0].message, /glasses/i);
  assert.deepEqual(JSON.parse(JSON.stringify(remote.bridge.events)), [{ type: 'assistant', phase: 'closed', text: '' }]);

  const mirrored = createRemote({ phase: 'connected', mirrorAssistant: true });
  mirrored.deliver('/faceclaw/assistant', { text: 'what time is it', seq: 8 });
  await settle();
  assert.equal(mirrored.bridge.acks[0].ok, true);
  assert.equal(mirrored.bridge.acks[0].message, '');
  assert.deepEqual(mirrored.bridge.events, []);
});

test('issue 37: watch wake while display is already on does not call shell.wake or change focus', async () => {
  const on = createRemote({ phase: 'connected', screenOn: true });
  on.deliver('/faceclaw/command', { command: 'wake', seq: 1 });
  await settle();
  assert.deepEqual(on.calls.wake, []);
  assert.equal(on.calls.render, 0);
  assert.equal(on.bridge.acks.length, 1);
  assert.equal(on.bridge.acks[0].ok, true);
  assert.equal(on.bridge.acks[0].message, 'The display is already on.');

  const off = createRemote({ phase: 'connected', screenOn: false });
  off.deliver('/faceclaw/command', { command: 'wake', seq: 2 });
  await settle();
  assert.deepEqual(off.calls.wake, ['sidebar']);
  assert.equal(off.calls.render, 1);
  assert.equal(off.bridge.acks[0].ok, true);
  assert.equal(off.bridge.acks[0].message, '');
});
