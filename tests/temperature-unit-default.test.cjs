const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs'), vm = require('node:vm'), ts = require('typescript');
const { isStereoModule, classic } = require('./helpers/interface-style.cjs');

/** dashboard-settings.ts on a phone in `region`, over an in-memory settings store. */
function temperatureUnit(region, stored) {
  const store = new Map(stored ? [['display.temperatureUnit', stored]] : []);
  const context = { exports: {}, global: { isIOS: false }, require: (id) => {
    if (isStereoModule(id)) return classic;
    if (id.includes('settings-store')) return {
      onSettingsStoreChanged() {}, getStringSetting: (k, d) => store.get(k) ?? d, setStringSetting: (k, v) => store.set(k, v),
      getBooleanSetting: (k, d) => store.get(k) ?? d, setBooleanSetting: (k, v) => store.set(k, v),
    };
    if (id.includes('device-region')) return { deviceRegion: () => region };
    if (id.includes('screen-size')) return { screenHeight: () => 480 };
    if (id.includes('brightness-curve')) return require('../.test-build/app/g2/brightness-curve.js');
    if (id.includes('animation-speed')) return require('../.test-build/app/ui/animation-speed.js');
    return { Layer: class {}, ASSISTANT_MODEL_CHOICES: [] };
  } };
  vm.runInNewContext(ts.transpileModule(fs.readFileSync('app/ui/dashboard-settings.ts', 'utf8'), {
    compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2020 },
  }).outputText, context);
  return context.exports.temperatureUnitSetting.get();
}

test('the temperature unit starts as the one used where the phone is, and a choice overrides it', () => {
  assert.equal(temperatureUnit('GB'), 'celsius');
  assert.equal(temperatureUnit('IN'), 'celsius');
  assert.equal(temperatureUnit('US'), 'fahrenheit');
  assert.equal(temperatureUnit(''), 'fahrenheit');
  assert.equal(temperatureUnit('IN', 'fahrenheit'), 'fahrenheit');
  assert.equal(temperatureUnit('US', 'celsius'), 'celsius');
});
