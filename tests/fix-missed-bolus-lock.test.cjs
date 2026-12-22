const test = require('node:test');
const assert = require('node:assert/strict');
const { loader } = require('./helpers/load-typescript.cjs');

const READING_INTERVAL_MS = 5 * 60_000;
const COOLDOWN_MINUTES = 60;

test('a missed-bolus alert nobody could see does not use up the cooldown', () => {
  const stored = new Map();
  const posted = [];
  let canShow = false;
  let sync;
  const { startMissedBolusMonitor } = loader({ setTimeout }, {
    '../../native/nightscout-bridge': { nightscoutBridge: { onStateChange: (listener) => { sync = listener; } } },
    '../../native/settings-store': {
      getStringSetting: (key, fallback) => stored.get(key) ?? fallback,
      setStringSetting: (key, value) => stored.set(key, value),
    },
    '../../ui/dashboard-settings': {
      nightscoutMissedBolusAlertsSetting: { get: () => true },
      nightscoutMissedBolusCooldownSetting: { get: () => COOLDOWN_MINUTES },
    },
    '../../ui/shell/shell': {
      shell: { canShowNotifications: () => canShow, postAppNotification: (notification) => posted.push(notification) },
    },
    './missed-bolus-detector': {
      detectMissedBolus: () => ({ classification: 'missed-bolus', reason: 'rise', rise: {} }),
    },
    './missed-bolus-notification': { MissedBolusNotificationLayer: class {} },
  })('app/apps/nightscout/missed-bolus-monitor.ts');
  startMissedBolusMonitor({ appendLog() {}, launchApp() {} });

  let timestampMs = Date.now();
  const nextReading = () => {
    timestampMs += READING_INTERVAL_MS;
    sync({ available: true, latest: { timestampMs }, history: [], boluses: [], carbs: [] });
  };

  nextReading();
  assert.equal(posted.length, 0);
  assert.equal(stored.size, 0, 'the cooldown must not start while locked');

  canShow = true;
  nextReading();
  assert.equal(posted.length, 1);

  nextReading();
  assert.equal(posted.length, 1, 'the cooldown applies once an alert was shown');
});
