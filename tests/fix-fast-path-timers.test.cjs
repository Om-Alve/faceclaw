const test = require('node:test');
const assert = require('node:assert/strict');
const { loader } = require('./helpers/load-typescript.cjs');

const { matchLocalFastPath, runLocalFastPath } = loader({})('app/assistant/local-fast-path.ts');

async function resolveTimerArgs(utterance) {
  const match = matchLocalFastPath(utterance);
  if (!match) return null;
  assert.equal(match.domain, 'timer', `expected timer domain for "${utterance}"`);
  let called = null;
  const registry = {
    listTools: () => [{ name: 'timer.set', description: '', inputSchema: {} }],
    callTool: async (name, args) => {
      called = { name, args: JSON.parse(JSON.stringify(args)) };
      return { ok: true, content: 'ok' };
    },
  };
  const outcome = await runLocalFastPath(match, registry, {});
  assert.equal(outcome.handled, true, `expected handled=true for "${utterance}"`);
  assert.equal(called.name, 'timer.set', `expected timer.set for "${utterance}"`);
  return called.args;
}

test('Issue 1: voice timer fast path parses durations, halves, implied sub-units, and real labels accurately', async () => {
  const cases = [
    // Issue 1 listed phrasings
    ['set a timer for an hour and a half', { hours: 1, minutes: 30, seconds: 0 }],
    ['set a timer for a minute and a half', { hours: 0, minutes: 1, seconds: 30 }],
    ['set a timer for 2 hours 30', { hours: 2, minutes: 30, seconds: 0 }],
    ['set a timer for 5 minutes 30', { hours: 0, minutes: 5, seconds: 30 }],
    ['set a timer for one hour thirty', { hours: 1, minutes: 30, seconds: 0 }],

    // Halves and mixed durations
    ['set a timer for half an hour', { hours: 0, minutes: 30, seconds: 0 }],
    ['half an hour timer', { hours: 0, minutes: 30, seconds: 0 }],
    ['set a half hour timer', { hours: 0, minutes: 30, seconds: 0 }],
    ['set a timer for half a minute', { hours: 0, minutes: 0, seconds: 30 }],
    ['set a timer for an hour and 15 minutes', { hours: 1, minutes: 15, seconds: 0 }],
    ['an hour and 15 minute timer', { hours: 1, minutes: 15, seconds: 0 }],
    ['set a timer for 2 and a half hours', { hours: 2, minutes: 30, seconds: 0 }],
    ['set a timer for two and a half hours', { hours: 2, minutes: 30, seconds: 0 }],
    ['set a 2 and a half hour timer', { hours: 2, minutes: 30, seconds: 0 }],
    ['set a timer for one and a half minutes', { hours: 0, minutes: 1, seconds: 30 }],
    ['set an hour and a half timer', { hours: 1, minutes: 30, seconds: 0 }],
    ['set a minute and a half timer', { hours: 0, minutes: 1, seconds: 30 }],
    ['set a timer for an hour and forty five minutes', { hours: 1, minutes: 45, seconds: 0 }],
    ['set a timer for one hour twenty-five', { hours: 1, minutes: 25, seconds: 0 }],
    ['set a timer for 2 hours and 30', { hours: 2, minutes: 30, seconds: 0 }],
    ['set a timer for 5 minutes and 30', { hours: 0, minutes: 5, seconds: 30 }],
    ['set a timer for 1 hour 5 minutes 30', { hours: 1, minutes: 5, seconds: 30 }],

    // Plain durations
    ['set a timer for 5 minutes', { hours: 0, minutes: 5, seconds: 0 }],
    ['timer 2m 30s', { hours: 0, minutes: 2, seconds: 30 }],
    ['10 second timer', { hours: 0, minutes: 0, seconds: 10 }],
    ['set a timer for 1 hour 20 minutes 15 seconds', { hours: 1, minutes: 20, seconds: 15 }],
    ['set a timer for 90 seconds', { hours: 0, minutes: 0, seconds: 90 }],
    ['set a timer for 1.5 hours', { hours: 1, minutes: 30, seconds: 0 }],
    ['set an hour timer', { hours: 1, minutes: 0, seconds: 0 }],
    ['set a minute timer', { hours: 0, minutes: 1, seconds: 0 }],

    // Real labels
    ['set a timer for 10 minutes for pasta', { hours: 0, minutes: 10, seconds: 0, label: 'pasta' }],
    ['set a timer for 5 minutes pasta', { hours: 0, minutes: 5, seconds: 0, label: 'pasta' }],
    ['set a 5 minute pasta timer', { hours: 0, minutes: 5, seconds: 0, label: 'pasta' }],
    ['set a 10 minute timer for tea', { hours: 0, minutes: 10, seconds: 0, label: 'tea' }],
    ['set a timer for 2 hours 30 for laundry', { hours: 2, minutes: 30, seconds: 0, label: 'laundry' }],
    ['set a timer for an hour and a half called roast', { hours: 1, minutes: 30, seconds: 0, label: 'roast' }],
    ['set a timer for 15 minutes named garlic bread', { hours: 0, minutes: 15, seconds: 0, label: 'garlic bread' }],
    ['set a timer for 5 minutes for a nap', { hours: 0, minutes: 5, seconds: 0, label: 'a nap' }],
    ['set a timer for 2 and a half hours for roast', { hours: 2, minutes: 30, seconds: 0, label: 'roast' }],
  ];

  for (const [utterance, expected] of cases) {
    const actual = await resolveTimerArgs(utterance);
    assert.deepEqual(actual, expected, `utterance: "${utterance}"`);
  }
});

test('Issue 1: voice timer fast path rejects time-word, numeric, and nonsense tails so the assistant handles them', () => {
  const rejected = [
    'set a timer for 5 minutes tomorrow',
    'set a 5 minute timer for tomorrow',
    'set a timer for 5 minutes at 3pm',
    'set a timer for 5 minutes from now',
    'set a timer for 5 minutes ago',
    'set a timer for 5 minutes later',
    'set a timer for 5 minutes tonight',
    'set a timer for 5 minutes today',
    'set a timer for 5 minutes every day',
    'set a timer for 5 minutes on monday',
    'set a timer for 5 minutes in the morning',
    'set a timer for 5 minutes and a quarter',
    'set a timer for 5 minutes and a third',
    'set a timer for 5 minutes and something',
    'set a timer for 5 minutes plus 2',
    'set a timer for 5 minutes or 10',
    'set a timer for 5 minutes 75',
    'set a timer for 2 hours 60',
    'set a timer for 5 seconds 30',
    'set a timer for 2 hours 30 15',
    'set a timer for 5 seconds and a half',
    'set a timer for 1 hour and a half seconds',
    'set a timer for 5 minutes a day',
    'set a timer for 5 minutes a',
    'set a timer for 5 minutes 3pm',
    'set a timer for 5 minutes ish',
    'set a timer for 5 minutes maybe',
    'set a timer for 5 minutes 10 minutes',
    'set a timer for 5 minutes for 2',
    'set a timer for 5 minutes please',
    'set a timer for 5 minutes blarg foo bar baz qux',
  ];

  for (const utterance of rejected) {
    assert.equal(matchLocalFastPath(utterance), null, `should return null for "${utterance}"`);
  }
});

test('Issue 31: Play / Pause quick actions and play/pause utterances toggle playback instead of forcing paused', async () => {
  const calls = [];
  const registry = {
    listTools: () => [
      { name: 'media.now_playing', description: '', inputSchema: {} },
      { name: 'media.play_pause', description: '', inputSchema: {} },
      { name: 'media.next', description: '', inputSchema: {} },
    ],
    callTool: async (name, args) => {
      calls.push({ name, args: JSON.parse(JSON.stringify(args)) });
      return { ok: true, content: 'ok' };
    },
  };
  const host = {
    previousTrack: async () => ({ ok: true, content: 'Previous track.' }),
  };

  // Every music response offering a "Play / Pause" quick action must trigger a toggle (no target).
  for (const sourceUtterance of ["what's playing", 'next track', 'previous track']) {
    const first = await runLocalFastPath(matchLocalFastPath(sourceUtterance), registry, host);
    assert.equal(first.handled, true, sourceUtterance);
    const toggleAction = first.result.quickActions.find(a => a.id === 'music-toggle');
    assert.ok(toggleAction, `missing music-toggle quick action for "${sourceUtterance}"`);
    assert.equal(toggleAction.label, 'Play / Pause');

    const toggleMatch = matchLocalFastPath(toggleAction.utterance);
    assert.ok(toggleMatch, `quick action utterance should match fast path: "${toggleAction.utterance}"`);
    calls.length = 0;
    const toggleRes = await runLocalFastPath(toggleMatch, registry, host);
    assert.equal(toggleRes.handled, true);
    assert.deepEqual(calls, [{ name: 'media.play_pause', args: {} }], `from "${sourceUtterance}" -> "${toggleAction.utterance}"`);
  }

  // Explicit toggle phrasings must omit target; explicit pause/play must keep target.
  for (const togglePhrase of ['play / pause', 'play/pause', 'play pause', 'toggle music', 'toggle playback']) {
    calls.length = 0;
    const res = await runLocalFastPath(matchLocalFastPath(togglePhrase), registry, host);
    assert.equal(res.handled, true, togglePhrase);
    assert.deepEqual(calls, [{ name: 'media.play_pause', args: {} }], togglePhrase);
  }

  calls.length = 0;
  await runLocalFastPath(matchLocalFastPath('pause music'), registry, host);
  assert.deepEqual(calls, [{ name: 'media.play_pause', args: { target: 'paused' } }]);

  calls.length = 0;
  await runLocalFastPath(matchLocalFastPath('resume music'), registry, host);
  assert.deepEqual(calls, [{ name: 'media.play_pause', args: { target: 'playing' } }]);
});
