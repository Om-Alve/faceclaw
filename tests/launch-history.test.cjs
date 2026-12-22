const test = require('node:test');
const assert = require('node:assert/strict');
const { loader } = require('./helpers/load-typescript.cjs');
const { addLaunch, likelyApps, likeliestInMiddle, parseLaunchHistory } = loader({ Date })('app/apps/launcher/launch-history.ts');

const DAY_MS = 24 * 60 * 60 * 1000;
const NOON = new Date(2026, 11, 22, 12).getTime();
const EVENING = new Date(2026, 11, 22, 21).getTime();
const list = (value) => Array.from(value);

test('likely apps weigh recency and time of day, fall back to a starting set, and skip apps that are gone', () => {
  const available = ['music', 'calendar', 'timer', 'terminal', 'weather', 'settings', 'blocks'];
  assert.deepEqual(list(likelyApps([], available, 3, NOON)), ['music', 'calendar', 'timer']);
  let history = [];
  for (let day = 1; day <= 3; day++) {
    history = addLaunch(history, 'terminal', NOON - day * DAY_MS);
    history = addLaunch(history, 'blocks', EVENING - day * DAY_MS);
    history = addLaunch(history, 'uninstalled', NOON - day * DAY_MS);
  }
  assert.equal(likelyApps(history, available, 5, NOON)[0], 'terminal');
  assert.equal(likelyApps(history, available, 5, EVENING)[0], 'blocks');
  assert.ok(!likelyApps(history, available, 5, NOON).includes('uninstalled'));
  const old = [...Array(4)].map(() => ({ appId: 'weather', atMs: NOON - 60 * DAY_MS }));
  assert.equal(likelyApps([...old, { appId: 'timer', atMs: NOON - DAY_MS }], available, 2, NOON)[0], 'timer');
});

test('the likeliest app is the cell a tap on the row selects', () => {
  const row = list(likeliestInMiddle([1, 2, 3, 4, 5]));
  assert.equal(row[Math.floor(row.length / 2)], 1);
  assert.deepEqual([...row].sort(), [1, 2, 3, 4, 5]);
});

test('launch history survives bad data and stays bounded', () => {
  for (const bad of ['', 'nope', '{}', '[1,null,{"appId":3}]']) assert.deepEqual(list(parseLaunchHistory(bad)), []);
  let history = [];
  for (let i = 0; i < 500; i++) history = addLaunch(history, 'a', i);
  assert.equal(history.length, 200);
  assert.equal(history.at(-1).atMs, 499);
});

test('"open <app>" runs without a model only for an exact app name', async () => {
  const { matchLocalFastPath, runLocalFastPath } = loader({})('app/assistant/local-fast-path.ts');
  const calls = [];
  const registry = { listTools: () => [{ name: 'apps.launch' }],
    callTool: async (name, args) => { calls.push([name, args.app_id]); return { ok: true, content: 'Opened.' }; } };
  const host = { apps: () => [{ appId: 'music', title: 'Music' }, { appId: 'evenhub', title: 'EvenHub' }, { appId: 'ai-chat', title: 'AI Chat' }] };
  const say = async (text) => { const match = matchLocalFastPath(text); return match ? runLocalFastPath(match, registry, host) : null; };
  for (const text of ['Hey Even, open music.', 'launch the music app', 'open even hub', 'Open AI chat']) {
    const outcome = await say(text);
    assert.equal(outcome.handled, true, text);
    assert.equal(outcome.result.domain, 'app');
  }
  assert.deepEqual(calls.map(([, id]) => id), ['music', 'music', 'evenhub', 'ai-chat']);
  assert.equal((await say('open the garage door')).handled, false, 'not an app: the model gets it');
  assert.equal(await say('open music and text Sarah'), null);
  assert.equal(matchLocalFastPath('open activity').domain, 'activity');
  assert.equal(calls.length, 4);
});

test("the phone's Now card puts what needs the wearer first", () => {
  const { BackgroundTaskStore } = loader({ Date })('app/assistant/background-tasks.ts');
  const { summarizeNow } = loader({ Date })('app/phone-ui/assistant-activity-model.ts');
  const store = new BackgroundTaskStore();
  assert.equal(summarizeNow(store).title, 'Nothing needs you');
  assert.ok(summarizeNow(store).idleHint);
  const add = (task, status) => store.createTask({ task, status, source: 'hermes-delegate', conversationId: 'c', hermesSessionId: 's', background: true });
  const run = add('Research hotels', 'running');
  store.setLiveStep(run.id, 'Reading reviews');
  add('Watch fares', 'running');
  add('Send the note', 'awaiting_confirmation');
  store.markCompleted(add('Summarise lease', 'running').id, 'Done');
  const now = summarizeNow(store);
  assert.equal(now.title, '1 needs you · 2 running · 1 finished · 1 more in Activity');
  assert.equal(now.idleHint, '');
  assert.deepEqual([now.rows[0].title, now.rows[0].meta], ['Send the note', 'Needs you']);
  assert.ok(now.rows.some((row) => row.meta === 'Reading reviews'));
  assert.equal(now.rows.length, 3);
});
