const test = require('node:test');
const assert = require('node:assert/strict');
const { loader } = require('./helpers/load-typescript.cjs');

const GRANTED = 0;
const DENIED = -1;
const PACKAGE_NAME = 'com.faceclaw.app';
const ACTION_APP_DETAILS = 'android.settings.APPLICATION_DETAILS_SETTINGS';
const FLAG_ACTIVITY_NEW_TASK = 0x10000000;

function harness({ granted = [], rationale = () => false, onRequest, now = Date.now } = {}) {
  const held = new Set(granted);
  const requests = [];
  const startedIntents = [];
  const permissionListeners = new Set();
  const resumeListeners = new Set();
  const activity = { name: 'main' };

  const Application = {
    resumeEvent: 'resume',
    on: (event, fn) => { if (event === 'resume') resumeListeners.add(fn); },
    off: (event, fn) => { if (event === 'resume') resumeListeners.delete(fn); },
    android: {
      foregroundActivity: activity,
      startActivity: activity,
      activityRequestPermissionsEvent: 'activityRequestPermissions',
      on: (_event, fn) => permissionListeners.add(fn),
      off: (_event, fn) => permissionListeners.delete(fn),
    },
  };

  function emitResult(requestCode, permissions, grantResults) {
    for (const listener of [...permissionListeners]) {
      listener({ requestCode, permissions, grantResults });
    }
  }

  class Intent {
    constructor(action, data) {
      this.action = action;
      this.data = data;
      this.flags = 0;
    }
    addFlags(flag) {
      this.flags |= flag;
    }
  }
  Intent.FLAG_ACTIVITY_NEW_TASK = FLAG_ACTIVITY_NEW_TASK;

  const context = {
    getPackageName: () => PACKAGE_NAME,
    startActivity: (intent) => startedIntents.push(intent),
  };

  const globals = {
    global: { isAndroid: true, isIOS: false },
    Date: { now },
    Array: { create: (_type, length) => new Array(length) },
    android: {
      content: {
        Intent,
        pm: { PackageManager: { PERMISSION_GRANTED: GRANTED } },
      },
      net: { Uri: { parse: (value) => value } },
      os: { Build: { VERSION: { SDK_INT: 34 } } },
      provider: { Settings: { ACTION_APPLICATION_DETAILS_SETTINGS: ACTION_APP_DETAILS } },
      Manifest: {
        permission: {
          BLUETOOTH_SCAN: 'android.permission.BLUETOOTH_SCAN',
          BLUETOOTH_CONNECT: 'android.permission.BLUETOOTH_CONNECT',
          ACCESS_FINE_LOCATION: 'android.permission.ACCESS_FINE_LOCATION',
        },
      },
    },
    androidx: {
      core: {
        content: {
          ContextCompat: {
            checkSelfPermission: (_ctx, permission) => (held.has(permission) ? GRANTED : DENIED),
          },
        },
        app: {
          ActivityCompat: {
            shouldShowRequestPermissionRationale: (_act, permission) => Boolean(rationale(permission)),
            requestPermissions: (_act, list, code) => {
              const requested = [...list];
              requests.push({ list: requested, code });
              const grantResults = onRequest
                ? onRequest(requested, code)
                : requested.map((permission) => (held.has(permission) ? GRANTED : DENIED));
              emitResult(code, requested, grantResults);
            },
          },
        },
      },
    },
  };

  const androidPermissions = loader(globals, {
    '@nativescript/core': {
      Application,
      Utils: { android: { getApplicationContext: () => context } },
    },
  })('app/g2/android-permissions.ts');

  const loadUi = loader(globals, {
    '@nativescript/core': {
      Application,
      Dialogs: { alert: async () => {}, confirm: async () => true },
      Frame: { topmost: () => null },
      Observable: class { notifyPropertyChange() {} },
    },
    '../native/ios-bluetooth': { iosBluetooth: () => ({}) },
    '../g2/android-permissions': androidPermissions,
    '../native/calendar-permissions': {
      hasCalendarPermission: androidPermissions.hasCalendarPermission,
      ensureCalendarPermission: androidPermissions.ensureCalendarPermission,
    },
    '../native/battery-optimization': {
      isIgnoringBatteryOptimizations: () => true,
      requestIgnoreBatteryOptimizations: () => {},
    },
    '../native/file-access': {
      hasAllFilesAccess: () => true,
      requestAllFilesAccess: () => {},
    },
    '../native/notification-access': {
      isNotificationListenerEnabled: () => true,
      requestNotificationListenerAccess: () => {},
    },
    '../native/media-controller': {
      mediaControllerBridge: { hasAccess: () => true, requestAccess: async () => true },
    },
    './onboarding-navigation': { finishOnboardingNavigation: () => {} },
    './onboarding-state': { isPreviewOnlyMode: () => false, setOnboardingCompleted: () => {} },
  });

  const { PermissionsViewModel } = loadUi('app/phone-ui/permissions-view-model.ts');
  const model = new PermissionsViewModel({ onboarding: false });
  const tap = async (id) => {
    const card = model.cards.find((item) => item.id === id);
    assert.ok(card, `missing card ${id}`);
    card.onCardTap({ object: { bindingContext: card } });
    await new Promise((resolve) => setImmediate(resolve));
  };

  return { androidPermissions, model, requests, startedIntents, tap, held, resumeListeners };
}

test('tapping a permanently denied Android card opens app settings', async () => {
  const cases = ['nearby-devices', 'post-notifications', 'microphone', 'location', 'calendar'];
  for (const cardId of cases) {
    const h = harness({ rationale: () => false });
    await h.tap(cardId);
    assert.equal(h.requests.length, 1, `${cardId} should still attempt the request`);
    assert.equal(h.startedIntents.length, 1, `${cardId} should open app settings`);
    assert.equal(h.startedIntents[0].action, ACTION_APP_DETAILS);
    assert.equal(h.startedIntents[0].data, `package:${PACKAGE_NAME}`);
    assert.equal(h.startedIntents[0].flags & FLAG_ACTIVITY_NEW_TASK, FLAG_ACTIVITY_NEW_TASK);
  }
});

test('first ordinary denial and second prompted denial do not open app settings, next tap does', async () => {
  let denials = 0;
  const h = harness({
    // Android 11+ rationale lifecycle: false before 1st prompt, true after 1st denial,
    // false after 2nd denial (system stops prompting on 3rd tap).
    rationale: () => denials === 1,
    onRequest: (requested) => {
      denials += 1;
      return requested.map(() => DENIED);
    },
  });

  await h.tap('microphone');
  assert.equal(h.startedIntents.length, 0, 'first ordinary denial must not open settings');

  await h.tap('microphone');
  assert.equal(h.startedIntents.length, 0, 'second prompted denial must not open settings');

  await h.tap('microphone');
  assert.equal(h.startedIntents.length, 1, 'tap denied without a prompt must open settings');
});

test('dismissing the prompt does not open settings', async () => {
  let nowMs = 0;
  const h = harness({
    now: () => nowMs,
    onRequest: (requested) => {
      nowMs += 3000;
      return requested.map(() => DENIED);
    },
  });
  await h.tap('microphone');
  assert.equal(h.requests.length, 1);
  assert.equal(h.startedIntents.length, 0);
});

test('cancelled permission request (empty grantResults) does not open settings', async () => {
  const h = harness({
    rationale: () => false,
    onRequest: () => [],
  });
  await h.tap('microphone');
  assert.equal(h.startedIntents.length, 0);
});

test('non-Permissions-page callers do not open settings even when permanently denied', async () => {
  const h = harness({ rationale: () => false });
  await assert.rejects(h.androidPermissions.ensureBlePermissions());
  await assert.rejects(h.androidPermissions.ensureVoicePermissions());
  assert.equal(await h.androidPermissions.requestBlePermissions(), false);
  assert.equal(await h.androidPermissions.requestPostNotificationsPermission(), false);
  assert.equal(await h.androidPermissions.requestMicrophonePermission(), false);
  assert.equal(await h.androidPermissions.ensureCalendarPermission(), false);
  assert.equal(await h.androidPermissions.ensureFineLocationPermission(), false);
  assert.equal(await h.androidPermissions.ensureLocationPermission(), false);
  assert.equal(h.startedIntents.length, 0);
});
