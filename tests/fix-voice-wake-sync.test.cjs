const test = require('node:test');
const assert = require('node:assert/strict');
const path = require('node:path');
const { boot } = require('../tools/simulator/runtime.cjs');
const { loader } = require('./helpers/load-typescript.cjs');
const { isStereoModule, classic } = require('./helpers/interface-style.cjs');
const images = require('../.test-build/app/graphics/image.js');
const events = require('../.test-build/app/g2/events.js');

test('issue 38: voice.enabled=false does not disable Hey Even wake word sync', async () => {
  const { clock, controller, set } = await boot({
    'voice.enabled': false,
    'voice.wakeWordAction': 'voice-input',
  });
  const wakeCalls = [];
  const communicator = new Proxy({
    setVoiceWakeEnabled: async (enabled) => {
      wakeCalls.push(enabled);
      return true;
    },
    setFaceclawWakeLeaseEnabled: async () => true,
    submitShellScene: async () => {},
  }, {
    get: (target, key) => (key in target ? target[key] : () => Promise.resolve(true)),
  });
  controller.communicator = communicator;
  controller.voiceWakeSent = null;
  controller.syncVoiceWake(communicator);
  assert.deepEqual(wakeCalls, [true], 'wakeWordActionSetting alone should enable voice wake even when voice.enabled=false');

  set('voice.wakeWordAction', 'off');
  await clock.tickAsync(10);
  assert.deepEqual(wakeCalls, [true, false], 'turning wakeWordAction off disables voice wake');

  set('voice.wakeWordAction', 'turn-screen-on');
  await clock.tickAsync(10);
  assert.deepEqual(wakeCalls, [true, false, true], 'turning wakeWordAction back on enables voice wake');
});

test('issue 22: iOS communicator forwards setVoiceWakeEnabled to Kotlin/Native selector', async () => {
  const calls = [];
  const session = {
    setRequiredFirmwareRevisionRevision() {},
    setListenerListener() {},
    setPreviewAnimationListenerListener() {},
    setVoiceWakeEnabledEnabled(enabled) { calls.push(['voiceWake', enabled]); },
    setFaceclawWakeLeaseEnabledEnabled(enabled) { calls.push(['wakeLease', enabled]); return true; },
  };
  class NSObject { static new() { return new this(); } }
  const timers = [];
  const load = loader({
    NSObject,
    NativeClass: () => (cls) => cls,
    setTimeout: (fn, delay) => { timers.push({ fn, delay }); return timers.length; },
    clearTimeout: (id) => { timers[id - 1].cleared = true; },
    FaceclawKitIosGlassesSession: { alloc: () => ({ initWithRightAddressLeftAddressRingAddress: () => session }) },
    FaceclawKitFaceclawBleCommunicatorListener: {},
    FaceclawKitIosAncsListener: {},
    FaceclawKitIosAudioPacketListener: {},
    FaceclawKitFaceclawCompassListener: {},
    FaceclawKitFaceclawImuListener: {},
    FaceclawKitIosAmbientLightListener: {},
    FaceclawKitIosMicStatusListener: {},
    FaceclawKitIosKeyboardEventListener: {},
    console: { log() {}, warn() {} },
  }, {
    '@nativescript/core': { File: {}, knownFolders: {}, path: {} },
    '../g2/firmware-compat': { REQUIRED_FACECLAW_FIRMWARE_VERSION: 37 },
    './kotlin-data': { toData: (b) => b, fromData: (d) => d },
    './ios-graphics': { previewPixels() {} },
    './ios-bluetooth': { iosBluetooth: {} },
  });
  const { FaceclawCommunicatorBridge } = load('app/native/faceclaw-communicator.ios.ts');
  const bridge = new FaceclawCommunicatorBridge({ right: 'r', left: 'l' });
  const drain = async () => {
    for (let i = 0; i < 20; i++) {
      await new Promise((r) => setImmediate(r));
      const next = timers.find((t) => !t.ran && !t.cleared && t.delay === 0);
      if (!next) return;
      next.ran = true;
      next.fn();
    }
  };
  const p1 = bridge.setVoiceWakeEnabled(true);
  const p2 = bridge.setVoiceWakeEnabled(false);
  const p3 = bridge.setFaceclawWakeLeaseEnabled(true);
  await drain();
  assert.equal(await p3, true);
  await Promise.all([p1, p2]);
  assert.deepEqual(calls, [['voiceWake', true], ['voiceWake', false], ['wakeLease', true]]);
});

test('issue 22: ios-preview-controller syncs voice wake and wake lease on connect, setting change, reconnect and disconnect', async () => {
  let wakeAction = 'voice-input';
  let settingsChanged = null;
  let bridge = null;
  const received = [];
  const order = [];
  let screenOn = true;
  let shellOptions = null;

  const captureRestart = loader()('app/native/capture-restart.ts');
  const load = (file, modules, globals = {}) => {
    const loadFn = loader(globals, new Proxy(modules, {
      get(target, id) {
        if (isStereoModule(id)) return classic;
        if (typeof id === 'string' && id.endsWith('/capture-restart')) return captureRestart;
        return target[id];
      },
      has(target, id) {
        return isStereoModule(id) || (typeof id === 'string' && id.endsWith('/capture-restart')) || id in target;
      },
    }));
    return loadFn(file);
  };
  const planes = load('app/graphics/plane.ts', { './image': images });
  const timings = load('app/native/frame-timings.ts', {});
  const { GlanceHost } = load('app/g2/glance-host.ts', {
    '../graphics/image': images,
    '../graphics/plane': planes,
    '../graphics/glyph-wire': { prepareFrameDraws: () => null },
    '../native/frame-timings': timings,
    '../ui/shell/geometry': { minWindowTop: () => 48, screenWidth: () => 640, screenHeight: () => 480 },
    '../util/render-freshness': { beginRenderPass() {}, endRenderPass: () => false },
    './glance-state': require('../.test-build/app/g2/glance-state.js'),
    './wake-gestures': require('../.test-build/app/g2/wake-gestures.js'),
  });

  class Display {
    async configureCompositorScreen() {}
    async configureSurface() {}
    async removeSurface() {}
    async setSurfaceVisible() {}
    async setSurfaceDepth() {}
    async setUnderlayDim() {}
    async setScreenBlanked() {}
    async submitSurfaceFrame() {}
    async submitShellScene() {}
    getCompositePreview() { return new Uint8Array(640 * 480); }
    waitForFrameFinished() { return Promise.resolve('sent'); }
  }
  class PreviewDisplayTarget extends Display {
    activate() {}
    release() {}
  }
  const noop = () => () => {};
  class FaceclawCommunicatorBridge extends Display {
    listeners = {};
    voiceWakeCalls = [];
    wakeLeaseCalls = [];
    constructor(addresses) { super(); bridge = this; this.addresses = addresses; }
    on(kind, fn) { this.listeners[kind] = fn; return () => { if (this.listeners[kind] === fn) delete this.listeners[kind]; }; }
    onStateChange(fn) { return this.on('state', fn); }
    onRingEvent(fn) { return this.on('ring', fn); }
    onWearState(fn) { return this.on('wear', fn); }
    onBatteryState(fn) { return this.on('battery', fn); }
    onCaseState(fn) { return this.on('case', fn); }
    onFirmwareInfo(fn) { return this.on('firmware', fn); }
    onFrameMetrics() { return noop(); }
    onPreviewAnimationFrame() { return noop(); }
    addCompassListener() { return noop(); }
    onAncsRelayFrame() { return noop(); }
    onAncsAuthorization() { return noop(); }
    setRequiresAncs() {}
    ancsRelayAvailable() { return true; }
    rightWriteLimit() { return 20; }
    onPhoneLockSignal() {}
    async writeRawToRight() {}
    async configureBrightness() {}
    async enableWearDetectionAndRequestState() {}
    async playBuzzerSequence() {}
    async setVoiceWakeEnabled(enabled) {
      this.voiceWakeCalls.push(enabled);
      order.push(`voiceWake:${enabled}`);
    }
    async setFaceclawWakeLeaseEnabled(enabled) {
      this.wakeLeaseCalls.push(enabled);
      order.push(`wakeLease:${enabled}`);
      return true;
    }
    async start() {
      order.push('start');
      this.listeners.state?.({ phase: 'connected', status: 'Connected.' });
    }
    async disconnect() {
      order.push('disconnect');
      this.listeners.state?.({ phase: 'disconnected', status: 'Disconnected.' });
    }
    async close() {}
    emitFirmware(extension) {
      this.listeners.firmware?.({ leftVersion: '2.2.9', rightVersion: '2.2.9', extension });
    }
    emitState(phase, status = phase) {
      this.listeners.state?.({ phase, status });
    }
    emitRing(input) {
      this.listeners.ring?.(input);
    }
  }

  const window = { windowId: 'launcher', surfaceId: 'launcher', appId: 'launcher', title: 'Apps', requestRender() {}, setScreenOn() {} };
  const shell = {
    configure: (o) => { shellOptions = o; },
    registerWindow() {},
    focusWindow() {},
    wake: () => { screenOn = true; shellOptions?.onScreenStateChanged(true); return true; },
    sleep: () => { screenOn = false; shellOptions?.onScreenStateChanged(false); },
    isScreenOn: () => screenOn,
    getWindows: () => [window],
    foregroundWindow: () => window,
    getForegroundApp: () => null,
    getBatteryLevels: () => ({}),
    setBatteryLevels() {},
    underlayDim: () => 1,
    getFocus: () => 'app',
    hasOverlay: () => false,
    describeInputTarget: () => 'test',
    paintScene: () => new Uint8Array([0, 0]),
    paintSurface: () => [{ image: new images.GrayImage(640, 480, 0), x: 0, y: 0 }],
    receiveInput: async (input) => { received.push(input); },
  };
  const inputMonitor = load('app/ui/input-monitor.ts', {});
  const modules = {
    '../ui/input-monitor': inputMonitor,
    '../remote/service': { startRemoteInput() {} },
    '../assistant/system-tools': { registerSystemTools() {} },
    '../assistant/tool-registry': { toolRegistry: {} },
    '../assistant/ui-tools': { registerUiTools() {} },
    '../assistant/window-tools': { registerWindowTools() {} },
    '../assistant/navigate-tools': { registerNavigateTools() {} },
    '../assistant/roam-tools': { registerRoamTools() {} },
    '../assistant/bridge-sync': { syncAssistantBridge() {}, stopAssistantBridge() {} },
    '../native/ios-navigation-sensors': {},
    '../native/notification-icons.ios': { bindIosNotifications() {}, iosNotificationsChanged() {}, onIosNotificationPopup: () => () => {}, readActiveNotifications: () => [] },
    '../native/notification-sources': { shouldShowNotificationOnGlasses: () => true },
    '../native/compass.ios': { bindCompassSession() {}, receiveCompassEvent() {} },
    '../native/bandwidth-benchmark.ios': { bindBandwidthBenchmarkSession() {} },
    '@nativescript/core': { File: { fromPath: () => ({ writeTextSync() {} }) }, knownFolders: { documents: () => ({ path: '/tmp' }) }, path },
    '../native/ios-voice-input': { iosVoiceInput: { handleSessionEnded() {}, stopPhoneCapture() {}, setRawSession() {}, recordTo() {}, onSpeechEnd: () => () => {} } },
    '../native/cloud-stt-provider': { transcriptionKey: (v) => v.provider },
    '../ui/shell/voice-activity': { voiceActivity: { setActive() {}, isActive: () => false, subscribe: () => () => {} } },
    '../native/faceclaw-communicator.ios': { FaceclawCommunicatorBridge, resolveIosPeripherals: async (a) => a },
    '../native/preview-display.ios': { PreviewDisplayTarget },
    '../g1/firmware/g1v0-image': { G1V0_IMAGE: { version: '0.5.65' } },
    './ancs-client': { AncsClient: class { state = 'disconnected'; start() {} stop() {} stopCommand() { return new Uint8Array(); } receive() { return false; } } },
    '../native/nightscout-bridge': { nightscoutBridge: { async start() {}, async stop() {} } },
    '../native/weather': { weatherBridge: { setSessionActive() {} } },
    './glance-host': { GlanceHost },
    './events': events,
    '../ui/wake-gesture-settings': { wakeGestureDestination: () => 'switcher' },
    './phone-preview-crop': { phonePreviewCrop: () => null, mirrorToPanelFraction: (_c, nx, ny) => ({ nx, ny }) },
    './lock-screen': { LOCK_SCREEN_SURFACE_ID: 'lock-screen', createLockScreenImage: () => new images.GrayImage(640, 480, 123) },
    './glasses-presence': load('app/g2/glasses-presence.ts', {}),
    './glasses-display-state': require('../.test-build/app/g2/glasses-display-state.js'),
    './device-addresses': { loadDeviceAddresses: () => ({ right: 'AA', left: 'BB', ring: '' }) },
    './ios-peripheral-identity': { deviceAddressError: () => null },
    './wear-remote': { WearRemote: class { schedulePublish() {} } },
    './firmware-compat': load('app/g2/firmware-compat.ts', {}),
    './reconnect-policy': load('app/g2/reconnect-policy.ts', {}),
    './ring-connection': { directRingRole: () => 'phone', noteRingSessionMode() {}, handRingBackToGlassesIfNeeded: () => false },
    './keyboard/service': { keyboardService: { setHost() {}, linkReady() {}, linkLost() {}, retryNow() {}, handleUnhandledKey() {} } },
    '../apps/launcher': { launcherEntries: () => [] },
    '../apps/evenhub/installed-apps': {},
    '../apps/evenhub/manager': { onPhoneShownChanged: () => () => {}, phoneUiButton: () => null },
    '../apps/evenhub/updates': {},
    '../apps/evenhub': {},
    '../apps/launcher/launcher-app': { createLauncherWindow: () => window, LAUNCHER_SURFACE_ID: 'launcher' },
    '../apps/notifications/notifications-app': { NOTIFICATIONS_SURFACE_ID: 'window:notifications', NOTIFICATIONS_WINDOW_ID: 'notifications', createNotificationsAppWindow: () => ({ window }) },
    '../apps/all-apps': { ALL_APPS: [] },
    '../apps/onboarding/onboarding-progress': { claimGlassesOnboardingAutoLaunch: () => false },
    '../ui/shell/worker-window': {},
    '../ui/shell/in-process-window': {},
    '../ui/dashboard-settings': {
      glassesTypeSetting: { get: () => 'g2' },
      glassesModelName: () => 'G2',
      getBrightnessPreferences: () => ({ auto: true, level: 50, minimum: 2, maximum: 100, curve: '0:0,1000:100', fadeMs: 280 }),
      lockScreenEnabledSetting: { get: () => true },
      wakeWordActionSetting: { get: () => wakeAction },
      effectiveRingConnectionMode: () => 'glasses',
      onAnySettingChanged: (fn) => { settingsChanged = fn; return () => {}; },
      previewColorSetting: { get: () => 'white' },
      saveRecordingSetting: { get: () => false },
    },
    '../native/phone-battery': { readPhoneBatteryState: () => ({ battery: 80, charging: false }) },
    '../apps/ios-availability': { iosAppUnavailableReason: () => null },
    '../graphics/glyph-wire': { prepareFrameDraws: () => null },
    '../graphics/plane': planes,
    '../graphics/image': images,
    '../ui/gestures': { makeInputEvent: (e) => e },
    '../ui/layers': { noopLayerActions: {} },
    '../apps/files/text-viewer': {},
    '../ui/shell/keyboard-typing': load('app/ui/shell/keyboard-typing.ts', { './shell': { shell } }),
    '../ui/shell/shell': {
      shell,
      rawInputEventToInputEvent: (event) => ({
        timestampMs: 1000,
        type: event.kind === 'even-ai' && event.eventType === events.EvenAIStatus.EVEN_AI_WAKE_UP ? 'wakeword' : 'unknown',
      }),
    },
    '../ui/shell/geometry': {
      appViewportRect: () => ({ x: 0, y: 0, width: 640, height: 480 }),
      windowEdges: () => ({ top: 'offscreen', right: 'offscreen', bottom: 'offscreen', left: 'offscreen' }),
    },
  };
  const { IosPreviewController } = load('app/g2/ios-preview-controller.ts', modules, {
    setTimeout: () => 0,
    clearTimeout() {},
    setInterval: () => 0,
    clearInterval() {},
    console: { log() {}, warn() {}, error() {} },
    UIDevice: { currentDevice: {} },
    UIApplication: { sharedApplication: { protectedDataAvailable: true } },
    UIApplicationProtectedDataWillBecomeUnavailable: 'lock',
    UIApplicationProtectedDataDidBecomeAvailable: 'unlock',
    UIDeviceBatteryLevelDidChangeNotification: 'level',
    UIDeviceBatteryStateDidChangeNotification: 'state',
    NSNotificationCenter: { defaultCenter: { addObserverForNameObjectQueueUsingBlock: () => 'obs', removeObserver() {} } },
    NSOperationQueue: { mainQueue: {} },
  });

  const controller = new IosPreviewController(() => {}, () => {});
  controller.resume();
  await controller.connect();

  // Voice wake must be supplied before start(), matching Android and GlassesSessionCore.
  assert.ok(order.indexOf('voiceWake:true') >= 0, `expected voiceWake:true in ${JSON.stringify(order)}`);
  assert.ok(order.indexOf('voiceWake:true') < order.indexOf('start'), `voiceWake should precede start: ${JSON.stringify(order)}`);
  assert.deepEqual(bridge.wakeLeaseCalls, [], 'no wake lease before compatible firmware is confirmed');

  // Confirm compatible firmware -> acquires wake lease.
  bridge.emitFirmware(`Faceclaw/${modules['./firmware-compat'].REQUIRED_FACECLAW_FIRMWARE_VERSION}`);
  await new Promise((r) => setImmediate(r));
  assert.deepEqual(bridge.wakeLeaseCalls, [true], 'compatible firmware acquires wake lease');

  // Receiving an even-ai WAKE_UP event reaches shell.receiveInput as wakeword.
  bridge.emitRing({ kind: 'even-ai', containerName: '', eventType: events.EvenAIStatus.EVEN_AI_WAKE_UP, eventSource: 0, systemExitReasonCode: 0, frameId: 0 });
  await controller.inputQueue;
  assert.equal(received.at(-1)?.type, 'wakeword');

  // Toggling wakeWordActionSetting off disables both voice wake and wake lease.
  wakeAction = 'off';
  settingsChanged();
  await new Promise((r) => setImmediate(r));
  assert.deepEqual(bridge.voiceWakeCalls, [true, false]);
  assert.deepEqual(bridge.wakeLeaseCalls, [true, false]);

  // Toggling back on re-enables both.
  wakeAction = 'voice-input';
  settingsChanged();
  await new Promise((r) => setImmediate(r));
  assert.deepEqual(bridge.voiceWakeCalls, [true, false, true]);
  assert.deepEqual(bridge.wakeLeaseCalls, [true, false, true]);

  // Transport reconnect re-acquires the volatile firmware lease.
  bridge.emitState('retrying', 'Reconnecting…');
  bridge.emitState('connected', 'Connected.');
  await new Promise((r) => setImmediate(r));
  assert.deepEqual(bridge.wakeLeaseCalls, [true, false, true, true]);

  // Disconnect releases the wake lease before tearing down.
  await controller.disconnect();
  assert.deepEqual(bridge.wakeLeaseCalls, [true, false, true, true, false]);
});
