const test = require('node:test');
const assert = require('node:assert/strict');
const { loader } = require('./helpers/load-typescript.cjs');
const { normalizeMacAddress } = require('../.test-build/app/g2/even-advertisement.js');

function harness({ glassesType = 'g2', stored = { right: '', left: '', ring: '' } } = {}) {
  const saved = [];
  const load = loader({
    global: { isAndroid: true, isIOS: false },
  }, {
    '@nativescript/core': {
      Frame: { topmost: () => null },
      Observable: class { notifyPropertyChange() {} },
    },
    './onboarding-navigation': { finishOnboardingNavigation() {} },
    '../native/ble-permissions': { ensureBlePermissions: async () => {} },
    '../g2/device-addresses': {
      isValidMacAddress: (value, allowEmpty = false) => {
        const trimmed = value.trim();
        if (!trimmed) return allowEmpty;
        return /^[0-9A-F]{2}(?::[0-9A-F]{2}){5}$/.test(normalizeMacAddress(trimmed));
      },
      loadDeviceAddresses: () => stored,
      loadPairedGlassesIdentityForAddresses: () => null,
      normalizeMacAddress,
      saveDeviceAddresses: (addresses) => saved.push(addresses),
    },
    '../g2/glasses-artwork': { glassesImagePath: () => '' },
    '../g2/glasses-hardware-identity': { GlassesHardwareIdentity: { decode: () => null } },
    '../native/device-discovery': {
      buildAddressSet: () => ({ right: '', left: '', ring: '', summary: '' }),
      DeviceDiscoveryBridge: class {},
    },
    '../ui/dashboard-settings': {
      glassesTypeSetting: { get: () => glassesType },
    },
    '../util/format-error': { formatErrorMessage: String },
  });

  const { ConfigViewModel } = load('app/phone-ui/config-view-model.ts');
  return { model: new ConfigViewModel({ onboarding: false }), saved };
}

test('rayneo-io allows saving equal left and right MAC addresses (e.g. when changing the ring)', () => {
  const ioMac = 'AA:BB:CC:DD:EE:01';
  const ringMac = '11:22:33:44:55:66';
  const h = harness({
    glassesType: 'rayneo-io',
    stored: { right: ioMac, left: ioMac, ring: '' },
  });
  h.model.onRingAddressTextChange({ value: ringMac });
  h.model.onSaveTap();
  assert.equal(h.saved.length, 1);
  assert.deepEqual({ ...h.saved[0] }, { right: ioMac, left: ioMac, ring: ringMac });
  assert.equal(h.model.status, 'Saved device addresses.');
});

test('rayneo-io still refuses a ring address equal to the glasses address', () => {
  const ioMac = 'AA:BB:CC:DD:EE:01';
  const h = harness({
    glassesType: 'rayneo-io',
    stored: { right: ioMac, left: ioMac, ring: '' },
  });
  h.model.onRingAddressTextChange({ value: ioMac });
  h.model.onSaveTap();
  assert.equal(h.saved.length, 0);
  assert.equal(h.model.status, 'Each device must have a different MAC address.');
});

test('g2 and g1 still refuse equal left and right MAC addresses', () => {
  const mac = 'AA:BB:CC:DD:EE:01';
  for (const glassesType of ['g2', 'g1']) {
    const h = harness({
      glassesType,
      stored: { right: mac, left: mac, ring: '' },
    });
    h.model.onSaveTap();
    assert.equal(h.saved.length, 0, `${glassesType} must refuse equal left/right`);
    assert.equal(h.model.status, 'Each device must have a different MAC address.');
  }
});
