const test = require('node:test');
const assert = require('node:assert/strict');
const { loader } = require('./helpers/load-typescript.cjs');
const { Menu } = require('../.test-build/app/ui/menu-core.js');

function createAssistantLayer() {
  const painted = [];
  const { AssistantLayer } = loader({ setInterval: () => 0, clearInterval: () => {}, setTimeout: () => 0, clearTimeout: () => {} }, {
    '../gestures': {
      GESTURE_CLICK: '●',
      GESTURE_DOUBLE_CLICK: '●●',
      gestureHints: pairs => pairs.map(([g, a]) => `${g} ${a}`).join('   '),
    },
    '../interface-style': { stereoInterface: () => false },
    '../layers': {},
    './notice-view': {
      LISTENING_STATUS: 'Listening',
      paintListening: (_image, options) => painted.push({ kind: 'listening', options }),
      listeningViewParts: () => [],
    },
    './input-dialog': {
      createInputDialogMenu: (items = []) => new Menu({ items, selectedIndex: 0, wrap: true, getHeight: () => 1, draw() {} }),
      paintInputDialog: (_image, options) => painted.push({ kind: 'dialog', options }),
      inputDialogParts: () => null,
    },
  })('app/ui/shell/assistant.ts');

  const events = [];
  const layer = new AssistantLayer({ requestRender() {} }, {
    onFollowUp: () => events.push('follow-up'),
    onCancel: () => events.push('cancel'),
    onClose: () => events.push('close'),
  });
  return { layer, painted, events };
}

test('Issue 32: assistant errors put the full message in the body with a short Error status and support pagination', () => {
  const { layer, painted } = createAssistantLayer();
  const longError =
    'Anthropic API error 429: Your organization has exceeded its rate limit for claude-sonnet. ' +
    'Please wait a minute before trying again, or switch models in Settings > Assistant.';

  layer.startTurn('Summarize my calendar');
  layer.onError(longError);
  layer.paint({}, () => ({}));

  const frame = painted.at(-1);
  assert.equal(frame.kind, 'dialog');
  assert.equal(frame.options.status, 'Error');
  assert.equal(frame.options.statusValue, 200);
  assert.equal(frame.options.text, longError);
  assert.equal(frame.options.pageIndex, 0, 'error dialog starts on page 0 for pagination');
  assert.equal(frame.options.baseMenuRows, 2);

  // Simulate multi-page overflow callback from input-dialog / reading-view.
  frame.options.onPageInfo({ page: 0, pages: 3 });
  assert.equal(layer.acceptsDirectional, true, 'multi-page error allows directional paging');
  assert.ok(frame.options.menu.items.some(row => row.label === 'Next page (1/3)'));
  assert.equal(frame.options.headerRight, '1/3');

  // Swipe left advances to page 2.
  layer.handleInput({ type: 'swipe-left' }, {});
  layer.paint({}, () => ({}));
  assert.equal(painted.at(-1).options.pageIndex, 1);
  assert.equal(painted.at(-1).options.headerRight, '2/3');
});

test('Issue 32: mid-stream error preserves partial reply text already shown alongside the error', () => {
  const { layer, painted } = createAssistantLayer();

  layer.startTurn('Explain quantum tunnelling');
  layer.onTextDelta('Particles can pass through ', 'Particles can pass through a barrier even when');
  layer.onError('Connection reset by peer while streaming response.');
  layer.paint({}, () => ({}));

  const frame = painted.at(-1);
  assert.equal(frame.kind, 'dialog');
  assert.equal(frame.options.status, 'Error');
  assert.ok(frame.options.text.includes('Particles can pass through a barrier even when'), 'partial reply must not be lost');
  assert.ok(frame.options.text.includes('Connection reset by peer while streaming response.'), 'full error must be readable');

  // A new turn clears the previous error.
  layer.startTurn('Try again');
  layer.onTextDelta('All good.', 'All good.');
  layer.onTurnDone();
  layer.paint({}, () => ({}));
  assert.equal(painted.at(-1).options.text, 'All good.');
  assert.equal(painted.at(-1).options.status, '');
});
