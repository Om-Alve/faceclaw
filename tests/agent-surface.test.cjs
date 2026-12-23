// Agent surfaces: the fit-gate validator, the faceclaw-ui block parser, the
// HUD layer that draws and drives them, the ui.* tools, and the Hermes flows
// that carry them (inline, delegated, background, and the tap-back loop).
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { loader } = require('./helpers/load-typescript.cjs');

const json = value => JSON.parse(JSON.stringify(value));
const flush = () => new Promise(resolve => setImmediate(resolve));

const surfaces = loader({})('app/assistant/agent-surface.ts');
const { validateAgentSurface, extractAgentSurfaceFromText, summarizeAgentSurface, formatSurfaceInteraction } = surfaces;

const CARD = { kind: 'card', title: 'Flight UA 512', lines: ['Boards 7:15 PM', 'Gate B12'], actions: [{ id: 'checkin', label: 'Check in' }], sparkline: [3, 5, 2, 8, 6] };
const LIST = { kind: 'list', id: 'flights', title: 'Flight options', items: [
  { id: 'f1', label: '7:15 PM $84', detail: 'United, nonstop, 1h 20m. Seat 14C available.' },
  { id: 'f2', label: '8:30 PM $72', detail: 'Alaska, nonstop.' },
  { id: 'f3', label: '9:45 PM $65' },
] };
const CHECKLIST = { kind: 'checklist', id: 'pack', title: 'Packing', items: [
  { id: 'passport', label: 'Passport', checked: true }, { id: 'charger', label: 'Charger' }, { id: 'keys', label: 'Keys' },
], submitLabel: 'Packed' };
const BRIEFING = { kind: 'briefing', id: 'brief', title: 'Morning', pages: [
  { heading: 'Weather', lines: ['Sunny, 21C'] },
  { heading: 'Meetings', lines: ['10:00 Standup', '14:00 Review'], action: { id: 'join', label: 'Join' } },
  { lines: ['Nothing else today.'] },
] };
const METRICS = { kind: 'metrics', title: 'Health', tiles: [
  { label: 'Steps', value: '8,412', sub: '84% of goal', sparkline: [1, 3, 2, 5, 8] },
  { label: 'Heart', value: 62, sub: 'bpm' }, { label: 'Sleep', value: '7h 10m' },
], actions: [{ id: 'more', label: 'Details' }] };
const ALL = [CARD, LIST, CHECKLIST, BRIEFING, METRICS];

test('the validator accepts every kind, filling in the id and op', () => {
  for (const spec of ALL) {
    const result = validateAgentSurface(spec);
    assert.equal(result.ok, true, `${spec.kind}: ${result.error}`);
    assert.equal(result.surface.kind, spec.kind);
    assert.equal(result.surface.op, 'replace');
  }
  assert.equal(validateAgentSurface(CARD).surface.id, 'default');
  assert.equal(validateAgentSurface(LIST).surface.id, 'flights');
  assert.equal(validateAgentSurface(METRICS).surface.tiles[1].value, '62', 'a numeric value becomes text');
  assert.equal(validateAgentSurface(CHECKLIST).surface.items[1].checked, false);
  assert.equal(validateAgentSurface({ ...LIST, op: 'patch' }).surface.op, 'patch');
});

test('the fit gate rejects payloads too big for the display, saying what to change', () => {
  const many = (count, make) => Array.from({ length: count }, (_, index) => make(index));
  const cases = [
    [{ ...CARD, lines: many(9, i => `line ${i}`) }, /lines has 9 entries; the glasses fit at most 8/],
    [{ ...CARD, actions: many(5, i => ({ id: `a${i}`, label: `A${i}` })) }, /actions has 5 entries; the glasses fit at most 4/],
    [{ ...CARD, sparkline: many(49, i => i) }, /sparkline has 49 entries; the glasses fit at most 48/],
    [{ ...LIST, items: many(21, i => ({ id: `i${i}`, label: `Item ${i}` })) }, /items has 21 entries; the glasses fit at most 20/],
    [{ ...CHECKLIST, items: many(21, i => ({ id: `i${i}`, label: `Item ${i}` })) }, /items has 21 entries/],
    [{ ...BRIEFING, pages: many(11, i => ({ lines: [`p${i}`] })) }, /pages has 11 entries; the glasses fit at most 10/],
    [{ ...BRIEFING, pages: [{ lines: many(9, i => `l${i}`) }] }, /pages\[0\]\.lines has 9 entries/],
    [{ ...METRICS, tiles: many(7, i => ({ label: `m${i}`, value: '1' })) }, /tiles has 7 entries; the glasses fit at most 6/],
    [{ ...CARD, title: 'x'.repeat(81) }, /title is 81 characters; at most 80 fit/],
  ];
  for (const [spec, error] of cases) {
    const result = validateAgentSurface(spec);
    assert.equal(result.ok, false);
    assert.match(result.error, error);
  }
});

test('the validator rejects invalid shapes with the path at fault', () => {
  const cases = [
    [null, /must be a JSON object/],
    [{ kind: 'table', title: 'x' }, /kind must be one of answer, card, list, checklist, briefing, metrics/],
    [{ ...CARD, title: '  ' }, /title must be a non-empty string/],
    [{ ...CARD, op: 'merge' }, /op must be one of replace, patch, push/],
    [{ ...CARD, lines: 'one line' }, /lines must be an array/],
    [{ ...CARD, lines: [1] }, /lines\[0\] must be a string/],
    [{ ...CARD, sparkline: [1, 'two'] }, /sparkline\[1\] must be a finite number/],
    [{ ...CARD, sparkline: [1] }, /sparkline needs at least 2 entries/],
    [{ ...LIST, items: [] }, /items needs at least 1 entry/],
    [{ ...LIST, items: [{ id: 'a', label: 'A' }, { id: 'a', label: 'B' }] }, /duplicate id "a"/],
    [{ ...LIST, items: [{ label: 'A' }] }, /items\[0\]\.id must be a non-empty string/],
    [{ ...CHECKLIST, items: [{ id: 'a', label: 'A', checked: 'yes' }] }, /items\[0\]\.checked must be a boolean/],
    [{ ...BRIEFING, pages: [{}] }, /pages\[0\] needs a heading or lines/],
    [{ ...METRICS, tiles: [{ label: 'Steps' }] }, /tiles\[0\]\.value must be a non-empty string/],
  ];
  for (const [spec, error] of cases) {
    const result = validateAgentSurface(spec);
    assert.equal(result.ok, false, JSON.stringify(spec));
    assert.match(result.error, error);
  }
});

const fence = spec => '```faceclaw-ui\n' + JSON.stringify(spec) + '\n```';

test('plain text passes through extraction untouched', () => {
  const text = '  Twelve Main Street.\n';
  assert.deepEqual(json(extractAgentSurfaceFromText(text)), { displayText: text, surface: null, pendingFence: false });
});

test('a streaming reply never shows the block, from the first backticks to the last brace', () => {
  const full = `Here are your options:\n\n${fence(LIST)}\nPick one.`;
  for (let end = 0; end <= full.length; end++) {
    const { displayText } = extractAgentSurfaceFromText(full.slice(0, end));
    assert.ok(!displayText.includes('`') && !displayText.includes('{'), `${end}: ${displayText}`);
  }
  const partial = extractAgentSurfaceFromText(`Here are your options:\n\n${fence(LIST).slice(0, 40)}`);
  assert.equal(partial.pendingFence, true);
  assert.equal(partial.displayText, 'Here are your options:');
  assert.equal(partial.surface, null);
  assert.equal(extractAgentSurfaceFromText('Use `ls`').displayText, 'Use `ls', 'a closing backtick may yet open a block');
  assert.equal(extractAgentSurfaceFromText('Use `ls`', { final: true }).displayText, 'Use `ls`', 'a finished reply keeps it');
  assert.equal(extractAgentSurfaceFromText('Options:\n```face').pendingFence, true);
});

test('a complete block becomes the surface, with the caption around it kept', () => {
  const extracted = extractAgentSurfaceFromText(`Here are your options:\n\n${fence(LIST)}\n\nPick one.`);
  assert.equal(extracted.pendingFence, false);
  assert.equal(extracted.displayText, 'Here are your options:\n\nPick one.');
  assert.equal(extracted.surface.kind, 'list');
  assert.equal(extracted.surface.items.length, 3);
  const unclosed = extractAgentSurfaceFromText(`Options:\n${fence(CARD).slice(0, -3)}`, { final: true });
  assert.equal(unclosed.surface.kind, 'card', 'a finished reply may leave the block unclosed');
});

test('an invalid block is dropped from the text and reported', () => {
  const broken = extractAgentSurfaceFromText('Here:\n```faceclaw-ui\n{"kind": "list",\n```');
  assert.equal(broken.displayText, 'Here:');
  assert.equal(broken.surface, null);
  assert.match(broken.error, /not valid JSON/);
  const oversized = extractAgentSurfaceFromText(fence({ ...LIST, items: [] }));
  assert.equal(oversized.displayText, '');
  assert.match(oversized.error, /items needs at least 1 entry/);
});

test('summaries and interactions are plain text', () => {
  const summary = kind => summarizeAgentSurface(validateAgentSurface(ALL.find(spec => spec.kind === kind)).surface);
  assert.equal(summary('list'), 'Flight options: 1. 7:15 PM $84, 2. 8:30 PM $72, 3. 9:45 PM $65');
  assert.equal(summary('card'), 'Flight UA 512: Boards 7:15 PM; Gate B12 (options: Check in)');
  assert.equal(summary('checklist'), 'Packing: [x] Passport, [ ] Charger, [ ] Keys');
  assert.equal(summary('briefing'), 'Morning: Weather; Meetings; Nothing else today.');
  assert.equal(summary('metrics'), 'Health: Steps 8,412, Heart 62, Sleep 7h 10m (options: Details)');
  assert.equal(formatSurfaceInteraction({ kind: 'select', surfaceId: 'flights', title: 'Flight options', itemId: 'f2', label: '8:30 PM $72', index: 1 }),
    '[Glasses UI] The user selected item 2, "8:30 PM $72" (id f2), on "Flight options" (surface flights).');
  assert.equal(formatSurfaceInteraction({ kind: 'action', surfaceId: 'default', title: 'Flight UA 512', actionId: 'checkin', label: 'Check in' }),
    '[Glasses UI] The user chose "Check in" (action checkin) on "Flight UA 512" (surface default).');
  assert.equal(formatSurfaceInteraction({ kind: 'checklist', surfaceId: 'pack', title: 'Packing',
    checked: [{ id: 'passport', label: 'Passport' }], unchecked: [] }),
    '[Glasses UI] The user submitted the checklist on "Packing" (surface pack). Checked: "Passport" (passport). Unchecked: none.');
});

// The layer, on the real menu, text wrapping and a Terminus font.
const graphics = require('../.test-build/app/graphics/image.js');
const { BdfFont } = loader({}, { '@nativescript/core': {} })('app/graphics/bdffont.ts');
const font = BdfFont.parse(fs.readFileSync(path.join(__dirname, '../app/fonts/terminus/ter-u12n.bdf'), 'utf8'));
/** The G2's window band, and a RayNeo iO's smaller screen and band. */
const G2 = { screenWidth: 640, screenHeight: 480, top: 96, height: 288 };
const IO = { screenWidth: 540, screenHeight: 220, top: 28, height: 164 };

function layerEnv(screen = G2) {
  const geometry = { minWindowTop: () => screen.top, minWindowHeight: () => screen.height, screenWidth: () => screen.screenWidth, SHELL_OPAQUE_BLACK: 1 };
  const { AgentSurfaceLayer } = loader({}, {
    '../../graphics/ui-fonts': { getDefaultSmallFont: () => font },
    '../../graphics/textwrap': require('../.test-build/app/graphics/textwrap.js'),
    '../menu-core': require('../.test-build/app/ui/menu-core.js'),
    '../metrics': require('../.test-build/app/ui/metrics.js'),
    './geometry': geometry,
  })('app/ui/shell/agent-surface-layer.ts');
  const events = [];
  let closed = 0, renders = 0;
  const layer = new AgentSurfaceLayer({ requestRender: () => { renders++; } }, {
    onInteract: (event, source) => events.push({ event: json(event), source }),
    onClose: () => { closed++; },
  });
  const show = (spec, source) => layer.apply(validateAgentSurface(spec).surface, source);
  const input = type => layer.handleInput({ type, source: 'ring', timestampMs: 0 }, {});
  const paint = () => layer.paint({}, () => new graphics.GrayImage(screen.screenWidth, screen.screenHeight, 0)).withDrawsBaked();
  return { layer, events, show, input, paint, closed: () => closed, renders: () => renders };
}

test('every kind paints inside its box on a G2 and on a RayNeo iO', () => {
  for (const screen of [G2, IO]) {
    for (const spec of [...ALL, { ...CARD, actions: undefined }, { ...LIST, items: LIST.items.map(({ detail, ...item }) => item) }]) {
      const env = layerEnv(screen);
      env.show(spec);
      const image = env.paint();
      const box = { x: 24, y: screen.top + 8, right: screen.screenWidth - 24, bottom: screen.top + screen.height - 8 };
      let ink = 0;
      for (let y = 0; y < image.height; y++) {
        for (let x = 0; x < image.width; x++) {
          const value = image.getPixel(x, y);
          if (!value) continue;
          assert.ok(x >= box.x && x < box.right && y >= box.y && y < box.bottom, `${spec.kind} at ${x},${y} on ${screen.screenWidth}`);
          if (value > 100) ink++;
        }
      }
      assert.ok(ink > 200, `${spec.kind} draws content on ${screen.screenWidth}`);
      assert.equal(image.getPixel(box.x, box.y), 90, 'the border');
    }
  }
});

test('a sparkline and a list\'s detail pane show up where they belong', () => {
  const env = layerEnv();
  env.show({ ...CARD, actions: undefined, lines: [] });
  const card = env.paint();
  // The trend rises to its peak at the fourth point: bright pixels near the chart's top.
  let chart = 0;
  for (let y = 120; y < 380; y++) for (let x = 38; x < 602; x++) if (card.getPixel(x, y) === 200) chart++;
  assert.ok(chart > 100, 'the line is drawn');

  env.show(LIST);
  const before = env.paint();
  env.input('scroll-down');
  const after = env.paint();
  let changedRight = 0;
  for (let y = 120; y < 380; y++) for (let x = 330; x < 602; x++) if (before.getPixel(x, y) !== after.getPixel(x, y)) changedRight++;
  assert.ok(changedRight > 50, 'the detail pane follows the highlight');
});

test('clicking a list item selects it', () => {
  const env = layerEnv();
  env.show(LIST, 'hermes');
  env.paint();
  env.input('scroll-down');
  env.input('click');
  assert.deepEqual(env.events, [{ source: 'hermes', event: { kind: 'select', surfaceId: 'flights', title: 'Flight options', itemId: 'f2', label: '8:30 PM $72', index: 1 } }]);
});

test('a checklist toggles locally and reports both columns on submit', () => {
  const env = layerEnv();
  env.show(CHECKLIST);
  env.paint();
  env.input('click');          // Passport off
  env.input('scroll-down');
  env.input('click');          // Charger on
  assert.equal(env.events.length, 0, 'ticking reports nothing');
  env.input('scroll-down');
  env.input('scroll-down');
  env.input('click');          // Packed
  assert.deepEqual(env.events.map(e => e.event), [{ kind: 'checklist', surfaceId: 'pack', title: 'Packing',
    checked: [{ id: 'charger', label: 'Charger' }],
    unchecked: [{ id: 'passport', label: 'Passport' }, { id: 'keys', label: 'Keys' }] }]);
});

test('a briefing pages with scroll and swipes, and a click fires the page\'s action or moves on', () => {
  const env = layerEnv();
  env.show(BRIEFING);
  const page = () => env.layer.entries.at(-1).pageIndex;
  env.input('click');
  assert.equal(page(), 1, 'no action: a click moves on');
  env.input('click');
  assert.deepEqual(env.events.map(e => e.event), [{ kind: 'action', surfaceId: 'brief', title: 'Morning', actionId: 'join', label: 'Join' }]);
  env.input('scroll-down');
  env.input('scroll-down');
  assert.equal(page(), 2, 'stops at the last page');
  env.input('scroll-up');
  assert.equal(page(), 1);
  env.layer.handleInput({ type: 'swipe-right', source: 'watch' }, {});
  assert.equal(page(), 0);
  env.layer.handleInput({ type: 'swipe-left', source: 'watch' }, {});
  assert.equal(page(), 1);
});

test('a patch keeps the selection, the ticks and the page', () => {
  const env = layerEnv();
  env.show(LIST);
  env.paint();
  env.input('scroll-down');
  env.show({ ...LIST, op: 'patch', items: [{ id: 'f0', label: '6:00 PM $99' }, ...LIST.items] });
  assert.equal(env.layer.entries.at(-1).menu.selectedItem.id, 'f2', 'the same flight stays selected');

  env.show(CHECKLIST);
  env.paint();
  env.input('scroll-down');
  env.input('click');
  env.show({ ...CHECKLIST, op: 'patch', items: [...CHECKLIST.items, { id: 'snacks', label: 'Snacks', checked: true }] });
  const checked = env.layer.entries.at(-1).checked;
  assert.deepEqual(json([...checked]), [['passport', true], ['charger', true], ['keys', false], ['snacks', true]]);
  assert.equal(env.layer.entries.length, 1, 'replace swapped the list for the checklist');

  env.show(BRIEFING);
  env.input('scroll-down');
  env.input('scroll-down');
  env.show({ ...BRIEFING, op: 'patch', pages: BRIEFING.pages.slice(0, 2) });
  assert.equal(env.layer.entries.at(-1).pageIndex, 1, 'clamped to the shorter briefing');
  env.show({ ...CARD, id: 'missing', op: 'patch' });
  assert.equal(env.layer.state().top.kind, 'card', 'a patch with nothing to patch replaces');
});

test('a pushed surface steps back to its parent before the layer closes', () => {
  const env = layerEnv();
  env.show(LIST);
  env.show({ ...CARD, id: 'detail', op: 'push' });
  assert.deepEqual(json(env.layer.state()), { count: 2, top: { id: 'detail', kind: 'card', title: 'Flight UA 512' } });
  env.input('double-click');
  assert.equal(env.layer.state().top.id, 'flights');
  assert.equal(env.closed(), 0);
  env.input('double-click');
  assert.equal(env.closed(), 1);
  assert.deepEqual(json(env.layer.state()), { count: 0, top: null });

  const again = layerEnv();
  again.show(LIST);
  again.show({ ...CARD, id: 'detail', op: 'push' });
  assert.equal(again.layer.dismiss('nope'), false);
  assert.equal(again.layer.dismiss('detail'), true);
  assert.equal(again.closed(), 0);
  assert.equal(again.layer.dismiss(), true);
  assert.equal(again.closed(), 1);
});

test('ui.* tools validate, show, dismiss and describe surfaces through the host', async () => {
  const { ToolRegistry } = loader({ setTimeout, clearTimeout })('app/assistant/tool-registry.ts');
  const { registerUiTools } = loader({})('app/assistant/ui-tools.ts');
  const shown = [];
  let open = null;
  const host = {
    showAgentSurface: surface => { shown.push(surface); open = surface; },
    dismissAgentSurface: id => { const had = !!open && (id === undefined || id === open.id); if (had) open = null; return had; },
    agentSurfaceState: () => ({ count: open ? 1 : 0, top: open ? { id: open.id, kind: open.kind, title: open.title } : null }),
  };
  const registry = new ToolRegistry();
  registerUiTools(registry, host);
  registerUiTools(registry, host);
  assert.deepEqual(json(registry.listTools({ proactiveOnly: true }).map(spec => spec.name)), ['ui.show_surface', 'ui.dismiss_surface', 'ui.surface_state', 'ui.show_whisper']);

  assert.deepEqual(json(await registry.callTool('ui.show_surface', { ...LIST, validateOnly: true })), { ok: true, content: 'Valid surface.' });
  assert.equal(shown.length, 0);
  const invalid = await registry.callTool('ui.show_surface', { ...LIST, items: [] }, { proactive: true });
  assert.equal(invalid.ok, false);
  assert.match(invalid.error, /items needs at least 1 entry/);
  assert.deepEqual(json(await registry.callTool('ui.show_surface', LIST, { proactive: true })), { ok: true, content: 'Displayed list surface "Flight options".' });
  assert.equal(shown[0].op, 'replace');
  assert.equal('validateOnly' in shown[0], false);
  assert.match((await registry.callTool('ui.surface_state', {})).content, /list surface "Flight options" \(id flights\); 1 open/);
  assert.equal((await registry.callTool('ui.dismiss_surface', { id: 'other' })).ok, false);
  assert.deepEqual(json(await registry.callTool('ui.dismiss_surface', {})), { ok: true, content: 'Dismissed.' });
  assert.equal((await registry.callTool('ui.surface_state', {})).content, 'No agent surface is open.');
});

// Hermes flows, on a fake front-desk model and a fake SSE transport.
const chunk = (content, finish = null) => `data: ${JSON.stringify({ choices: [{ index: 0, delta: { content }, finish_reason: finish }] })}`;
const ctx = { localTime: 'Thu Jul 24, 3:15 PM', screenOn: true, foregroundApp: null, foregroundTitle: null, headsetBattery: 80 };

function harness({ provider = 'anthropic' } = {}) {
  const llmCalls = [], hermes = [], cards = [], backgroundSurfaces = [];
  const registry = { listTools: () => [], callTool: async () => ({ ok: true, content: '' }) };
  const frontDesk = options => { const call = { options, cancel() {} }; llmCalls.push(call); return call; };
  const load = loader({ global: { isIOS: false, isAndroid: true }, setTimeout: (fn, ms) => setTimeout(fn, ms === 0 ? 0 : 1e9).unref(), clearTimeout }, {
    './sse': { openSseRequest: (url, body, headers, listener) => {
      const request = { url, body: JSON.parse(body), headers, listener, cancelled: false, cancel() { this.cancelled = true; } };
      hermes.push(request);
      return request;
    } },
    '../native/anthropic': { streamAnthropicMessage: frontDesk },
    '../native/openai': { streamOpenAiResponse: frontDesk },
    '../native/openai-chat': { streamOpenAiCompatibleChat: frontDesk },
    '../native/local-llm': { streamLocalModel: frontDesk },
    '../ui/shell/ambient-cards': { postAmbientCard: card => cards.push(card) },
    './bridge-client': { assistantBridge: {} },
    './tool-registry': { toolRegistry: registry },
  });
  const { AssistantSession } = load('app/assistant/session.ts');
  const llm = provider === 'hermes'
    ? { selection: 'hermes', provider: 'hermes', model: 'hermes-agent', apiKey: 'hk', baseUrl: 'http://hermes-host:8642' }
    : { selection: 'hauku', provider, model: 'front-desk', apiKey: 'k', effort: 'low' };
  const config = { kind: 'direct', llm, hermesDelegation: { baseUrl: 'http://hermes-host:8642', apiKey: 'hk' } };
  const session = new AssistantSession(config, registry, undefined, { onBackgroundSurface: surface => backgroundSurfaces.push(surface) });
  const callbacks = turn => ({
    onTextDelta: (_delta, full) => turn.deltas.push(full),
    onToolActivity: label => turn.tools.push(label),
    onTurnDone: result => turn.done.push(result),
    onError: message => turn.errors.push(message),
    onSurface: (surface, sessionId) => {
      turn.surfaces.push(surface);
      turn.surfaceSessionId = sessionId;
    },
  });
  const newTurn = () => ({ deltas: [], tools: [], done: [], errors: [], surfaces: [] });
  const send = text => { const turn = newTurn(); session.sendUtterance(text, ctx, callbacks(turn)); return turn; };
  const interact = (text, sessionId) => { const turn = newTurn(); session.sendHermesInteraction(text, ctx, callbacks(turn), sessionId); return turn; };
  return { session, send, interact, llmCalls, hermes, cards, backgroundSurfaces };
}

/** Stream `text` to a Hermes request in small pieces, then finish it. */
function streamHermes(request, text, size = 7) {
  for (let i = 0; i < text.length; i += size) request.listener.onLine(chunk(text.slice(i, i + size)));
  request.listener.onLine(chunk('', 'stop'));
  request.listener.onLine('data: [DONE]');
}
const callTool = (call, name, input) => call.options.onDone({ text: '', stopReason: 'tool_use', content: [{ type: 'tool_use', id: `tool-${name}`, name, input }] });
const historyText = session => JSON.stringify(session.history());
const REPLY = `Three flights tonight.\n${fence(LIST)}`;

test('Hermes as the model: the block streams hidden, draws the surface, and is recorded as its summary', () => {
  const h = harness({ provider: 'hermes' });
  const turn = h.send('Find me a flight to Seattle tonight');
  assert.ok(h.hermes[0].body.messages[0].content.includes('faceclaw-ui'), 'Hermes is told about surfaces');
  streamHermes(h.hermes[0], REPLY);
  assert.ok(turn.deltas.length > 1);
  assert.ok(turn.deltas.every(text => !text.includes('`') && !text.includes('{')), json(turn.deltas).join('|'));
  assert.equal(turn.deltas.at(-1), 'Three flights tonight.');
  assert.deepEqual(turn.tools, ['Drawing UI...']);
  assert.equal(turn.surfaces.length, 1);
  assert.equal(turn.surfaces[0].id, 'flights');
  assert.equal(turn.done.length, 1);
  const summary = 'Three flights tonight.\n\nFlight options: 1. 7:15 PM $84, 2. 8:30 PM $72, 3. 9:45 PM $65';
  assert.equal(h.session.transcript.at(-1).text, summary);
  assert.equal(h.session.history().messages.at(-1).content[0].text, summary);
  assert.ok(!historyText(h.session).includes('faceclaw-ui'));
});

test('a delegated Hermes reply with a block draws the surface without leaking JSON into history', async () => {
  const h = harness();
  const turn = h.send('Find me a flight to Seattle tonight');
  callTool(h.llmCalls[0], 'hermes_delegate', { task: 'Find flights to Seattle tonight' });
  await flush();
  streamHermes(h.hermes[0], REPLY);
  assert.ok(turn.deltas.every(text => !text.includes('`') && !text.includes('{')));
  assert.deepEqual(turn.tools, ['Hermes', 'Drawing UI...']);
  assert.equal(turn.surfaces[0].kind, 'list');
  assert.equal(turn.done.length, 1);
  assert.equal(h.llmCalls.length, 1);
  assert.ok(!historyText(h.session).includes('faceclaw-ui'));
  assert.match(h.session.history().messages.at(-1).content[0].text, /^Three flights tonight\.\n\nFlight options: 1\./);
});

test('a background run with a block posts a summary card and hands the surface to the shell', async () => {
  const h = harness();
  h.send('Research flights to Seattle');
  callTool(h.llmCalls[0], 'hermes_delegate', { task: 'Research flights to Seattle', background: true });
  await flush();
  streamHermes(h.hermes[0], fence(LIST));
  assert.equal(h.cards.length, 1);
  assert.equal(h.cards[0].lines.join(' '), 'Flight options: 1. 7:15 PM $84, 2. 8:30 PM $72, 3. 9:45 PM $65');
  assert.equal(h.backgroundSurfaces.length, 1);
  assert.equal(h.backgroundSurfaces[0].id, 'flights');
  assert.equal(h.session.transcript.at(-1).text, 'Flight options: 1. 7:15 PM $84, 2. 8:30 PM $72, 3. 9:45 PM $65');
  assert.ok(!historyText(h.session).includes('faceclaw-ui'));
});

test('a tap on a Hermes surface goes straight to Hermes on the conversation\'s session', () => {
  const h = harness();
  const text = formatSurfaceInteraction({ kind: 'select', surfaceId: 'flights', title: 'Flight options', itemId: 'f2', label: '8:30 PM $72', index: 1 });
  const turn = h.interact(text);
  assert.equal(h.llmCalls.length, 0, 'no front-desk hop');
  assert.equal(h.hermes.length, 1);
  const request = h.hermes[0];
  assert.equal(request.headers['X-Hermes-Session-Id'], h.session.history().hermesSessionId);
  assert.equal(request.body.messages.at(-1).content, text);
  assert.ok(request.body.messages[0].content.includes('faceclaw-ui'));
  streamHermes(request, `Booked.\n${fence({ ...CARD, op: 'patch', id: 'flights' })}`);
  assert.equal(turn.surfaces[0].op, 'patch');
  assert.equal(turn.deltas.at(-1), 'Booked.');
  assert.equal(turn.done.length, 1);
  assert.equal(h.session.isTurnActive(), false);
  assert.deepEqual(json(h.session.history().messages.slice(-2)), [
    { role: 'user', content: text },
    { role: 'assistant', content: 'Booked.\n\nFlight UA 512: Boards 7:15 PM; Gate B12 (options: Check in)' },
  ]);
  assert.equal(h.session.transcript.at(-2).text, text);

  const direct = harness({ provider: 'hermes' });
  direct.interact(text);
  assert.equal(direct.hermes.length, 1, 'with Hermes as the model, an ordinary turn reaches it');
  assert.equal(direct.hermes[0].body.messages.at(-1).content, text);
});

test('invalid faceclaw-ui block surfaces a HUD fallback and records the validation error for Hermes', () => {
  const h = harness({ provider: 'hermes' });
  const turn = h.send('Show too many options');
  streamHermes(h.hermes[0], fence({ kind: 'list', title: 'Bad', items: [] }));
  assert.equal(turn.surfaces.length, 0);
  assert.equal(turn.deltas.at(-1), "Couldn't display UI.");
  assert.match(h.session.history().messages.at(-1).content[0].text, /\[UI error: .*items needs at least 1 entry/);

  // Triple backticks inside a JSON string value must not close the fence prematurely.
  const embedded = fence({ kind: 'card', title: 'Snippet', lines: ['Use ```code``` inline'] });
  const extracted = extractAgentSurfaceFromText(embedded, { final: true });
  assert.equal(extracted.surface.kind, 'card');
  assert.equal(extracted.surface.lines[0], 'Use ```code``` inline');
});

test('RayNeo iO metrics always draw value ink and page overflowing tiles cleanly', () => {
  const sixTiles = Array.from({ length: 6 }, (_, i) => ({ label: `M${i + 1}`, value: `${i + 1}0%`, sub: 'ok' }));
  // Without actions at RayNeo iO (540x164 band)
  const ioNoActions = layerEnv(IO);
  ioNoActions.show({ kind: 'metrics', id: 'm1', title: 'Stats', tiles: sixTiles });
  const img1 = ioNoActions.paint();
  assert.ok(img1.pixels.some(p => p === 255), 'RayNeo iO metrics without actions must draw value pixels (255)');
  // Scrolling advances to page 2 and back
  ioNoActions.input('scroll-down');
  const img2 = ioNoActions.paint();
  assert.notDeepEqual(Buffer.from(img1.pixels), Buffer.from(img2.pixels), 'scroll-down flips to the next tile page');

  // With 4 actions at RayNeo iO (540x164 band)
  const ioWithActions = layerEnv(IO);
  ioWithActions.show({
    kind: 'metrics', id: 'm2', title: 'Stats', tiles: sixTiles,
    actions: [{ id: 'a1', label: 'A1' }, { id: 'a2', label: 'A2' }, { id: 'a3', label: 'A3' }, { id: 'a4', label: 'A4' }],
  });
  const img3 = ioWithActions.paint();
  assert.ok(img3.pixels.some(p => p === 255), 'RayNeo iO metrics with 4 actions must still draw value pixels (255)');
  for (let i = 0; i < 4; i++) ioWithActions.input('scroll-down');
  assert.notDeepEqual(Buffer.from(ioWithActions.paint().pixels), Buffer.from(img3.pixels));
  ioWithActions.input('click');
  assert.equal(ioWithActions.events[0].event.actionId, 'a1');
  ioWithActions.input('scroll-up');
  ioWithActions.input('click');
  assert.equal(ioWithActions.events[1].event.actionId, 'a4');
  assert.equal(ioWithActions.layer.entries.at(-1).pageIndex, 0);
});

test('one action still allows paging, and metric refreshes preserve a valid page', () => {
  const env = layerEnv(IO);
  const spec = { ...METRICS, id: 'health', tiles: [...METRICS.tiles, ...METRICS.tiles] };
  env.show(spec);
  env.input('swipe-down');
  const page = () => env.layer.entries.at(-1).pageIndex;
  assert.equal(page(), 1);
  env.show({ ...spec, op: 'patch' });
  assert.equal(page(), 1);
  env.show({ ...spec, op: 'patch', tiles: spec.tiles.slice(0, 2) });
  assert.equal(page(), 0);
  assert.equal(env.events.length, 0);
});

test('1-page briefing hides scroll-page hint and closes on click when it has no action', () => {
  const env = layerEnv();
  env.show({ kind: 'briefing', id: 'b1', title: 'Note', pages: [{ lines: ['Just one page.'] }] });
  env.paint();
  env.input('click');
  assert.equal(env.closed(), 1);
});

test('strict patch via ui.show_surface rejects unknown surface ids without clobbering', async () => {
  const { ToolRegistry } = loader({ setTimeout, clearTimeout })('app/assistant/tool-registry.ts');
  const { registerUiTools } = loader({})('app/assistant/ui-tools.ts');
  const env = layerEnv();
  const host = {
    showAgentSurface: surface => {
      if (surface.op === 'patch' && !env.layer.hasSurface(surface.id ?? 'default')) {
        return { ok: false, error: `No open surface with id "${surface.id ?? 'default'}" to patch.` };
      }
      env.layer.apply(surface, 'assistant');
      return { ok: true };
    },
    dismissAgentSurface: id => env.layer.dismiss(id),
    agentSurfaceState: () => env.layer.state(),
  };
  const registry = new ToolRegistry();
  registerUiTools(registry, host);
  await registry.callTool('ui.show_surface', LIST);
  const badPatch = await registry.callTool('ui.show_surface', { ...CARD, op: 'patch', id: 'nonexistent' });
  assert.equal(badPatch.ok, false);
  assert.match(badPatch.error, /No open surface with id "nonexistent"/);
  assert.equal(env.layer.state().top.id, 'flights');
});

test('a concurrent foreground result and its next screen retain the same Hermes session', async () => {
  const h = harness();
  h.send('Research hotels');
  callTool(h.llmCalls[0], 'hermes_delegate', { task: 'Research hotels', background: true });
  await flush();
  const flights = h.send('Find flights');
  callTool(h.llmCalls[1], 'hermes_delegate', { task: 'Find flights' });
  await flush();
  const owner = h.hermes[1].headers['X-Hermes-Session-Id'];
  assert.notEqual(owner, h.hermes[0].headers['X-Hermes-Session-Id']);
  streamHermes(h.hermes[1], REPLY);
  assert.equal(flights.surfaceSessionId, owner);
  const details = h.interact('Show details for the first flight', flights.surfaceSessionId);
  assert.equal(h.hermes[2].headers['X-Hermes-Session-Id'], owner);
  streamHermes(h.hermes[2], fence(CARD));
  assert.equal(details.surfaceSessionId, owner);
  streamHermes(h.hermes[0], 'Hotel research complete.');
});

test('Hermes tap-back routes to the exact sessionId that drew the surface and fails cleanly if busy', async () => {
  const h = harness();
  // Start background run 1 (uses base session) and background run 2 (gets -bg-2)
  h.send('Task 1');
  callTool(h.llmCalls[0], 'hermes_delegate', { task: 'Task 1', background: true });
  await flush();
  const baseSession = h.hermes[0].headers['X-Hermes-Session-Id'];

  h.send('Task 2');
  callTool(h.llmCalls[1], 'hermes_delegate', { task: 'Task 2', background: true });
  await flush();
  const bgSession = h.hermes[1].headers['X-Hermes-Session-Id'];
  assert.notEqual(bgSession, baseSession);

  // While baseSession is still busy, tapping a surface owned by baseSession returns a busy error instead of forking
  const busyTurn = { deltas: [], tools: [], done: [], errors: [], surfaces: [] };
  h.session.sendHermesInteraction('Tap', ctx, {
    onTextDelta: (_d, f) => busyTurn.deltas.push(f),
    onToolActivity: l => busyTurn.tools.push(l),
    onTurnDone: r => busyTurn.done.push(r),
    onError: m => busyTurn.errors.push(m),
  }, baseSession);
  await new Promise(resolve => setTimeout(resolve, 10));
  assert.equal(busyTurn.errors.length, 1);
  assert.match(busyTurn.errors[0], /still working on that session/i);
  assert.equal(h.hermes.length, 2, 'must not fork a fresh Hermes session on tap-back');

  // When bgSession finishes with a surface, tapping routes back to bgSession specifically
  streamHermes(h.hermes[1], fence(LIST));
  const tapTurn = { deltas: [], tools: [], done: [], errors: [], surfaces: [] };
  h.session.sendHermesInteraction('Tap item 1', ctx, {
    onTextDelta: (_d, f) => tapTurn.deltas.push(f),
    onToolActivity: l => tapTurn.tools.push(l),
    onTurnDone: r => tapTurn.done.push(r),
    onError: m => tapTurn.errors.push(m),
  }, bgSession);
  assert.equal(h.hermes.length, 3);
  assert.equal(h.hermes[2].headers['X-Hermes-Session-Id'], bgSession);
});

test('background surface arriving mid-turn is deferred until the active turn ends and avoids adjacent user messages', async () => {
  const h = harness();
  // Kick off background Hermes task
  h.send('Background flights');
  callTool(h.llmCalls[0], 'hermes_delegate', { task: 'Background flights', background: true });
  await flush();

  // Start a foreground turn that is active when the background surface arrives
  h.send('What time is it?');
  assert.equal(h.session.isTurnActive(), true);
  streamHermes(h.hermes[0], fence(LIST));
  assert.equal(h.backgroundSurfaces.length, 0, 'background surface held while foreground turn is active');

  // Cancel the foreground turn (no partial assistant reply) -> flushes pending reply + surface safely
  h.session.cancel();
  assert.equal(h.backgroundSurfaces.length, 1, 'background surface delivered once turn ends');
  assert.equal(h.backgroundSurfaces[0].id, 'flights');
  // Verify no two adjacent user messages in history
  const msgs = h.session.history().messages;
  for (let i = 1; i < msgs.length; i++) {
    assert.notEqual(`${msgs[i - 1].role}:${msgs[i].role}`, 'user:user', 'no adjacent user messages');
  }
});

test('local provider omits ui.* tools and duplicate hermes_delegate calls return an explicit tool error', async () => {
  const llmCalls = [];
  const registry = {
    listTools: () => [
      { name: 'nav.start_navigation', description: 'nav', inputSchema: {} },
      { name: 'ui.show_surface', description: 'ui', inputSchema: {} },
      { name: 'ui.dismiss_surface', description: 'ui', inputSchema: {} },
    ],
    callTool: async () => ({ ok: true, content: 'ok' }),
  };
  const frontDesk = options => { const call = { options, cancel() {} }; llmCalls.push(call); return call; };
  const load = loader({ global: { isIOS: false, isAndroid: true }, setTimeout: (fn, ms) => setTimeout(fn, ms === 0 ? 0 : 1e9).unref(), clearTimeout }, {
    './sse': { openSseRequest: (_u, _b, _h, listener) => ({ listener, cancel() {} }) },
    '../native/anthropic': { streamAnthropicMessage: frontDesk },
    '../native/openai': { streamOpenAiResponse: frontDesk },
    '../native/openai-chat': { streamOpenAiCompatibleChat: frontDesk },
    '../native/local-llm': { streamLocalModel: frontDesk },
    '../ui/shell/ambient-cards': { postAmbientCard() {} },
    './bridge-client': { assistantBridge: {} },
    './tool-registry': { toolRegistry: registry },
  });
  const { AssistantSession } = load('app/assistant/session.ts');

  const localSession = new AssistantSession({
    kind: 'direct',
    llm: { selection: 'qwen', provider: 'local', model: 'qwen', apiKey: '' },
    hermesDelegation: { baseUrl: 'http://hermes-host:8642', apiKey: 'hk' },
  }, registry);
  localSession.sendUtterance('hi', ctx, { onTextDelta() {}, onToolActivity() {}, onTurnDone() {}, onError() {} });
  const offeredNames = llmCalls[0].options.tools.map(t => t.name);
  assert.equal(offeredNames.includes('ui_show_surface'), false, 'local model should not get ui.* schema');
  assert.equal(offeredNames.includes('nav_start_navigation'), true);
  assert.equal(offeredNames.includes('hermes_delegate'), true);

  // Two hermes_delegate calls in one step: second gets explicit error result
  const cloudSession = new AssistantSession({
    kind: 'direct',
    llm: { selection: 'hauku', provider: 'anthropic', model: 'haiku', apiKey: 'k' },
    hermesDelegation: { baseUrl: 'http://hermes-host:8642', apiKey: 'hk' },
  }, registry);
  cloudSession.sendUtterance('do two things', ctx, { onTextDelta() {}, onToolActivity() {}, onTurnDone() {}, onError() {} });
  llmCalls[1].options.onDone({
    text: '', stopReason: 'tool_use',
    content: [
      { type: 'tool_use', id: 'd1', name: 'hermes_delegate', input: { task: 'first', background: true } },
      { type: 'tool_use', id: 'd2', name: 'hermes_delegate', input: { task: 'second', background: true } },
    ],
  });
  await flush();
  const toolResultMsg = cloudSession.history().messages.find(m => Array.isArray(m.content) && m.content.some(b => b.type === 'tool_result'));
  const secondResult = toolResultMsg.content.find(b => b.tool_use_id === 'd2');
  assert.equal(secondResult.is_error, true);
  assert.match(secondResult.content, /Only one hermes\.delegate/);
});

test('shell layer stack: surface survives assistant overlay close and defers while voice capture is open', async () => {
  const images = require('../.test-build/app/graphics/image.js');
  const gestures = loader({})('app/ui/gestures.ts');
  const layers = loader({}, {
    '../graphics/image': images, '../graphics/screen-size': { screenWidth: () => 640, screenHeight: () => 480 },
    '../graphics/plane': { dimPlanes: p => p }, '../native/frame-timings': { spanCurrent: (_n, fn) => fn() },
    './dashboard-settings': {}, '../native/voice-control': {}, './gestures': gestures,
    './viewport': loader({})('app/ui/viewport.ts'),
  })('app/ui/layers.ts');
  const { AgentSurfaceLayer } = loader({}, {
    '../../graphics/ui-fonts': { getDefaultSmallFont: () => font },
    '../../graphics/textwrap': require('../.test-build/app/graphics/textwrap.js'),
    '../gestures': gestures, '../metrics': require('../.test-build/app/ui/metrics.js'),
    '../menu-core': require('../.test-build/app/ui/menu-core.js'),
    './geometry': { minWindowHeight: () => 288, minWindowTop: () => 96, screenWidth: () => 640, SHELL_OPAQUE_BLACK: 1 },
  })('app/ui/shell/agent-surface-layer.ts');
  const sessionCalls = [];
  let activeCallbacks = null;
  class FakeSession {
    hermesDispatchError() { return null; }
    isTurnActive() { return activeCallbacks !== null; }
    sendUtterance(text, _ctx, cbs) { sessionCalls.push({ kind: 'utterance', text }); activeCallbacks = cbs; }
    sendHermesInteraction(text, _ctx, cbs, sessionId) { sessionCalls.push({ kind: 'hermes', text, sessionId }); activeCallbacks = cbs; }
    cancel() { activeCallbacks = null; }
    detachToBackground() { return false; }
  }
  const fakeSession = new FakeSession();
  class FakeAssistantLayer {
    constructor(_actions, cbs) { this.cbs = cbs; }
    startTurn() {}
    onTextDelta() {}
    onToolActivity() {}
    setCanBackground() {}
    onTurnDone() {}
    onError() {}
    onRemoved() { this.cbs.onRemoved?.(); }
  }
  let voiceLayer = null;
  class FakeVoiceLayer {
    constructor(opts) { this.opts = opts; voiceLayer = this; }
    startCapture() {}
    onRemoved() { this.opts.onClosed?.(); }
  }
  const { shell } = loader({ setTimeout: fn => setTimeout(fn, 1e9).unref(), clearTimeout }, {
    '../../graphics/shell-scene': { encodeShellScene: () => new Uint8Array([0, 0]) },
    '../../native/frame-timings': { runWithFrame: (_id, fn) => fn(), spanCurrent: (_n, fn) => fn() },
    '../../graphics/image': images, '../../graphics/plane': {}, '../../graphics/ui-fonts': {}, '../../g2/events': loader({})('app/g2/events.ts'),
    '../gestures': gestures, '../layers': layers, '../menu': { MenuLayer: class {} },
    '../input-monitor': loader({})('app/ui/input-monitor.ts'),
    './voice-input': { VoiceInputLayer: FakeVoiceLayer }, './keyboard-input': {}, './voice-activity': { voiceActivity: { setActive() {} } },
    './assistant': { AssistantLayer: FakeAssistantLayer }, './agent-surface-layer': { AgentSurfaceLayer },
    '../../assistant/agent-surface': surfaces,
    '../../assistant/conversations': { AssistantConversations: class {
      current() { return { model: 'hauku', reasoning: 'default', session: fakeSession }; }
      ensureSession() { return fakeSession; }
    } },
    '../../assistant/models': { resolveAssistantModel: () => ({ selection: 'hauku', provider: 'anthropic', model: 'h', apiKey: 'k' }), resolveHermesDelegation: () => undefined },
    '../../native/settings-store': { getStringSetting: (_k, f) => f, setStringSetting() {} },
    '../notifications': {}, '../dashboard-settings': new Proxy({
      assistantBackendSetting: { get: () => 'direct' }, assistantModelSetting: { get: () => 'hauku' },
      assistantSkipConfirmationSetting: { get: () => false }, timeFormatSetting: { get: () => '24h' },
      batteryIndicatorSettingsKey: () => 'b', onAnySettingChanged: () => () => {},
      brightnessSetting: { get: () => 'auto' }, wakeWordActionSetting: { get: () => 'assistant' },
    }, { get: (t, p) => (p in t ? t[p] : { get: () => '' }) }),
    './ambient-cards': { onAmbientCardsChanged: () => () => {}, setHermesResultHandler() {} },
    '../../g2/wake-gestures': require('../.test-build/app/g2/wake-gestures.js'),
    '../wake-gesture-settings': { wakeGestures: () => ({}), wakeGestureDestination: () => 'default', wakeListenUntil: () => 'click' },
    '../long-press-settings': { longPressActionSetting: { get: () => 'voice-input' }, longPressListenUntilSetting: { get: () => 'click' } },
    '../system-menu': { SYSTEM_MENU_ENTRIES: [] },
    './chrome-layer': { ShellChromeLayer: class {} }, './modal-layer': {}, './tool-debug-layer': {},
    './brightness-picker-layer': {}, './notification-modal-queue': loader({})('app/ui/shell/notification-modal-queue.ts'),
    './notification-popup-timeout': {},
    '../../native/notification-icons': {}, '../../native/notification-sources': {},
    '../../assistant/tool-registry': {}, '../../assistant/date-format': { formatDateTime: () => 'now' },
    './geometry': { sidebarWidth: () => 64, minWindowTop: () => 96, minWindowHeight: () => 288, switcherPosition: () => 'left', uiDepth: () => 0, screenWidth: () => 640, screenHeight: () => 480, appViewportRect: () => ({ x: 64, y: 124, width: 576, height: 260 }) },
  })('app/ui/shell/shell.ts');
  shell.configure({ actions: layers.noopLayerActions, getScreenTimeoutMs: () => null, requestShellRender() {}, onScreenStateChanged() {} });
  shell.wake('sidebar');

  // 1. Caption + surface from Hermes: AssistantLayer is removed cleanly, surface sits on top.
  shell.sendToAssistant('Show checklist', true);
  activeCallbacks.onTextDelta('Here you go.', 'Here you go.');
  activeCallbacks.onSurface(CHECKLIST, 'sess-42');
  const finish1 = activeCallbacks.onTurnDone;
  activeCallbacks = null;
  finish1({ stopReason: 'end_turn' });
  assert.equal(shell.agentSurfaceState().top.id, 'pack');
  assert.equal(shell.closeAssistant(), false, 'AssistantLayer was cleanly removed, not trapped beneath surface');

  // Push a child surface, then tap an item on it -> AssistantLayer lifts above surface,
  // and when Hermes replies with a surface-only patch, the pushed surface stack survives!
  shell.showAgentSurface({ ...LIST, op: 'push' }, { kind: 'hermes', sessionId: 'sess-42' });
  assert.equal(shell.agentSurfaceState().count, 2);
  // Tap item 1 on pushed list -> routes back to sess-42
  await shell.receiveInput(gestures.makeInputEvent({ type: 'click' }));
  assert.equal(sessionCalls.at(-1).kind, 'hermes');
  assert.equal(sessionCalls.at(-1).sessionId, 'sess-42');
  // Hermes replies with a surface-only patch on 'flights'
  activeCallbacks.onSurface({ ...CARD, op: 'patch', id: 'flights' }, 'sess-42');
  const finish2 = activeCallbacks.onTurnDone;
  activeCallbacks = null;
  finish2({ stopReason: 'end_turn' });
  assert.equal(shell.agentSurfaceState().count, 2, 'closing AssistantLayer must not destroy AgentSurfaceLayer stack');
  assert.equal(shell.agentSurfaceState().top.kind, 'card');

  // 2. Voice dialog open -> showAgentSurface defers until voice dialog closes!
  shell.openVoiceDialog({ defaultTarget: 'assistant' });
  await flush();
  assert.ok(voiceLayer);
  shell.showAgentSurface({ kind: 'card', id: 'deferred', title: 'Later', lines: ['Wait'] }, 'assistant');
  assert.equal(shell.agentSurfaceState().top.id, 'flights', 'surface must not lift over active voice dialog');
  voiceLayer.opts.dismiss();
  assert.equal(shell.agentSurfaceState().top.id, 'deferred', 'deferred surface shows once voice dialog closes');

  shell.openVoiceDialog({ defaultTarget: 'assistant' });
  await flush();
  shell.showAgentSurface({ kind: 'card', id: 'obsolete', title: 'Obsolete', lines: [] });
  assert.equal(shell.dismissAgentSurface('obsolete'), true);
  voiceLayer.opts.dismiss();
  assert.equal(shell.agentSurfaceState().top.id, 'deferred', 'dismissal also removes deferred surfaces');

  const draft = { kind: 'card', id: 'edit', title: 'Review', draftId: 'v1', voiceEdit: true, lines: ['Original'] };
  const source = { kind: 'hermes', sessionId: 'draft-session' };
  shell.showAgentSurface(draft, source);
  await shell.receiveInput(gestures.makeInputEvent({ type: 'long-press', source: 'ring' }));
  await flush();
  const target = voiceLayer.opts.sendTargets[0];
  assert.equal(target.label, 'Apply edit');
  assert.equal(voiceLayer.opts.releaseEndsCapture, false);
  voiceLayer.opts.dismiss();
  shell.showAgentSurface({ ...draft, draftId: 'v2' }, source);
  const before = sessionCalls.length;
  target.onSend('Old revision');
  assert.equal(sessionCalls.length, before, 'a replaced draft cannot receive a stale edit');
  await shell.receiveInput(gestures.makeInputEvent({ type: 'long-press', source: 'ring' }));
  await flush();
  voiceLayer.opts.dismiss();
  voiceLayer.opts.sendTargets[0].onSend('New revision');
  assert.equal(sessionCalls.at(-1).sessionId, 'draft-session');
  assert.match(sessionCalls.at(-1).text, /v2.*New revision/);
});
