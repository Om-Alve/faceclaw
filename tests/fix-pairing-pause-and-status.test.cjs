const test = require('node:test');
const assert = require('node:assert/strict');
const { loader } = require('./helpers/load-typescript.cjs');
const { bytesToHex } = require('../.test-build/app/g2/even-advertisement.js');
const pairingCandidates = require('../.test-build/app/g2/pairing-candidates.js');

const ascii = (s) => bytesToHex(Array.from(s).map((c) => c.charCodeAt(0)));
const wireOf = (human) => bytesToHex(human.split(':').map((h) => parseInt(h, 16)).reverse());

function makeArm(side, serial, address, seenAtMs) {
  const tail = address.replace(/:/g, '').slice(-6);
  return {
    address,
    name: `Even G2_32_${side === 'left' ? 'L' : 'R'}_${tail}`,
    manufacturerData: '4552' + ascii(serial) + wireOf(address) + '01',
    rssi: -52,
    txPower: null,
    connectable: true,
    bonded: false,
    source: 'scan',
    seenAtMs,
  };
}

function harness() {
  let now = 10_000;
  let scanCallbacks = null;
  const intervals = [];

  class FakeDate extends Date {
    static now() { return now; }
  }

  class DeviceDiscoveryBridge {
    constructor() {
      this.bluetoothEnabled = true;
    }
    startScan(callbacks) {
      scanCallbacks = callbacks;
      return true;
    }
    stopScan() {
      scanCallbacks = null;
    }
    emitBondedDevices() {}
  }

  const load = loader({
    global: { isAndroid: true, isIOS: false },
    Date: FakeDate,
    setInterval: (fn, ms) => {
      const entry = { fn, ms, cleared: false };
      intervals.push(entry);
      return entry;
    },
    clearInterval: (entry) => {
      if (entry) entry.cleared = true;
    },
  }, {
    '@nativescript/core': {
      Application: { suspendEvent: 'suspend', resumeEvent: 'resume', on() {}, off() {} },
      Frame: { topmost: () => null },
      Observable: class { notifyPropertyChange() {} },
    },
    './onboarding-navigation': { finishOnboardingNavigation() {} },
    '../native/ble-permissions': { ensureBlePermissions: async () => {} },
    '../g2/device-addresses': {
      loadDeviceAddresses: () => ({ right: '', left: '', ring: '' }),
      loadPairedGlassesIdentity: () => null,
      saveDeviceAddresses() {},
      savePairedGlassesIdentity() {},
    },
    '../util/format-error': { formatErrorMessage: String },
    '../g2/pairing-candidates': pairingCandidates,
    '../ui/dashboard-settings': { glassesTypeSetting: { get: () => 'g2', set() {} } },
    '../native/device-discovery': { DeviceDiscoveryBridge },
    './onboarding-state': {
      hasCompletedOnboarding: () => true,
      ownsRing: () => true,
      setPreviewOnlyMode() {},
    },
  });

  const { PairingViewModel } = load('app/phone-ui/pairing-view-model.ts');
  const model = new PairingViewModel({ onboarding: false });

  return {
    model,
    get now() { return now; },
    advance(ms) { now += ms; },
    advertise(raw) { scanCallbacks.onAdvertisement(raw); },
    tick() {
      for (const entry of intervals) {
        if (!entry.cleared) entry.fn();
      }
    },
    tapRow(row) {
      row.onRowTap({ object: { bindingContext: row } });
    },
  };
}

test('pausing the scan for >12 s and tapping a row keeps unbonded devices and selects the row', async () => {
  const h = harness();
  await h.model.start();
  h.advertise(makeArm('left', 'S211GBBC180304', 'E0:12:14:AC:D4:58', h.now));
  h.advertise(makeArm('right', 'S211GBBC180304', 'E0:12:14:8D:6E:3C', h.now));
  h.tick();
  assert.equal(h.model.glassesRows.length, 1);

  // Pause scan, then wait longer than DEFAULT_STALE_AFTER_MS (12 s).
  h.model.onScanToggleTap();
  assert.equal(h.model.scanning, false);
  h.advance(pairingCandidates.DEFAULT_STALE_AFTER_MS + 5_000);

  // Tapping the row must neither prune unbonded devices nor drop the selection.
  h.tapRow(h.model.glassesRows[0]);
  assert.equal(h.model.glassesRows.length, 1);
  assert.equal(h.model.primaryEnabled, true);
  assert.equal(h.model.glassesRows[0].chevron, '✓');
});

test('stale unbonded devices are still pruned while actively scanning', async () => {
  const h = harness();
  await h.model.start();
  h.advertise(makeArm('left', 'S211GBBC180304', 'E0:12:14:AC:D4:58', h.now));
  h.advertise(makeArm('right', 'S211GBBC180304', 'E0:12:14:8D:6E:3C', h.now));
  h.tick();
  assert.equal(h.model.glassesRows.length, 1);

  h.advance(pairingCandidates.DEFAULT_STALE_AFTER_MS + 1_000);
  h.tick();
  assert.equal(h.model.glassesRows.length, 0);
});

test('a row warning set as status on tap survives the periodic refresh until resolved or replaced', async () => {
  const h = harness();
  await h.model.start();
  // Only the left arm is heard -> row is incomplete and not selectable.
  h.advertise(makeArm('left', 'S211GBBC180304', 'E0:12:14:AC:D4:58', h.now));
  h.tick();
  assert.equal(h.model.glassesRows.length, 1);
  assert.equal(h.model.glassesRows[0].canSelect, false);

  h.tapRow(h.model.glassesRows[0]);
  const warning = h.model.status;
  assert.match(warning, /Both arms must be heard|arm/i);
  assert.notEqual(warning, 'Scanning…');

  // The periodic 500 ms refresh must not overwrite the warning.
  h.advance(500);
  h.tick();
  assert.equal(h.model.status, warning);

  // Once the other arm arrives and the row becomes selectable, normal status returns.
  h.advertise(makeArm('right', 'S211GBBC180304', 'E0:12:14:8D:6E:3C', h.now));
  h.tick();
  assert.equal(h.model.glassesRows[0].canSelect, true);
  assert.equal(h.model.status, 'Scanning…');
});
