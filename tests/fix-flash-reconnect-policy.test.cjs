const test = require('node:test');
const assert = require('node:assert/strict');
const { loader } = require('./helpers/load-typescript.cjs');

const settle = async () => { for (let i = 0; i < 6; i++) await new Promise((resolve) => setImmediate(resolve)); };

function bridge(created) {
  return class {
    constructor(options) {
      this.options = options;
      this.fire = {};
      created.push(this);
      return new Proxy(this, {
        get: (target, name) => (name in target
          ? target[name]
          : String(name).startsWith('on')
            ? (listener) => { target.fire[name] = listener; return () => {}; }
            : () => {}),
      });
    }
  };
}

function harness({
  glassesType = 'g2',
  g1WaitForPairResult = null,
  g1FlashImpl = null,
  rayneoBuildImpl = null,
  rayneoFlashImpl = null,
  g2BuildImpl = null,
} = {}) {
  const prompts = [];
  const g2Flashers = [];
  const g1Flashers = [];
  const rayneoFlashers = [];
  let navigations = 0;

  class Observable {
    notifyPropertyChange() {}
    set(name, value) { this[name] = value; }
  }

  const reconnectPolicy = loader({}, {})('app/g2/reconnect-policy.ts');

  class FakeG1Flasher {
    constructor(options) {
      this.options = options;
      g1Flashers.push(this);
    }
    onLog() {}
    onState() {}
    onProgress() {}
    close() {}
    async run() {
      if (g1FlashImpl) return await g1FlashImpl(this.options);
      throw new Error('flash aborted');
    }
  }

  class FakeRayNeoFlasher {
    constructor(options) {
      this.options = options;
      rayneoFlashers.push(this);
    }
    onLog() {}
    onState() {}
    onProgress() {}
    close() {}
    async run() {
      if (rayneoFlashImpl) return await rayneoFlashImpl(this.options);
      throw new Error('rayneo flash failed');
    }
  }

  const baseModules = {
    '@nativescript/core': {
      Observable,
      Frame: { topmost: () => ({ canGoBack: () => true, goBack: () => { navigations++; }, navigate: () => { navigations++; } }) },
      Utils: { android: { getCurrentActivity: () => null } },
    },
    './onboarding-navigation': { finishOnboardingNavigation: () => { navigations++; } },
    './onboarding-state': { setOnboardingCompleted() {}, setPreviewOnlyMode() {} },
    '../native/ble-permissions': { ensureBlePermissions: async () => {} },
    '../g2/device-addresses': {
      isValidMacAddress: () => true,
      loadDeviceAddresses: () => ({ right: 'AA:BB:CC:DD:EE:01', left: 'AA:BB:CC:DD:EE:02', ring: '' }),
      loadPairedGlassesIdentity: () => null,
      saveDeviceAddresses() {},
    },
    '../g2/firmware-builder': {
      buildCustomFirmware: async () => (g2BuildImpl ? await g2BuildImpl() : { path: 'cfw.bin', bytes: 4096 }),
      buildStockFirmware: async () => (g2BuildImpl ? await g2BuildImpl() : { path: 'stock.bin', bytes: 4096 }),
      FirmwareBuildError: class extends Error {},
      hasExtractedEvenHubFonts: () => true,
      downloadAndExtractEvenHubFonts: async () => {},
    },
    '../g2/firmware-compat': { REQUIRED_FACECLAW_FIRMWARE_VERSION: 2 },
    '../native/device-discovery': { buildAddressSet: () => ({}), DeviceDiscoveryBridge: class { stopScan() {} } },
    '../native/firmware-flasher': { FirmwareFlasher: bridge(g2Flashers) },
    '../native/flash-prompt-communicator': { FlashPromptCommunicator: bridge(prompts) },
    '../g2/reconnect-policy': reconnectPolicy,
    '../util/format-error': { formatErrorMessage: (err) => String(err?.message ?? err) },
    '../ui/dashboard-settings': { glassesTypeSetting: { get: () => glassesType } },
    '../g1/arm-scanner': {
      G1ArmScanner: class {
        stop() {}
        async waitForPair() { return g1WaitForPairResult; }
        async waitForG1v0Arm() { return null; }
        async waitForArm() { return null; }
      },
    },
    '../g1/even-firmware': { EVEN_G1_RESTORE: { version: '1.6.6' } },
    '../g1/firmware/g1v0-image': { G1V0_IMAGE: { version: '0.5.66' } },
    '../g1/firmware-builder': {
      buildG1Firmware: async () => ({ path: 'g1.bin', bytes: 2048, version: '0.5.66' }),
      buildEvenG1Firmware: async () => ({ appPath: 'even.bin', netCorePath: 'net.bin', bytes: 2048, version: '1.6.6' }),
    },
    '../g1/addresses': { saveG1Arm() {}, saveG1Pair() {} },
    '../native/g1-flasher': { forgetG1Pairing: () => true, G1Flasher: FakeG1Flasher },
    '../native/rayneo-flasher': { RayNeoFlasher: FakeRayNeoFlasher },
    '../rayneo/firmware-builder': {
      buildRayNeoFirmware: async () => (rayneoBuildImpl
        ? await rayneoBuildImpl()
        : { directory: '/tmp/pkg', otaVersion: '1.0', otaSize: 100, bytes: 100 }),
      removeRayNeoPackage() {},
    },
    '../rayneo/firmware/cfw-patches': {
      RAYNEO_FIRMWARE: { stockVersion: '1.0.0', cfwRevision: 3, stockArchive: { size: 100 } },
    },
    '../rayneo/flash-plan': {
      RAYNEO_FLASH_INSTRUCTIONS: 'instructions',
      rayneoFirmwareState: () => 'current',
      rayneoStockVersion: (v) => v,
    },
  };

  const load = loader({ global: { isAndroid: true, isIOS: false } }, baseModules);
  const g2Module = load('app/phone-ui/onboarding-flash-view-model.ts');
  const g1Module = load('app/phone-ui/g1-flash-view-model.ts');
  const rayneoModule = load('app/phone-ui/rayneo-flash-view-model.ts');
  const pageModule = loader({ global: { isAndroid: true, isIOS: false } }, {
    ...baseModules,
    './onboarding-flash-view-model': g2Module,
    './g1-flash-view-model': g1Module,
    './rayneo-flash-view-model': rayneoModule,
  })('app/phone-ui/onboarding-flash-page.ts');

  return {
    reconnectPolicy,
    OnboardingFlashViewModel: g2Module.OnboardingFlashViewModel,
    G1FlashViewModel: g1Module.G1FlashViewModel,
    RayNeoFlashViewModel: rayneoModule.RayNeoFlashViewModel,
    page: pageModule,
    prompts,
    g2Flashers,
    g1Flashers,
    rayneoFlashers,
    get navigations() { return navigations; },
  };
}

for (const glassesType of ['g2', 'g1', 'rayneo-io']) {
  test(`${glassesType}: backing out before flashing restores auto-reconnect (soft Back and hardware Back)`, () => {
    for (const mode of ['install', 'uninstall']) {
      // Soft Back button via page lifecycle
      {
        const h = harness({ glassesType });
        assert.equal(h.reconnectPolicy.isAutoReconnectSuppressed(), false);
        const page = { bindingContext: null };
        h.page.navigatingTo({ object: page, context: { mode, fromOnboarding: false } });
        assert.equal(h.reconnectPolicy.isAutoReconnectSuppressed(), true, 'suppressed while on flash page');
        page.bindingContext.onSecondaryTap();
        h.page.navigatingFrom({ object: page, isBackNavigation: true });
        assert.equal(h.reconnectPolicy.isAutoReconnectSuppressed(), false, 'restored after soft Back');
      }
      // Hardware Back button (only navigatingFrom -> dispose runs, no onSecondaryTap)
      {
        const h = harness({ glassesType });
        const page = { bindingContext: null };
        h.page.navigatingTo({ object: page, context: { mode, fromOnboarding: false } });
        assert.equal(h.reconnectPolicy.isAutoReconnectSuppressed(), true);
        h.page.navigatingFrom({ object: page, isBackNavigation: true });
        assert.equal(h.reconnectPolicy.isAutoReconnectSuppressed(), false, 'restored after hardware Back');
      }
      // Pre-navigation disconnect passed autoReconnectWasSuppressed=false while policy is currently suppressed
      {
        const h = harness({ glassesType });
        h.reconnectPolicy.suppressAutoReconnect();
        const page = { bindingContext: null };
        h.page.navigatingTo({ object: page, context: { mode, fromOnboarding: false, autoReconnectWasSuppressed: false } });
        assert.equal(h.reconnectPolicy.isAutoReconnectSuppressed(), true);
        h.page.navigatingFrom({ object: page, isBackNavigation: true });
        assert.equal(h.reconnectPolicy.isAutoReconnectSuppressed(), false, 'restored when pre-page state was not suppressed');
      }
    }
  });

  test(`${glassesType}: a manual Disconnect before opening the flash page stays in force on Back`, () => {
    const h = harness({ glassesType });
    h.reconnectPolicy.suppressAutoReconnect();
    const page = { bindingContext: null };
    h.page.navigatingTo({ object: page, context: { mode: 'install', fromOnboarding: false } });
    assert.equal(h.reconnectPolicy.isAutoReconnectSuppressed(), true);
    h.page.navigatingFrom({ object: page, isBackNavigation: true });
    assert.equal(h.reconnectPolicy.isAutoReconnectSuppressed(), true, 'prior manual Disconnect stays suppressed');
  });
}

test('G2: backing out after a pre-flash error restores auto-reconnect, but after a partial flash stays suppressed', async () => {
  // Error before flashing (user declined on glasses)
  {
    const h = harness({ glassesType: 'g2' });
    const model = new h.OnboardingFlashViewModel({ mode: 'install', fromOnboarding: false, autoStart: true });
    await settle();
    assert.equal(h.reconnectPolicy.isAutoReconnectSuppressed(), true);
    h.prompts[0].fire.onResult(false);
    await settle();
    model.dispose();
    assert.equal(h.reconnectPolicy.isAutoReconnectSuppressed(), false, 'declining before flash restores reconnect');
  }
  // Error after flashing started (partial flash)
  {
    const h = harness({ glassesType: 'g2' });
    const model = new h.OnboardingFlashViewModel({ mode: 'install', fromOnboarding: false, autoStart: true });
    await settle();
    h.prompts[0].fire.onResult(true);
    await settle();
    assert.equal(h.g2Flashers.length, 1);
    h.g2Flashers[0].fire.onComplete(false, 'Left lens disconnected mid-flash.');
    model.onSecondaryTap();
    model.dispose();
    assert.equal(h.reconnectPolicy.isAutoReconnectSuppressed(), true, 'partial flash must keep reconnect suppressed');
  }
  // Uninstall completed stays suppressed
  {
    const h = harness({ glassesType: 'g2' });
    const model = new h.OnboardingFlashViewModel({ mode: 'uninstall', fromOnboarding: false, autoStart: true });
    await settle();
    h.prompts[0].fire.onResult(true);
    await settle();
    h.g2Flashers[0].fire.onComplete(true, '');
    model.onPrimaryTap();
    model.dispose();
    assert.equal(h.reconnectPolicy.isAutoReconnectSuppressed(), true, 'uninstall must keep reconnect suppressed');
  }
  // Install completed resumes even if manually disconnected beforehand
  {
    const h = harness({ glassesType: 'g2' });
    h.reconnectPolicy.suppressAutoReconnect();
    const model = new h.OnboardingFlashViewModel({ mode: 'install', fromOnboarding: false, autoStart: true });
    await settle();
    h.prompts[0].fire.onResult(true);
    await settle();
    h.g2Flashers[0].fire.onComplete(true, '');
    assert.equal(h.reconnectPolicy.isAutoReconnectSuppressed(), false);
    model.onPrimaryTap();
    model.dispose();
    assert.equal(h.reconnectPolicy.isAutoReconnectSuppressed(), false, 'install success keeps reconnect resumed');
  }
});

test('G1: backing out when pair is not heard restores auto-reconnect, partial flash and uninstall stay suppressed', async () => {
  // Pair not heard -> nothing flashed -> restore
  {
    const h = harness({ glassesType: 'g1', g1WaitForPairResult: null });
    const model = new h.G1FlashViewModel({ mode: 'install', fromOnboarding: false, autoStart: true });
    await settle();
    model.onSecondaryTap();
    model.dispose();
    assert.equal(h.reconnectPolicy.isAutoReconnectSuppressed(), false);
  }
  // Flasher started and threw -> partial flash -> stays suppressed
  {
    const pair = {
      serial: 'S1',
      left: { address: 'AA:BB:CC:DD:EE:02', g1Firmware: 'stock' },
      right: { address: 'AA:BB:CC:DD:EE:01', g1Firmware: 'stock' },
    };
    const h = harness({ glassesType: 'g1', g1WaitForPairResult: pair });
    const model = new h.G1FlashViewModel({ mode: 'install', fromOnboarding: false, autoStart: true });
    await settle();
    assert.equal(h.g1Flashers.length, 1);
    model.onSecondaryTap();
    model.dispose();
    assert.equal(h.reconnectPolicy.isAutoReconnectSuppressed(), true);
  }
  // Uninstall when both arms already run stock -> restored() completes -> stays suppressed
  {
    const pair = {
      serial: 'S1',
      left: { address: 'AA:BB:CC:DD:EE:02', g1Firmware: 'stock' },
      right: { address: 'AA:BB:CC:DD:EE:01', g1Firmware: 'stock' },
    };
    const h = harness({ glassesType: 'g1', g1WaitForPairResult: pair });
    const model = new h.G1FlashViewModel({ mode: 'uninstall', fromOnboarding: false, autoStart: true });
    await settle();
    model.onPrimaryTap();
    model.dispose();
    assert.equal(h.reconnectPolicy.isAutoReconnectSuppressed(), true);
  }
});

test('RayNeo iO: build failure restores auto-reconnect; partial flash and uninstall stay suppressed; install resumes', async () => {
  // Build error before flasher runs -> restore
  {
    const h = harness({
      glassesType: 'rayneo-io',
      rayneoBuildImpl: async () => { throw new Error('download failed'); },
    });
    const model = new h.RayNeoFlashViewModel({ mode: 'install', fromOnboarding: false, autoStart: true });
    await settle();
    model.onSecondaryTap();
    model.dispose();
    assert.equal(h.reconnectPolicy.isAutoReconnectSuppressed(), false);
  }
  // Flasher started and failed -> stays suppressed
  {
    const h = harness({ glassesType: 'rayneo-io' });
    const model = new h.RayNeoFlashViewModel({ mode: 'install', fromOnboarding: false, autoStart: true });
    await settle();
    assert.equal(h.rayneoFlashers.length, 1);
    model.onSecondaryTap();
    model.dispose();
    assert.equal(h.reconnectPolicy.isAutoReconnectSuppressed(), true);
  }
  // Uninstall completed -> MUST stay suppressed
  {
    const h = harness({
      glassesType: 'rayneo-io',
      rayneoFlashImpl: async () => ({ osVersion: '1.0.0', ident: null }),
    });
    const model = new h.RayNeoFlashViewModel({ mode: 'uninstall', fromOnboarding: false, autoStart: true });
    await settle();
    assert.equal(h.reconnectPolicy.isAutoReconnectSuppressed(), true, 'RayNeo uninstall must not resume auto-reconnect');
    model.onPrimaryTap();
    model.dispose();
    assert.equal(h.reconnectPolicy.isAutoReconnectSuppressed(), true);
  }
  // Install completed -> resumes auto-reconnect even if suppressed before
  {
    const h = harness({
      glassesType: 'rayneo-io',
      rayneoFlashImpl: async () => ({ osVersion: '1.0.0', ident: { name: 'Faceclaw', faceclawRevision: 3 } }),
    });
    h.reconnectPolicy.suppressAutoReconnect();
    const model = new h.RayNeoFlashViewModel({ mode: 'install', fromOnboarding: false, autoStart: true });
    await settle();
    assert.equal(h.reconnectPolicy.isAutoReconnectSuppressed(), false);
    model.onPrimaryTap();
    model.dispose();
    assert.equal(h.reconnectPolicy.isAutoReconnectSuppressed(), false);
  }
});
