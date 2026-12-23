// What nobody can see costs nothing: hidden windows don't paint, and widgets that did not change are not sent.
const test = require('node:test');
const assert = require('node:assert/strict');
const { loader } = require('./helpers/load-typescript.cjs');

const frameTimings = {
  startFrame: () => 1, finishFrame() {}, annotateFrame() {}, spanCurrent: (_name, run) => run(),
  span: (_id, _name, run) => run(), spanAsync: (_id, _name, run) => run(), runWithFrame: (_id, run) => run(),
};

test('an app\'s own repaints wait until its window is seen, and the shell\'s do not', async () => {
  let visible = false, frames = 0, appRender;
  const load = loader({ Map, Set, WeakMap, Math, DataView }, {
    '../../native/frame-timings': frameTimings,
    '../../util/render-freshness': { beginRenderPass() {}, endRenderPass: () => false },
    '../../graphics/image': {}, '../gestures': {}, '../menu': {}, '../../graphics/icons': {}, '../../graphics/plane': {},
    '../layers': { LayerStack: class {
      constructor(_base, actions) { appRender = actions.requestRender; }
      paint() { return []; }
      topMatches() { return false; }
    } },
    './shell': { shell: { isWindowVisible: (id) => id === 'music' && visible, isWindowFocused: () => true } },
    './geometry': { appViewport: () => ({ width: 1, height: 1 }), setAppImmersive: () => false },
    './chrome-layer': { windowIcon: () => () => {} },
    '../window-menu': { ContextMenuLayer: class {}, isWindowMenuLayer: () => false },
  });
  const { createInProcessWindow } = load('app/ui/shell/in-process-window.ts');
  const app = createInProcessWindow({ appId: 'music', windowId: 'music', title: 'Music', closeable: true, baseLayer: {}, actions: {},
    submitFrame: async () => { frames++; }, setSurfaceVisible() {} });
  app.requestRender(); appRender();
  assert.equal(frames, 0, 'a tick behind another app paints nothing');
  app.window.requestRender();
  await Promise.resolve();
  assert.equal(frames, 1, 'the shell repaints it as it comes into view');
  visible = true;
  app.requestRender(); appRender();
  assert.equal(frames, 3);
});
