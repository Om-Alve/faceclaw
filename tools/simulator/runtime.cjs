const path = require("node:path");
const fs = require("node:fs");
const { build } = require("esbuild");
const { install } = require("@sinonjs/fake-timers");
const raster = require("./raster.cjs");
const noop = () => undefined;
const unsubscribe = () => noop;
const bridge = (values) => new Proxy(values, { get: (o, k) => (k in o ? o[k] : noop) });
const values = new Map([
  ["onboarding.previewOnly", true],
  ["glanceboard.enabled", true],
]);
const listeners = new Set();
const get = (key, fallback) => values.get(key) ?? fallback;
function set(key, value) {
  if (values.get(key) === value) return;
  values.set(key, value);
  for (const fn of listeners) fn(key);
}
const store = {
  getString: get,
  getBoolean: get,
  getNumber: get,
  setString: set,
  setBoolean: set,
  setNumber: set,
  hasKey: (k) => values.has(k),
  remove: (k) => values.delete(k),
};
// Only expose bundled app assets, even for an absolute NativeScript path.
function asset(file) {
  const root = path.resolve("app") + path.sep;
  const resolved = path.resolve(file);
  if (!resolved.startsWith(root)) throw Error("Outside simulated app directory");
  return resolved;
}
const folder = {
  getFile: (p) => core.File.fromPath(path.join("app", p)),
  path: "app",
  getFolder: () => ({ path: "app/fonts/ttf", getEntitiesSync: () => [] }),
};
const core = {
  ApplicationSettings: store,
  Application: bridge({ android: bridge({}) }),
  Utils: { android: bridge({ getApplicationContext: () => ({ getExternalFilesDir: () => null }) }) },
  knownFolders: { currentApp: () => folder, documents: () => folder },
  path,
  File: {
    exists: (p) => fs.existsSync(asset(p)),
    fromPath: (p) => ({
      readSync: () => fs.readFileSync(asset(p)),
      readTextSync: () => fs.readFileSync(asset(p), "utf8"),
    }),
  },
  Folder: { exists: () => false },
};
// Native timing spans execute their callbacks synchronously, including
// callbacks that return promises. No transport metrics are collected.
const span = (...args) => args.at(-1)();
const native = {
  ASR_MODELS: {
    moonshine: { label: "Moonshine", totalBytes: 141300566 },
    "whisper-base-en": { label: "Whisper", totalBytes: 160626066 },
  },
  asrModelState: () => ({}),
  localModelState: () => ({}),

  annotateFrame: noop,
  finishFrame: noop,
  logFrame: noop,
  spanStart: noop,
  spanEnd: noop,

  remoteNative: () => bridge({}),

  checkPhoneAlarmReliability: () => [],

  drainPhoneAlarmJournal: () => [],

  SPOTIFY_DASHBOARD_URL: "",
  notificationIconSize: () => 25,
  ...require("./atlas.cjs").native,
  getStringSetting: get,
  getBooleanSetting: get,
  setStringSetting: set,
  setBooleanSetting: set,
  onSettingsStoreChanged: (fn) => {
    listeners.add(fn);
    return () => listeners.delete(fn);
  },
  fontRenderer: raster.fontRenderer,
  spanCurrent: span,
  span,
  spanAsync: span,
  runWithFrame: span,
  startFrame: () => 1,
  hasCalendarPermission: () => true,
  PreviewDisplayTarget: require("./display.cjs"),
};
async function boot(settings = {}) {
  for (const [key, value] of Object.entries(settings)) values.set(key, value);
  process.env.TZ = "UTC";
  const clock = install({
    now: Date.parse("2026-06-12T09:41Z"),
    toFake: ["Date", "setTimeout", "clearTimeout", "setInterval", "clearInterval", "performance"],
  });
  // Fixed xorshift32 stream for worker games and app-generated identifiers.
  let seed = 0xface;
  Math.random = () => {
    seed ^= seed << 13;
    seed ^= seed >>> 17;
    seed ^= seed << 5;
    return (seed >>> 0) / 2 ** 32;
  };
  global.isAndroid = true;
  global.androidx = { core: { content: { ContextCompat: { checkSelfPermission: () => 0 } } } };
  global.android = { content: { pm: { PackageManager: { PERMISSION_GRANTED: 0 } } } };
  global.com = {
    faceclaw: {
      app: {
        FaceclawConversationStore: {
          getInstance: () => ({
            applyRetention: () => "{}",
            closeInterruptedSessions: () => "[]",
            listUntranscodedSessions: () => "[]",
          }),
        },
      },
    },
  };
  global.fetch = async () => {
    throw Error("Offline");
  };
  const entry = {
    stdin: {
      contents: `
 export {dashboardController as controller} from './app/g2/dashboard-controller'
 export {shell} from './app/ui/shell/shell'
 export * from "./app/graphics/draw-expression"
 export {DrawOp} from "./app/graphics/display-list"
 export {IconGrid} from "./app/ui/icon-grid"
 export {Menu} from "./app/ui/menu-core"
 export {OsEventTypeList} from "./app/g2/events"
 export {getDefaultSmallFont} from "./app/graphics/ui-fonts"
 export {renderIcon} from "./app/graphics/icons"
 export {GrayImage} from './app/graphics/image'
 export * from './app/graphics/presentation-wire'

 `,
      resolveDir: process.cwd(),
    },
  };
  const bundle = (opts) =>
    build({
      ...opts,
      platform: "node",
      bundle: true,
      write: false,
      plugins: [
        {
          name: "native",
          setup(b) {
            b.onResolve({ filter: /\/native\/|^@nativescript/ }, ({ path: p }) => ({
              path: p.startsWith("@") ? "core" : "native:" + path.basename(p),
              external: true,
            }));
          },
        },
      ],
    });
  const result = await bundle(entry);
  const mod = { exports: {} };
  const fixtures = require("./fixtures.cjs")(() => mod.exports, bridge);
  Object.assign(native, fixtures.native);
  const hermes = await require("./hermes.cjs")(bundle);
  Object.assign(native, hermes.native);
  native.rasterizeSvg = (...args) => raster.rasterizeSvg(mod.exports.GrayImage, ...args);

  const boundary = new Proxy(native, {
    get(o, k) {
      if (k in native) return native[k];
      if (k === "__esModule") return true;
      if (/Bridge$/.test(k)) return (native[k] = bridge({}));
      if (/^on[A-Z]/.test(k)) return unsubscribe;
      return noop;
    },
  });
  const load = (id) => (id === "core" ? bridge(core) : id.startsWith("native:") ? boundary : require(id));
  new Function("module", "require", result.outputFiles[0].text)(mod, load);
  const app = mod.exports;
  const { controller, shell } = app;
  native.PreviewDisplayTarget.prototype.app = app;
  app.work = [];
  global.Worker = require("./workers.cjs")(app, bundle, load);
  native.getActiveDisplay = () => ({
    submitSurfaceFrame: (buf, id, x, y, width, height, ...rest) =>
      controller.previewTarget.submitSurfaceFrame(id, new Uint8Array(buf), { x, y, width, height }, ...rest),
  });
  // Observe focused production controls without assuming a grid size or item order.
  const cursors = new WeakMap();
  const owner = () => (shell.hasOverlay() ? shell.stack.layers.at(-1) : shell.foregroundWindow());
  for (const type of [app.IconGrid, app.Menu]) {
    const paint = type.prototype.paint;
    type.prototype.paint = function (...args) {
      const result = paint.apply(this, args);
      if (args[2] && owner()) cursors.set(owner(), this);
      return result;
    };
  }
  controller.appendLog = (line) => {
    if (/failed|error/i.test(line)) console.error(line);
  };
  controller.formatError = (e) => e.stack ?? String(e);
  await controller.ensurePreviewDisplay();
  shell.setBatteryLevels({ headset: 76, watch: 52, ring: 94 });
  for (const id of ["calendar", "timer", "launcher"]) await controller.launchApp(id);
  shell.yieldFocusToSidebar();
  await clock.tickAsync(300);
  return { clock, controller, shell, app, fixtures, hermes: hermes.requests, set, cursor: () => cursors.get(owner()) };
}
module.exports = { boot };
