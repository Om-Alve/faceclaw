const test = require('node:test');
const assert = require('node:assert/strict');
const { loader } = require('./helpers/load-typescript.cjs');

/** Local-time helper: 2026-09-02 is a Wednesday. */
function localTime(dayOfSeptember, hour, minute, second = 0) {
  return new Date(2026, 8, dayOfSeptember, hour, minute, second, 0).getTime();
}

function createHarness(initialNowMs, initialPersisted = '') {
  let nowMs = initialNowMs;
  let persisted = initialPersisted;
  const scheduled = [];
  const cancelled = [];
  const phoneRings = [];
  const onRings = [];

  const load = loader(
    {
      setTimeout: () => 1,
      clearTimeout: () => {},
      setInterval: () => 2,
      clearInterval: () => {},
    },
    {
      '../../ui/dashboard-settings': {
        ConfigSettingBoolean: class {
          constructor(cfg) { this.value = cfg.defaultValue; }
          get() { return this.value; }
        },
        ConfigSettingEnum: class {
          constructor(cfg) { this.value = cfg.defaultValue; }
          get() { return this.value; }
        },
        timeFormatSetting: { get: () => '24h' },
      },
      '../../native/settings-store': {
        getStringSetting: (_key, fallback) => persisted || fallback,
        setStringSetting: (_key, value) => { persisted = value; },
      },
      '../../native/alarms': {
        schedulePhoneAlarm: (id, triggerAtMs, title, text, kind, snooze) => {
          scheduled.push({ id, triggerAtMs, title, text, kind, snooze });
        },
        cancelPhoneAlarm: (id) => { cancelled.push(id); },
        ringPhoneAlarm: (id, title, text, kind, snooze) => {
          phoneRings.push({ id, title, text, kind, snooze });
        },
        acknowledgePhoneAlarm: () => {},
        phoneAlarmDeliveredToGlasses: () => {},
        setPhoneAlarmGlassesStatus: () => {},
        onPhoneAlarmAction: () => () => {},
        drainPhoneAlarmJournal: () => [],
        checkPhoneAlarmReliability: () => [],
        openPhoneAlarmReliabilityFix: () => {},
      },
      '../../g2/glasses-presence': {
        getGlassesPresence: () => ({ connected: true, worn: true, charging: false }),
        glassesCanCarryAlert: () => true,
        onGlassesPresenceChanged: () => () => {},
      },
      '../../ui/sound-effects': {
        buildSoundSequencePayload: () => new Uint8Array(),
        findSoundEffect: () => null,
        effectPhrases: () => [],
      },
    },
  );

  const model = load('app/apps/timer/timer-model.ts');
  const { TimerEngine } = load('app/apps/timer/timer-engine.ts');
  const engine = new TimerEngine(() => nowMs);
  engine.boot({
    playBuzzer: () => {},
    onRing: (item) => onRings.push(item),
  });

  return {
    model,
    engine,
    scheduled,
    cancelled,
    phoneRings,
    onRings,
    getNow: () => nowMs,
    setNow: (ms) => { nowMs = ms; },
    getPersisted: () => persisted,
  };
}

test('Issue 7: alarm created within 5 min after its time does not ring today and schedules tomorrow on phone and engine', () => {
  const wed0703 = localTime(2, 7, 3);
  const thu0700 = localTime(3, 7, 0);
  const h = createHarness(wed0703);

  const alarm = h.engine.addAlarm(7, 0, 0, 'wake');
  assert.equal(alarm.ringingSinceMs, null, 'must not ring immediately');
  assert.equal(alarm.enabled, true, 'one-off alarm must stay enabled for tomorrow');
  assert.equal(h.onRings.length, 0);
  assert.equal(h.phoneRings.length, 0);
  assert.equal(h.model.alarmNextRingMs(alarm, wed0703), thu0700);
  assert.equal(h.scheduled.at(-1)?.triggerAtMs, thu0700, 'native phone alarm must be scheduled for tomorrow 07:00');

  // Re-checking a minute later (still inside 5 min of today 07:00) still does not ring.
  h.setNow(localTime(2, 7, 4));
  h.engine.check();
  assert.equal(h.onRings.length, 0);

  // At tomorrow 07:00 it rings normally.
  h.setNow(thu0700);
  h.engine.check();
  assert.equal(h.onRings.length, 1);
  assert.equal(alarm.ringingSinceMs, thu0700);
});

test('Issue 7: re-timing, re-enabling, and changing repeat days within 5 min after alarm time never fire retroactively', () => {
  const wed0703 = localTime(2, 7, 3);
  const thu0700 = localTime(3, 7, 0);
  const nextWed0700 = localTime(9, 7, 0);
  const h = createHarness(localTime(2, 6, 0));

  // Create an alarm for 08:00, then at 07:03 re-time it to 07:00.
  const a1 = h.engine.addAlarm(8, 0, 0);
  h.setNow(wed0703);
  h.scheduled.length = 0;
  h.engine.setAlarmTime(a1.id, 7, 0);
  assert.equal(h.onRings.length, 0, 're-timed alarm must not ring immediately');
  assert.equal(h.scheduled.at(-1)?.triggerAtMs, thu0700);

  // Create a 07:00 alarm at 06:00, disable it, then re-enable at 07:03.
  h.setNow(localTime(2, 6, 0));
  const a2 = h.engine.addAlarm(7, 0, 0);
  h.engine.setAlarmEnabled(a2.id, false);
  h.setNow(wed0703);
  h.scheduled.length = 0;
  h.engine.setAlarmEnabled(a2.id, true);
  assert.equal(h.onRings.length, 0, 're-enabled alarm must not ring immediately');
  assert.equal(h.scheduled.at(-1)?.triggerAtMs, thu0700);

  // Create a Thursday-only 07:00 alarm, then at Wed 07:03 change days to Wednesday-only.
  h.setNow(localTime(2, 6, 0));
  const a3 = h.engine.addAlarm(7, 0, h.model.DAY_BITS[3]); // Thu
  h.setNow(wed0703);
  h.scheduled.length = 0;
  h.engine.setAlarmDays(a3.id, h.model.DAY_BITS[2]); // Wed
  assert.equal(h.onRings.length, 0, 'alarm with newly added today must not ring retroactively');
  assert.equal(h.scheduled.at(-1)?.triggerAtMs, nextWed0700);
});

test('Issue 7: midnight boundary repeating alarm set within 5 min after 00:00 schedules next week rather than cancelling', () => {
  const wed0002 = localTime(2, 0, 2);
  const nextWed0000 = localTime(9, 0, 0);
  const h = createHarness(wed0002);

  const alarm = h.engine.addAlarm(0, 0, h.model.DAY_BITS[2]); // Wednesdays only
  assert.equal(h.onRings.length, 0);
  assert.equal(h.cancelled.includes(alarm.id), false, 'must not cancel phone alarm due to dayOffset overflow');
  assert.equal(h.scheduled.at(-1)?.triggerAtMs, nextWed0000);
});

test('Issue 7: sleeping-phone grace window still rings genuinely missed alarms, and legacy state without armedAtMs loads cleanly', () => {
  const wed0650 = localTime(2, 6, 50);
  const wed0703 = localTime(2, 7, 3);

  // Alarm created at 06:50 for 07:00; phone sleeps and checks at 07:03 (within 5 min grace).
  const h1 = createHarness(wed0650);
  const alarm = h1.engine.addAlarm(7, 0, 0);
  assert.equal(h1.scheduled.at(-1)?.triggerAtMs, localTime(2, 7, 0));

  // Reboot at 07:03 with persisted state -> must ring and must not cancel the ringing phone alarm.
  const h2 = createHarness(wed0703, h1.getPersisted());
  assert.equal(h2.onRings.length, 1, 'missed alarm within grace window must still ring');
  assert.equal(h2.phoneRings.length, 1);
  assert.equal(h2.cancelled.includes(alarm.id), false, 'boot must not cancel the alarm it just started ringing');

  // Legacy persisted state (no armedAtMs field) loads cleanly and honours grace window.
  const legacyJson = JSON.stringify({
    timers: [],
    stopwatch: { accumulatedMs: 0, runningSinceMs: null, lapsMs: [] },
    alarms: [{
      id: 42,
      hour: 7,
      minute: 0,
      days: 0,
      label: 'legacy',
      enabled: true,
      snoozedUntilMs: null,
      ringingSinceMs: null,
      lastFiredAtMs: null,
    }],
    recentDurationsMs: [],
  });
  const h3 = createHarness(wed0703, legacyJson);
  assert.equal(h3.engine.state.alarms.length, 1);
  assert.equal(h3.engine.state.alarms[0].armedAtMs, null);
  assert.equal(h3.onRings.length, 1, 'legacy missed alarm within grace still rings');
});

test('Issue 7: persisted alarm set at 07:03 for 07:00 does not spuriously ring on restart at 07:04', () => {
  const wed0703 = localTime(2, 7, 3);
  const wed0704 = localTime(2, 7, 4);
  const thu0700 = localTime(3, 7, 0);

  const h1 = createHarness(wed0703);
  h1.engine.addAlarm(7, 0, 0);
  assert.equal(h1.onRings.length, 0);

  const h2 = createHarness(wed0704, h1.getPersisted());
  assert.equal(h2.onRings.length, 0, 'restarting within 5 min of 07:00 must remember armedAtMs');
  assert.equal(h2.scheduled.at(-1)?.triggerAtMs, thu0700);
});
