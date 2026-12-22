const test = require('node:test');
const assert = require('node:assert/strict');
const { loader } = require('./helpers/load-typescript.cjs');

const flush = () => new Promise(resolve => setImmediate(resolve));
const HERMES_TURN_MS = 20 * 60 * 1000;
const chunk = (content, finish = null) => `data: ${JSON.stringify({ choices: [{ index: 0, delta: { content }, finish_reason: finish }] })}`;
const json = value => JSON.parse(JSON.stringify(value));
const ctx = { localTime: 'Thu Jul 24, 3:15 PM', screenOn: true, foregroundApp: null, foregroundTitle: null, headsetBattery: 80 };

/** A session on a fake front-desk model (Anthropic's client), with Hermes reached through a fake SSE transport. */
function harness({ provider = 'anthropic', delegation = true } = {}) {
  const llmCalls = [], hermes = [], toolCalls = [], cards = [], delays = [];
  const registry = {
    listTools: () => [{ name: 'nav.start_navigation', description: 'Navigate', inputSchema: { type: 'object' } }],
    callTool: async (name, args) => { toolCalls.push({ name, args }); return { ok: true, content: 'Navigating' }; },
  };
  const frontDesk = options => {
    const call = { options, cancelled: false, cancel() { this.cancelled = true; } };
    llmCalls.push(call);
    return call;
  };
  const load = loader({
    global: { isIOS: false, isAndroid: true },
    setTimeout: (fn, ms) => { delays.push(ms); return setTimeout(fn, ms === 0 ? 0 : 1e9).unref(); },
    clearTimeout,
  }, {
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
  const prompts = load('app/prompts.ts');
  const delegationModule = load('app/assistant/hermes-delegation.ts');
  const llm = provider === 'hermes'
    ? { selection: 'hermes', provider: 'hermes', model: 'hermes-agent', apiKey: 'hk', baseUrl: 'http://hermes-host:8642' }
    : { selection: 'hauku', provider, model: 'front-desk', apiKey: 'k', effort: 'low' };
  const config = { kind: 'direct', llm, ...(delegation ? { hermesDelegation: { baseUrl: 'http://hermes-host:8642', apiKey: 'hk' } } : {}) };
  const { BackgroundTaskStore } = load('app/assistant/background-tasks.ts');
  const taskStore = new BackgroundTaskStore();
  const session = new AssistantSession(config, registry, undefined, { taskStore, conversationId: 'conversation' });
  const turns = [];
  const send = text => {
    const turn = { deltas: [], tools: [], done: [], errors: [], backgroundable: 0 };
    turns.push(turn);
    session.sendUtterance(text, ctx, {
      onTextDelta: (_delta, full) => turn.deltas.push(full),
      onToolActivity: label => turn.tools.push(label),
      onTurnDone: result => turn.done.push(result),
      onError: message => turn.errors.push(message),
      onBackgroundAvailable: () => { turn.backgroundable++; },
    });
    return turn;
  };
  return { taskStore, session, send, llmCalls, hermes, toolCalls, cards, delays, prompts, delegation: delegationModule };
}

function reply(call, text) {
  call.options.onDone({ text, content: [{ type: 'text', text }], stopReason: 'end_turn' });
}
function callTool(call, name, input, text = '') {
  const content = [...(text ? [{ type: 'text', text }] : []), { type: 'tool_use', id: `tool-${name}`, name, input }];
  call.options.onDone({ text, content, stopReason: 'tool_use' });
}
function finishHermes(request, text) {
  request.listener.onLine(chunk(text, 'stop'));
  request.listener.onLine('data: [DONE]');
}
const blockTypes = messages => json(messages).map(m => [m.role, typeof m.content === 'string' ? 'text' : m.content.map(b => b.type).join('+')]);

test('a native tool runs on the phone without touching Hermes, with hermes_delegate offered and the prompt addendum appended', async () => {
  const h = harness();
  const turn = h.send('Navigate to the nearest Starbucks');
  const first = h.llmCalls[0];
  assert.deepEqual(json(first.options.tools).map(tool => tool.name), ['nav_start_navigation', 'hermes_delegate']);
  assert.ok(first.options.system.startsWith(`${h.prompts.ASSISTANT_SYSTEM_PROMPT_BASE} ${h.prompts.HERMES_DELEGATION_PROMPT_ADDENDUM}\n\nContext:`));
  callTool(first, 'nav_start_navigation', { destination: 'Starbucks' });
  await flush();
  assert.deepEqual(json(h.toolCalls), [{ name: 'nav.start_navigation', args: { destination: 'Starbucks' } }]);
  reply(h.llmCalls[1], 'Navigating to Starbucks.');
  assert.equal(h.hermes.length, 0);
  assert.equal(turn.done.length, 1);
  assert.equal(h.cards.length, 0);
});

test('without delegation the model gets neither the tool nor the addendum', () => {
  const h = harness({ delegation: false });
  h.send('Hi');
  assert.deepEqual(json(h.llmCalls[0].options.tools).map(tool => tool.name), ['nav_start_navigation']);
  assert.ok(!h.llmCalls[0].options.system.includes(h.prompts.HERMES_DELEGATION_PROMPT_ADDENDUM));
});

test('a foreground delegation streams Hermes straight to the glasses and leaves valid history for a native follow-up', async () => {
  const h = harness();
  const turn = h.send('What is the address of my dentist?');
  callTool(h.llmCalls[0], 'hermes_delegate', { task: 'Find the address of the user\'s dentist' }, 'Checking.');
  await flush();
  assert.equal(h.hermes.length, 1);
  const request = h.hermes[0];
  assert.match(request.headers['X-Hermes-Session-Id'], /^faceclaw-/);
  assert.equal(request.headers.Authorization, 'Bearer hk');
  assert.equal(request.url, 'http://hermes-host:8642/v1/chat/completions');
  assert.deepEqual(request.body.messages.map(m => m.role), ['system', 'user']);
  assert.ok(request.body.messages[0].content.startsWith(h.prompts.HERMES_SYSTEM_PROMPT));
  assert.match(request.body.messages[0].content, /Context: Current time: Thu Jul 24, 3:15 PM\./);
  assert.equal(request.body.messages[1].content, 'Find the address of the user\'s dentist');
  assert.deepEqual(turn.tools, ['Hermes']);
  assert.equal(turn.backgroundable, 1);
  assert.ok(h.delays.includes(HERMES_TURN_MS), 'the turn deadline grows to the Hermes cap');

  request.listener.onLine(chunk('12 Main'));
  request.listener.onLine(chunk(' St', 'stop'));
  request.listener.onLine('data: [DONE]');
  assert.deepEqual(turn.deltas.slice(-3), ['Checking.\n\n12 Main', 'Checking.\n\n12 Main St', 'Checking.\n\n12 Main St']);
  assert.equal(turn.done.length, 1);
  assert.equal(h.llmCalls.length, 1, 'no second front-desk call restates Hermes');
  assert.equal(h.session.transcript.at(-1).text, 'Checking.\n\n12 Main St');
  const history = h.session.history().messages;
  assert.deepEqual(blockTypes(history), [['user', 'text'], ['assistant', 'text+tool_use'], ['user', 'tool_result'], ['assistant', 'text']]);
  assert.equal(history[2].content[0].tool_use_id, 'tool-hermes_delegate');
  assert.equal(history[2].content[0].content, '12 Main St');
  assert.equal(history[3].content[0].text, '12 Main St');

  h.send('Navigate there');
  const followUp = h.llmCalls[1];
  assert.deepEqual(blockTypes(followUp.options.messages).slice(-1), [['user', 'text']]);
  assert.equal(followUp.options.messages.length, 5);
  callTool(followUp, 'nav_start_navigation', { destination: '12 Main St' });
  await flush();
  assert.equal(h.toolCalls.length, 1);
  assert.equal(h.hermes.length, 1);
});

test('native tools called alongside hermes_delegate run first, and both results are recorded', async () => {
  const h = harness();
  h.send('Navigate home and text Sam I am on my way');
  h.llmCalls[0].options.onDone({ text: '', stopReason: 'tool_use', content: [
    { type: 'tool_use', id: 'a', name: 'hermes_delegate', input: { task: 'Text Sam: on my way' } },
    { type: 'tool_use', id: 'b', name: 'nav_start_navigation', input: { destination: 'home' } },
  ] });
  await flush();
  assert.equal(h.toolCalls.length, 1);
  finishHermes(h.hermes[0], 'Sent.');
  const results = h.session.history().messages[2].content;
  assert.deepEqual(json(results).map(r => [r.tool_use_id, r.content]), [['b', 'Navigating'], ['a', 'Sent.']]);
});

test('cancelling a foreground delegation aborts the Hermes request and leaves no tool exchange behind', async () => {
  const h = harness();
  const turn = h.send('Book a table');
  callTool(h.llmCalls[0], 'hermes_delegate', { task: 'Book a table for two' });
  await flush();
  const request = h.hermes[0];
  request.listener.onLine(chunk('Looking'));
  h.session.cancel();
  assert.equal(request.cancelled, true);
  request.listener.onLine(chunk(' more', 'stop'));
  request.listener.onLine('data: [DONE]');
  assert.equal(turn.done.length, 0);
  assert.equal(turn.deltas.at(-1), 'Looking');
  assert.equal(h.session.isTurnActive(), false);
  assert.ok(!blockTypes(h.session.history().messages).some(([, types]) => types.includes('tool')));

  const next = h.send('Set a timer');
  assert.deepEqual(blockTypes(h.llmCalls[1].options.messages), [['user', 'text'], ['assistant', 'text'], ['user', 'text']]);
  reply(h.llmCalls[1], 'Done.');
  assert.equal(next.done.length, 1);
  assert.equal(h.cards.length, 0);
});

test('a failed foreground delegation is a clean turn error', async () => {
  const h = harness();
  const turn = h.send('Text Sam');
  callTool(h.llmCalls[0], 'hermes_delegate', { task: 'Text Sam' });
  await flush();
  h.hermes[0].listener.onHttpError(500, '{"error":{"message":"boom"}}');
  assert.deepEqual(turn.errors, ['Hermes: HTTP 500 (boom)']);
  assert.equal(h.session.isTurnActive(), false);
  assert.deepEqual(blockTypes(h.session.history().messages), [['user', 'text']]);
  const next = h.send('Hello');
  reply(h.llmCalls[1], 'Hi.');
  assert.equal(next.done.length, 1);
});

test('a delegation without a task is a tool error the model can recover from', async () => {
  const h = harness();
  const turn = h.send('Do the thing');
  callTool(h.llmCalls[0], 'hermes_delegate', {});
  await flush();
  assert.equal(h.hermes.length, 0);
  const results = h.llmCalls[1].options.messages.at(-1).content;
  assert.equal(results[0].is_error, true);
  reply(h.llmCalls[1], 'What should I do?');
  assert.equal(turn.done.length, 1);
});

test('detaching a foreground delegation ends the turn and lets Hermes finish in the background', async () => {
  const h = harness();
  const turn = h.send('Book two tickets to Dune');
  assert.equal(h.session.detachToBackground(), false, 'nothing to detach before Hermes starts');
  callTool(h.llmCalls[0], 'hermes_delegate', { task: 'Book two tickets to Dune tonight' });
  await flush();
  const request = h.hermes[0];
  request.listener.onLine(chunk('Searching'));
  assert.equal(h.session.detachToBackground(), true);
  assert.equal(request.cancelled, false);
  assert.equal(h.session.isTurnActive(), false);
  assert.equal(turn.done.length, 1);
  assert.equal(turn.deltas.at(-1), h.delegation.HERMES_DETACHED_REPLY);
  assert.ok(
    h.delays.filter(ms => ms > 0 && ms <= HERMES_TURN_MS && ms >= HERMES_TURN_MS - 5000).length >= 2,
    'the detached run keeps its remaining Hermes deadline budget',
  );
  assert.deepEqual(blockTypes(h.session.history().messages), [['user', 'text'], ['assistant', 'tool_use'], ['user', 'tool_result'], ['assistant', 'text']]);

  finishHermes(request, ' Booked two seats for 7pm.');
  assert.equal(turn.deltas.at(-1), h.delegation.HERMES_DETACHED_REPLY, 'the closed turn sees nothing more');
  assert.equal(h.cards.length, 1);
  assert.equal(h.cards[0].title, 'Hermes');
  assert.deepEqual(json(h.cards[0].lines), ['Searching Booked two seats for', '7pm.']);
  assert.ok(h.cards[0].expiresAtMs > Date.now());
  assert.equal(h.session.transcript.at(-1).text, 'Searching Booked two seats for 7pm.');
  const history = h.session.history().messages;
  assert.equal(history.at(-2).content, h.prompts.buildHermesBackgroundNote('Book two tickets to Dune tonight'));
  assert.equal(history.at(-1).content, 'Searching Booked two seats for 7pm.');
});

test('a background delegation returns at once; its reply lands after whatever turn is running', async () => {
  const h = harness();
  const turn = h.send('Message the team that I am late');
  callTool(h.llmCalls[0], 'hermes_delegate', { task: 'Tell the team chat I am running late', background: true });
  await flush();
  assert.equal(turn.done.length, 1);
  assert.equal(turn.backgroundable, 0);
  assert.equal(turn.deltas.at(-1), h.delegation.HERMES_BACKGROUND_REPLY);
  assert.equal(h.session.isTurnActive(), false);
  assert.equal(h.hermes.length, 1);
  assert.equal(h.llmCalls.length, 1);

  // A native turn runs while Hermes works, and Hermes finishes in the middle of it.
  const native = h.send('Navigate home');
  callTool(h.llmCalls[1], 'nav_start_navigation', { destination: 'home' });
  await flush();
  finishHermes(h.hermes[0], 'Told the team.');
  assert.equal(h.cards.length, 1);
  assert.ok(!h.session.transcript.some(entry => entry.text === 'Told the team.'), 'held until the turn ends');
  reply(h.llmCalls[2], 'Navigating home.');
  assert.equal(native.done.length, 1);
  assert.deepEqual(json(h.session.transcript.slice(-3)), [
    { role: 'user', text: 'Navigate home' },
    { role: 'assistant', text: 'Navigating home.' },
    { role: 'assistant', text: 'Told the team.' },
  ]);
  assert.deepEqual(blockTypes(h.session.history().messages).slice(-6), [
    ['user', 'text'], ['assistant', 'tool_use'], ['user', 'tool_result'], ['assistant', 'text'], ['user', 'text'], ['assistant', 'text'],
  ]);
});

test('a failed background run posts a failure card and records the error', async () => {
  const h = harness();
  h.send('Book a flight');
  callTool(h.llmCalls[0], 'hermes_delegate', { task: 'Book a flight', background: true });
  await flush();
  h.hermes[0].listener.onHttpError(401, '{}');
  assert.equal(h.cards[0].title, 'Hermes failed');
  assert.equal(h.session.transcript.at(-1).text, 'Hermes: the API server rejected the key');
});

test('a Hermes run that starts while the conversation\'s Hermes session is busy gets its own session', async () => {
  const h = harness();
  h.send('Research flights');
  callTool(h.llmCalls[0], 'hermes_delegate', { task: 'Research flights', background: true });
  await flush();
  h.send('What is on my calendar?');
  callTool(h.llmCalls[1], 'hermes_delegate', { task: 'Read my calendar' });
  await flush();
  const [first, second] = h.hermes.map(request => request.headers['X-Hermes-Session-Id']);
  assert.match(second, new RegExp(`^${first}-bg-\\d+$`));
  finishHermes(h.hermes[0], 'Found three.');
  finishHermes(h.hermes[1], 'Nothing today.');
  h.send('And tomorrow?');
  callTool(h.llmCalls[2], 'hermes_delegate', { task: 'Read tomorrow\'s calendar' });
  await flush();
  assert.equal(h.hermes[2].headers['X-Hermes-Session-Id'], first, 'the session is reused once free');
});

test('the Hermes model itself never gets hermes_delegate, even with delegation configured', () => {
  const h = harness({ provider: 'hermes' });
  h.send('Remember kiwi');
  assert.equal(h.llmCalls.length, 0);
  assert.equal(h.hermes.length, 1);
  assert.deepEqual(h.hermes[0].body.messages.map(m => m.content), [h.prompts.HERMES_SYSTEM_PROMPT, 'Remember kiwi']);
  assert.equal(h.hermes[0].body.tools, undefined);
});

test('direct Hermes detaches its existing stream once and keeps follow-ups and approval results separate', () => {
  const h = harness({ provider: 'hermes', delegation: false });
  const turn = h.send('Prepare a draft');
  const stream = h.hermes[0];
  const sessionId = stream.headers['X-Hermes-Session-Id'];
  stream.listener.onLine(chunk('Drafting'));
  assert.equal(turn.backgroundable, 1);
  assert.equal(h.session.canDetachToBackground(), true);
  assert.equal(h.session.detachToBackground(), true);
  assert.equal(h.session.detachToBackground(), false);
  assert.equal(h.session.canDetachToBackground(), false);
  assert.equal(h.hermes.length, 1);
  assert.equal(stream.cancelled, false);
  assert.equal(turn.done.length, 1);
  assert.equal(turn.deltas.at(-1), h.delegation.HERMES_DETACHED_REPLY);
  const [task] = h.taskStore.list();
  assert.equal(task.conversationId, 'conversation');
  assert.equal(task.hermesSessionId, sessionId);
  assert.equal(task.status, 'running');
  assert.equal(task.source, 'hermes-detached');
  h.send('Another question');
  assert.notEqual(h.hermes[1].headers['X-Hermes-Session-Id'], sessionId);
  const card = { kind: 'card', title: '**Review**', draftId: 'd', lines: ['`Hi`'], actions: [{ id: 'send', label: 'Send' }] };
  finishHermes(stream, '\n```faceclaw-ui\n' + JSON.stringify(card) + '\n```');
  assert.equal(h.taskStore.pendingApprovalCount(), 1);
  assert.equal(task.surface.draftId, 'd');
  assert.equal(h.cards[0].title, 'Approval ready');
  assert.doesNotMatch(h.cards[0].lines.join(' '), /[*`]|faceclaw-ui/);
  assert.equal(h.session.transcript.at(-1).text, '');
  finishHermes(h.hermes[1], 'Another answer');
  assert.equal(h.session.transcript.at(-2).text, 'Another answer');
  assert.match(h.session.transcript.at(-1).text, /Review/);
  assert.doesNotMatch(JSON.stringify(h.session.history()), /faceclaw-ui|tool_result/);
});

test('direct Hermes cancellation from Activity aborts the stream and drops late events', () => {
  const h = harness({ provider: 'hermes', delegation: false });
  h.send('Research');
  h.session.detachToBackground();
  const [task] = h.taskStore.list();
  h.taskStore.cancelTask(task.id);
  assert.equal(h.hermes[0].cancelled, true);
  finishHermes(h.hermes[0], 'Late');
  assert.equal(task.status, 'cancelled');
  assert.equal(h.cards.length, 0);
  assert.equal(h.session.transcript.length, 2);
});

test('card lines wrap words and end in an ellipsis when cut', () => {
  const { delegation } = harness();
  assert.deepEqual(json(delegation.wrapCardLines('  Short\nreply ')), ['Short reply']);
  const lines = delegation.wrapCardLines('word '.repeat(40));
  assert.equal(lines.length, 3);
  assert.ok(lines.every(line => line.length <= 35));
  assert.ok(lines[2].endsWith('…'));
});

test('the delegation addendum keeps the prompt byte-stable on or off', () => {
  const { prompts } = harness();
  assert.equal(prompts.assistantSystemPromptBase(false), prompts.ASSISTANT_SYSTEM_PROMPT_BASE);
  assert.equal(prompts.assistantSystemPromptBase(true), prompts.assistantSystemPromptBase(true));
  assert.equal(prompts.HERMES_DELEGATION_PROMPT_ADDENDUM.split('. ').length, 2);
});

test('delegation resolves only for a non-Hermes model with delegation on and a usable URL', () => {
  const models = loader({ global: { isIOS: false } }, {
    '../native/local-llm': { isLocalModelReady: () => false, isLocalModelSupported: () => true, LOCAL_MODEL: { id: 'q', label: 'Q' } },
    './sse': {},
  })('app/assistant/models.ts');
  const sonnet = { provider: 'anthropic' };
  assert.deepEqual(json(models.resolveHermesDelegation(sonnet, true, ' http://h:8642 ', ' k ')), { baseUrl: 'http://h:8642', apiKey: 'k' });
  assert.equal(models.resolveHermesDelegation(sonnet, false, 'http://h:8642', 'k'), null);
  assert.equal(models.resolveHermesDelegation(sonnet, true, 'h:8642', 'k'), null);
  assert.equal(models.resolveHermesDelegation({ provider: 'hermes' }, true, 'http://h:8642', 'k'), null);
});

test('the overlay offers a click to background only while a delegation can be detached', () => {
  const painted = [];
  const { AssistantLayer } = loader({}, {
    '../gestures': { GESTURE_CLICK: '●', GESTURE_DOUBLE_CLICK: '●●', gestureHints: pairs => pairs.map(([g, a]) => `${g} ${a}`).join('   ') },
    '../layers': {},
    './input-dialog': { createInputDialogMenu: () => ({ select() {} }), paintInputDialog: (_image, options) => painted.push(options) },
    './notice-view': { paintListening: (_image, options) => painted.push(options) },
  })('app/ui/shell/assistant.ts');
  let backgrounded = 0, cancelled = 0;
  const layer = new AssistantLayer({ requestRender() {} }, {
    onFollowUp() {}, onClose() {}, onCancel: () => { cancelled++; }, onBackground: () => { backgrounded++; },
  });
  const hint = () => { layer.paint({}, () => ({})); return painted.at(-1).hint; };
  assert.equal(hint(), '●● cancel');
  layer.handleInput({ type: 'click' }, {});
  assert.equal(backgrounded, 0);
  layer.setCanBackground(true);
  assert.equal(hint(), '● background   ●● cancel');
  layer.handleInput({ type: 'click' }, {});
  assert.equal(backgrounded, 1);
  assert.equal(hint(), '●● cancel');
  layer.setCanBackground(true);
  layer.onTurnDone();
  layer.startTurn();
  assert.equal(hint(), '●● cancel', 'a new turn starts without the option');
  layer.handleInput({ type: 'double-click' }, {});
  assert.equal(cancelled, 1);
});
