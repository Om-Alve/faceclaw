import { NON_WORD_RUN } from "../util/unicode-class";
import type { ToolRegistry, ToolResult } from "./tool-registry";

/**
 * High-confidence local native fast path for common on-glasses commands:
 * timers/alarms/stopwatch, display brightness, music/media transport,
 * navigation, background activity checks, and opening an app by name.
 *
 * Design principles:
 * - Zero model calls when matched: runs in milliseconds on-phone.
 * - Conservative matching with explicit ambiguity guards: compound requests
 *   ("set a timer and text Sarah"), pronoun/context references ("navigate
 *   there", "navigate to my dentist"), and questions ("how long should I
 *   set a timer for pasta?") return null so they fall through to the model.
 * - Honest capability checks: if a native capability (e.g. brightness host,
 *   Spotify, previous-track media bridge, or a registry tool) is unavailable,
 *   it either reports that directly or falls back cleanly.
 */

export type FastPathDomain = "timer" | "brightness" | "music" | "navigation" | "activity" | "app";

export type FastPathQuickActionHint =
  | { kind: "utterance"; id: string; label: string; utterance: string }
  | { kind: "open-activity"; id: string; label: string };

export type FastPathHost = {
  /** Read current brightness: "auto" or numeric percent (2..100). */
  getBrightness?: () => "auto" | number;
  /** Set brightness to "auto" or numeric percent; returns applied display label (e.g. "60%" or "Auto"). */
  setBrightness?: (value: "auto" | number) => { ok: boolean; label?: string; detail?: string; error?: string };
  /** The apps that can be opened, for "open <app>". */
  apps?: () => ReadonlyArray<{ appId: string; title: string }>;
  /** Skip to previous media track when supported by the active session. */
  previousTrack?: () => Promise<ToolResult>;
  /** Open the glasses Activity view (or summarize active background tasks). */
  openActivity?: () => { ok: boolean; content: string };
  /** Summarize active background tasks without opening a separate layer. */
  summarizeActivity?: () => string;
  /** Cancel the active running background task if unambiguous. */
  cancelRunningTask?: () => { ok: boolean; content: string };
};

export type FastPathExecutionResult = {
  domain: FastPathDomain;
  immediateStatus: string;
  ok: boolean;
  reply: string;
  elapsedMs: number;
  quickActions?: FastPathQuickActionHint[];
};

export type FastPathMatch = {
  domain: FastPathDomain;
  immediateStatus: string;
  execute: (registry: ToolRegistry, host: FastPathHost) => Promise<{
    ok: boolean;
    reply: string;
    fallbackToModel?: boolean;
    quickActions?: FastPathQuickActionHint[];
  }>;
};

/** Reject sentences that look multi-step, conditional, or conversational questions. */
const COMPOUND_CLAUSE_RE =
  /\b(?:and\s+(?:also\s+)?(?:text|email|message|send|call|book|order|check|remind|play|pause|navigate|set|dim|brighten|turn|open|tell|ask)|then\s+\w+|after\s+that|also\s+\w+|unless|before\s+you|instead\s+of)\b/i;

const QUESTION_ADVISORY_RE =
  /^(?:should\s+i|could\s+you\s+explain|why\s+|how\s+(?:do\s+i|long\s+should|much\s+should|bright\s+should)|can\s+you\s+explain|what\s+should\s+i)\b/i;

const WORD_NUMBERS: Record<string, number> = {
  a: 1,
  an: 1,
  one: 1,
  two: 2,
  three: 3,
  four: 4,
  five: 5,
  six: 6,
  seven: 7,
  eight: 8,
  nine: 9,
  ten: 10,
  eleven: 11,
  twelve: 12,
  thirteen: 13,
  fourteen: 14,
  fifteen: 15,
  sixteen: 16,
  seventeen: 17,
  eighteen: 18,
  nineteen: 19,
  twenty: 20,
  thirty: 30,
  forty: 40,
  fortyfive: 45,
  fifty: 50,
  sixty: 60,
  seventy: 70,
  eighty: 80,
  ninety: 90,
};

const TENS_WORD_NUMBERS: Record<string, number> = {
  twenty: 20,
  thirty: 30,
  forty: 40,
  fifty: 50,
  sixty: 60,
  seventy: 70,
  eighty: 80,
  ninety: 90,
};

const ONES_WORD_NUMBERS: Record<string, number> = {
  one: 1,
  two: 2,
  three: 3,
  four: 4,
  five: 5,
  six: 6,
  seven: 7,
  eight: 8,
  nine: 9,
};

const MINUTES_PER_HOUR = 60;
const SECONDS_PER_MINUTE = 60;
const HALF_HOUR_MINUTES = MINUTES_PER_HOUR / 2;
const HALF_MINUTE_SECONDS = SECONDS_PER_MINUTE / 2;
const MAX_TIMER_LABEL_WORDS = 4;
const MIN_TIMER_LABEL_LENGTH = 2;
const FRACTION_EPSILON = 1e-6;

/** Words that signal a time expression, numeric modifier, or connector rather than a timer label. */
const NON_LABEL_WORDS = new Set([
  // Time units
  "second", "seconds", "sec", "secs", "s",
  "minute", "minutes", "min", "mins", "m",
  "hour", "hours", "hr", "hrs", "h",
  "day", "days", "week", "weeks", "month", "months", "year", "years",
  "ms", "millisecond", "milliseconds", "moment", "moments",
  // Relative times, schedules, and clock words
  "now", "today", "tomorrow", "tonight", "yesterday",
  "morning", "afternoon", "evening", "night", "midnight", "noon", "midday", "dawn", "dusk",
  "am", "pm", "oclock", "clock", "time",
  "early", "late", "later", "earlier", "soon", "sooner", "ago",
  "daily", "weekly", "hourly", "monthly", "yearly",
  "weekday", "weekdays", "weekend", "weekends", "everyday", "forever", "always",
  // Days of the week
  "monday", "tuesday", "wednesday", "thursday", "friday", "saturday", "sunday",
  "mon", "tue", "tues", "wed", "thu", "thur", "thurs", "fri", "sat", "sun",
  // Months
  "january", "february", "march", "april", "may", "june",
  "july", "august", "september", "october", "november", "december",
  "jan", "feb", "mar", "apr", "jun", "jul", "aug", "sep", "sept", "oct", "nov", "dec",
  // Quantities, fractions, and ordinals
  "zero", "oh", "half", "halves", "quarter", "quarters", "third", "thirds", "fourth", "fourths",
  "hundred", "thousand", "dozen", "couple", "few", "several", "both",
  "once", "twice", "first", "fifth", "next", "last", "previous", "following", "other", "another",
  // Connectors, modifiers, and timer/alarm keywords
  "and", "or", "but", "plus", "minus", "with", "without", "except", "than", "then",
  "until", "till", "before", "after", "from", "since", "by", "at", "on", "in",
  "around", "about", "roughly", "approx", "approximately", "almost", "nearly",
  "over", "under", "more", "less", "extra", "every", "each", "per",
  "starting", "ending", "beginning", "repeating", "repeat", "recurring",
  "when", "while", "if", "as", "to", "of", "into", "onto", "up", "down", "off", "out",
  "hence", "left", "remaining", "ish", "maybe", "please",
  "for", "called", "named", "labeled",
  "alarm", "timer", "timers", "stopwatch", "reminder", "remind", "snooze", "wake",
]);

const TRAILING_LABEL_STOPWORDS = new Set([
  "a", "an", "the", "my", "your", "his", "her", "its", "this", "that", "it", "me", "us", "them",
]);

/** Brightness step used for relative voice commands ("brighter" / "dimmer"). */
const BRIGHTNESS_RELATIVE_STEP = 20;
const BRIGHTNESS_DEFAULT_FROM_AUTO = 50;
const BRIGHTNESS_MIN_LEVEL = 2;
const BRIGHTNESS_MAX_LEVEL = 100;

/**
 * Parse `utterance` into a high-confidence local fast-path match, or null when
 * ambiguous / unsupported so the turn proceeds to the assistant model.
 */
export function matchLocalFastPath(utterance: string): FastPathMatch | null {
  const cleaned = normalizeUtterance(utterance);
  if (!cleaned) return null;
  if (COMPOUND_CLAUSE_RE.test(cleaned) || QUESTION_ADVISORY_RE.test(cleaned)) return null;

  return (
    matchActivityFastPath(cleaned) ??
    matchBrightnessFastPath(cleaned) ??
    matchTimerFastPath(cleaned) ??
    matchMusicFastPath(cleaned) ??
    matchNavigationFastPath(cleaned) ??
    matchAppFastPath(cleaned)
  );
}

/** Run a matched fast-path command with immediate timing and fallback awareness. */
export async function runLocalFastPath(
  match: FastPathMatch,
  registry: ToolRegistry,
  host: FastPathHost,
  now: () => number = Date.now,
): Promise<{ handled: true; result: FastPathExecutionResult } | { handled: false }> {
  const startedMs = now();
  try {
    const outcome = await match.execute(registry, host);
    if (outcome.fallbackToModel) return { handled: false };
    return {
      handled: true,
      result: {
        domain: match.domain,
        immediateStatus: match.immediateStatus,
        ok: outcome.ok,
        reply: outcome.reply,
        elapsedMs: Math.max(0, now() - startedMs),
        ...(outcome.quickActions ? { quickActions: outcome.quickActions } : {}),
      },
    };
  } catch (error) {
    return {
      handled: true,
      result: {
        domain: match.domain,
        immediateStatus: match.immediateStatus,
        ok: false,
        reply: String((error as Error)?.message ?? error),
        elapsedMs: Math.max(0, now() - startedMs),
      },
    };
  }
}

function normalizeUtterance(raw: string): string {
  return raw
    .trim()
    .replace(/^(?:(?:please|hey\s+even|ok(?:ay)?|can\s+you|could\s+you),?\s+)+/i, "")
    .replace(/[.!?]+$/g, "")
    .replace(/\s+/g, " ")
    .trim();
}

function hasTool(registry: ToolRegistry, name: string): boolean {
  return registry.listTools().some((tool) => tool.name === name);
}

async function callRegistryTool(
  registry: ToolRegistry,
  name: string,
  args: Record<string, unknown>,
): Promise<{ ok: boolean; reply: string; fallbackToModel?: boolean }> {
  if (!hasTool(registry, name)) {
    return { ok: false, reply: "", fallbackToModel: true };
  }
  const result = await registry.callTool(name, args);
  return {
    ok: result.ok,
    reply: result.ok ? result.content ?? "Done." : result.error ?? "Command failed.",
  };
}

// ---------------------------------------------------------------------------
// App fast path

/** Case, spacing and punctuation don't matter: "even hub" opens EvenHub. */
function appNameKey(name: string): string {
  return name.toLowerCase().split(NON_WORD_RUN).join("");
}

/** "Open music": only an exact app name; anything else is the model's to work out. */
function matchAppFastPath(text: string): FastPathMatch | null {
  const name = /^(?:open|launch)\s+(?:up\s+)?(?:(?:the|my)\s+)?(.+?)(?:\s+app)?$/i.exec(text)?.[1];
  if (!name) return null;
  return {
    domain: "app",
    immediateStatus: `Opening ${name}...`,
    execute: async (registry, host) => {
      const key = appNameKey(name);
      const app = host.apps?.().find((candidate) => appNameKey(candidate.title) === key || appNameKey(candidate.appId) === key);
      if (!key || !app) return { ok: false, reply: "", fallbackToModel: true };
      return callRegistryTool(registry, "apps.launch", { app_id: app.appId });
    },
  };
}

// ---------------------------------------------------------------------------
// Activity fast path

function matchActivityFastPath(text: string): FastPathMatch | null {
  if (/^check hermes$/i.test(text) || /^(?:show|open|view)?\s*(?:my\s+)?(?:assistant\s+)?(?:activity|(?:pending\s+)?approvals?|background\s+tasks?|hermes\s+(?:tasks?|activity|approvals?))$/i.test(text)) {
    return {
      domain: "activity",
      immediateStatus: "Opening activity...",
      execute: async (_registry, host) => {
        if (!host.openActivity) return { ok: false, reply: "", fallbackToModel: true };
        const result = host.openActivity();
        return { ok: result.ok, reply: result.content };
      },
    };
  }
  if (/^(?:what'?s\s+running|any\s+background\s+tasks|hermes\s+status|task\s+status)$/i.test(text)) {
    return {
      domain: "activity",
      immediateStatus: "Checking activity...",
      execute: async (_registry, host) => {
        if (!host.summarizeActivity) return { ok: false, reply: "", fallbackToModel: true };
        return {
          ok: true,
          reply: host.summarizeActivity(),
          quickActions: [{ kind: "open-activity", id: "open-activity", label: "Open Activity" }],
        };
      },
    };
  }
  if (/^(?:cancel|stop)\s+(?:the\s+|my\s+)?(?:background\s+task|hermes\s+task)$/i.test(text)) {
    return {
      domain: "activity",
      immediateStatus: "Cancelling task...",
      execute: async (_registry, host) => {
        if (!host.cancelRunningTask) return { ok: false, reply: "", fallbackToModel: true };
        const result = host.cancelRunningTask();
        return {
          ok: result.ok,
          reply: result.content,
          quickActions: [{ kind: "open-activity", id: "open-activity", label: "Open Activity" }],
        };
      },
    };
  }
  return null;
}

// ---------------------------------------------------------------------------
// Brightness fast path

function matchBrightnessFastPath(text: string): FastPathMatch | null {
  // Check brightness
  if (/^(?:what(?:'s|\s+is)\s+(?:the\s+)?)?(?:display\s+|screen\s+)?brightness(?:\s+level)?$/i.test(text)) {
    return {
      domain: "brightness",
      immediateStatus: "Checking brightness...",
      execute: async (_registry, host) => {
        if (!host.getBrightness) return { ok: false, reply: "", fallbackToModel: true };
        const current = host.getBrightness();
        return {
          ok: true,
          reply: current === "auto" ? "Brightness is set to Auto." : `Brightness is at ${current}%.`,
          quickActions: brightnessQuickActions(current),
        };
      },
    };
  }

  // Auto brightness
  if (/^(?:set\s+|turn\s+on\s+|enable\s+|switch\s+to\s+)?auto(?:matic)?\s+brightness$/i.test(text) ||
      /^(?:set\s+)?(?:the\s+|display\s+|screen\s+)?brightness\s+(?:to\s+)?auto(?:matic)?$/i.test(text)) {
    return {
      domain: "brightness",
      immediateStatus: "Brightness · Auto",
      execute: async (_registry, host) => applyBrightness(host, "auto"),
    };
  }

  // Explicit percent: "set brightness to 60%", "brightness 40", "dim screen to 20 percent"
  const explicit =
    /^(?:(?:set|change|adjust|dim|turn)\s+(?:the\s+)?)?(?:display\s+|screen\s+)?brightness(?:\s+level)?\s*(?:to\s+|at\s+)?(\d{1,3})\s*(?:%|percent)?$/i.exec(text) ??
    /^(?:dim|brighten)\s+(?:the\s+)?(?:display|screen|glasses)\s+to\s+(\d{1,3})\s*(?:%|percent)?$/i.exec(text);
  if (explicit) {
    const raw = Number(explicit[1]);
    if (!Number.isFinite(raw) || raw < 0 || raw > 100) return null;
    const clamped = Math.max(BRIGHTNESS_MIN_LEVEL, Math.min(BRIGHTNESS_MAX_LEVEL, raw));
    return {
      domain: "brightness",
      immediateStatus: `Brightness · ${clamped}%`,
      execute: async (_registry, host) => applyBrightness(host, clamped),
    };
  }

  // Max / min presets
  if (/^(?:set\s+)?(?:max(?:imum)?|full)\s+brightness$/i.test(text) ||
      /^(?:set\s+)?brightness\s+(?:to\s+)?(?:max(?:imum)?|full)$/i.test(text)) {
    return {
      domain: "brightness",
      immediateStatus: "Brightness · 100%",
      execute: async (_registry, host) => applyBrightness(host, BRIGHTNESS_MAX_LEVEL),
    };
  }
  if (/^(?:set\s+)?(?:min(?:imum)?|lowest|dimmest)\s+brightness$/i.test(text) ||
      /^(?:set\s+)?brightness\s+(?:to\s+)?(?:min(?:imum)?|lowest|dimmest)$/i.test(text)) {
    return {
      domain: "brightness",
      immediateStatus: "Brightness · 2%",
      execute: async (_registry, host) => applyBrightness(host, BRIGHTNESS_MIN_LEVEL),
    };
  }

  // Relative brighter / dimmer
  const brighter =
    /^(?:(?:turn|bring|bump)\s+up\s+(?:the\s+)?brightness|brightness\s+up|(?:increase|raise)\s+(?:the\s+)?(?:display\s+|screen\s+)?brightness|(?:make\s+(?:it|the\s+(?:display|screen|glasses))\s+)?brighter)$/i.test(text);
  const dimmer =
    /^(?:(?:turn|bring)\s+down\s+(?:the\s+)?brightness|brightness\s+down|(?:decrease|lower|reduce)\s+(?:the\s+)?(?:display\s+|screen\s+)?brightness|dim(?:\s+the)?\s+(?:display|screen|glasses)|(?:make\s+(?:it|the\s+(?:display|screen|glasses))\s+)?dimmer)$/i.test(text);
  if (brighter || dimmer) {
    const delta = brighter ? BRIGHTNESS_RELATIVE_STEP : -BRIGHTNESS_RELATIVE_STEP;
    return {
      domain: "brightness",
      immediateStatus: brighter ? "Increasing brightness..." : "Dimming display...",
      execute: async (_registry, host) => {
        if (!host.getBrightness || !host.setBrightness) return { ok: false, reply: "", fallbackToModel: true };
        const current = host.getBrightness();
        const fromAuto = current === "auto";
        const base = fromAuto ? BRIGHTNESS_DEFAULT_FROM_AUTO : current;
        const target = Math.max(BRIGHTNESS_MIN_LEVEL, Math.min(BRIGHTNESS_MAX_LEVEL, base + delta));
        const applied = applyBrightness(host, target, fromAuto);
        return applied;
      },
    };
  }

  return null;
}

function applyBrightness(
  host: FastPathHost,
  target: "auto" | number,
  switchedFromAuto = false,
): { ok: boolean; reply: string; fallbackToModel?: boolean; quickActions?: FastPathQuickActionHint[] } {
  if (!host.setBrightness) return { ok: false, reply: "", fallbackToModel: true };
  const result = host.setBrightness(target);
  if (!result.ok) {
    return { ok: false, reply: result.error ?? "Couldn't change brightness." };
  }
  const label = result.label ?? (target === "auto" ? "Auto" : `${target}%`);
  const suffix = switchedFromAuto ? " (switched from Auto)" : result.detail ? ` (${result.detail})` : "";
  const appliedValue = host.getBrightness?.() ?? target;
  return {
    ok: true,
    reply: `Brightness set to ${label}${suffix}.`,
    quickActions: brightnessQuickActions(appliedValue),
  };
}

function brightnessQuickActions(current: "auto" | number): FastPathQuickActionHint[] {
  if (current === "auto") {
    return [
      { kind: "utterance", id: "brightness-dim", label: "Dimmer", utterance: "dimmer" },
      { kind: "utterance", id: "brightness-bright", label: "Brighter", utterance: "brighter" },
    ];
  }
  const actions: FastPathQuickActionHint[] = [];
  if (current < BRIGHTNESS_MAX_LEVEL) {
    actions.push({ kind: "utterance", id: "brightness-bright", label: "Brighter", utterance: "brighter" });
  }
  if (current > BRIGHTNESS_MIN_LEVEL) {
    actions.push({ kind: "utterance", id: "brightness-dim", label: "Dimmer", utterance: "dimmer" });
  }
  actions.push({ kind: "utterance", id: "brightness-auto", label: "Auto", utterance: "auto brightness" });
  return actions.slice(0, 2);
}

// ---------------------------------------------------------------------------
// Timer / alarm / stopwatch fast path

function matchTimerFastPath(text: string): FastPathMatch | null {
  // Dismiss ringing
  if (/^(?:dismiss|stop|silence|quiet)\s+(?:the\s+)?(?:ringing|alarm|timer|it)$/i.test(text) &&
      !/^stop\s+(?:the\s+)?timer$/i.test(text)) {
    return {
      domain: "timer",
      immediateStatus: "Dismissing...",
      execute: async (registry) => callRegistryTool(registry, "timer.dismiss", {}),
    };
  }

  // Snooze alarm
  const snoozeMatch = /^snooze(?:\s+(?:the\s+)?alarm)?(?:\s+for\s+(\d+)\s*(?:m|min|mins|minute|minutes))?$/i.exec(text);
  if (snoozeMatch) {
    const minutes = snoozeMatch[1] ? Number(snoozeMatch[1]) : undefined;
    return {
      domain: "timer",
      immediateStatus: minutes ? `Snoozing ${minutes}m...` : "Snoozing alarm...",
      execute: async (registry) => callRegistryTool(registry, "alarm.snooze", minutes ? { minutes } : {}),
    };
  }

  // List timers
  if (/^(?:(?:list|show|check)\s+(?:my\s+|all\s+)?timers?|timer\s+status|how\s+much\s+time(?:\s+is)?\s+left(?:\s+on\s+(?:my|the)\s+timer)?)$/i.test(text)) {
    return {
      domain: "timer",
      immediateStatus: "Checking timers...",
      execute: async (registry) => callRegistryTool(registry, "timer.list", {}),
    };
  }

  // Cancel timers
  if (/^(?:cancel|clear|delete|remove|stop)\s+all\s+timers$/i.test(text)) {
    return {
      domain: "timer",
      immediateStatus: "Clearing timers...",
      execute: async (registry) => callRegistryTool(registry, "timer.cancel", { all: true }),
    };
  }
  const cancelOne = /^(?:cancel|clear|delete|remove|stop)\s+(?:my\s+|the\s+)?timer(?:\s+(?:#|number\s+)?(\d+))?$/i.exec(text);
  if (cancelOne) {
    const timerNum = cancelOne[1] ? Number(cancelOne[1]) : undefined;
    return {
      domain: "timer",
      immediateStatus: "Cancelling timer...",
      execute: async (registry) =>
        callRegistryTool(registry, "timer.cancel", timerNum !== undefined ? { timer: timerNum } : {}),
    };
  }

  // Pause / resume timer
  const pauseTimer = /^(pause|resume|unpause)\s+(?:my\s+|the\s+)?timer(?:\s+(?:#|number\s+)?(\d+))?$/i.exec(text);
  if (pauseTimer) {
    const resume = pauseTimer[1]!.toLowerCase() !== "pause";
    const timerNum = pauseTimer[2] ? Number(pauseTimer[2]) : undefined;
    return {
      domain: "timer",
      immediateStatus: resume ? "Resuming timer..." : "Pausing timer...",
      execute: async (registry) =>
        callRegistryTool(registry, "timer.pause", {
          resume,
          ...(timerNum !== undefined ? { timer: timerNum } : {}),
        }),
    };
  }

  // Add time to timer
  const addTime = /^add\s+([a-z0-9.]+)\s*(?:m|min|mins|minute|minutes)\s+to\s+(?:my\s+|the\s+)?timer(?:\s+(?:#|number\s+)?(\d+))?$/i.exec(text);
  if (addTime) {
    const minutes = parseSmallNumber(addTime[1]!);
    if (minutes !== null && minutes > 0) {
      const timerNum = addTime[2] ? Number(addTime[2]) : undefined;
      return {
        domain: "timer",
        immediateStatus: `Adding ${minutes}m...`,
        execute: async (registry) =>
          callRegistryTool(registry, "timer.add_time", {
            minutes,
            ...(timerNum !== undefined ? { timer: timerNum } : {}),
          }),
      };
    }
  }

  // Stopwatch
  const stopwatch = /^(start|stop|reset|lap|read|check)\s+(?:the\s+)?stopwatch$/i.exec(text);
  if (stopwatch) {
    const raw = stopwatch[1]!.toLowerCase();
    const action = raw === "check" ? "read" : raw;
    return {
      domain: "timer",
      immediateStatus: `Stopwatch · ${action}`,
      execute: async (registry) => callRegistryTool(registry, "stopwatch.control", { action }),
    };
  }

  // Set timer: "set a timer for 5 minutes", "set a 10 minute pasta timer", "5 minute timer", "timer 2m 30s"
  const parsedTimer = parseSetTimerUtterance(text);
  if (parsedTimer) {
    const shortDur = formatCompactDuration(parsedTimer.hours, parsedTimer.minutes, parsedTimer.seconds);
    return {
      domain: "timer",
      immediateStatus: `Timer · ${shortDur}`,
      execute: async (registry) => {
        const res = await callRegistryTool(registry, "timer.set", {
          hours: parsedTimer.hours,
          minutes: parsedTimer.minutes,
          seconds: parsedTimer.seconds,
          ...(parsedTimer.label ? { label: parsedTimer.label } : {}),
        });
        if (res.fallbackToModel) return res;
        return {
          ...res,
          quickActions: res.ok
            ? [
                { kind: "utterance", id: "timer-add-1m", label: "+1 min", utterance: "add 1 minute to timer" },
                { kind: "utterance", id: "timer-cancel", label: "Cancel timer", utterance: "cancel timer" },
              ]
            : undefined,
        };
      },
    };
  }

  // Set alarm: "set an alarm for 7:30 am", "wake me up at 6:45"
  const alarmMatch =
    /^(?:(?:set|add|create)\s+(?:an?\s+)?alarm\s+(?:for|at)|wake\s+me\s+(?:up\s+)?at)\s+(\d{1,2}(?::\d{2})?\s*(?:am|pm|a\.m\.|p\.m\.)?)(?:\s+(?:called|named|for|labeled)\s+([a-z0-9 ]{1,24}))?$/i.exec(text);
  if (alarmMatch) {
    const time = alarmMatch[1]!.replace(/\./g, "").trim();
    const label = alarmMatch[2]?.trim();
    return {
      domain: "timer",
      immediateStatus: `Alarm · ${time}`,
      execute: async (registry) =>
        callRegistryTool(registry, "alarm.set", { time, ...(label ? { label } : {}) }),
    };
  }

  return null;
}

type DurationUnit = "h" | "m" | "s";

function parseUnitToken(raw: string): DurationUnit {
  const lower = raw.toLowerCase();
  if (lower.startsWith("h")) return "h";
  if (lower.startsWith("m")) return "m";
  return "s";
}

function matchNumberAt(
  input: string,
  allowArticle: boolean,
): { value: number; length: number; isWord: boolean; isArticle: boolean } | null {
  const digitMatch = /^(\d+(?:\.\d+)?)/.exec(input);
  if (digitMatch) {
    const value = Number(digitMatch[1]);
    if (!Number.isFinite(value) || value <= 0) return null;
    return { value, length: digitMatch[0].length, isWord: false, isArticle: false };
  }

  const compoundMatch =
    /^(twenty|thirty|forty|fifty|sixty|seventy|eighty|ninety)(?:[\s-]+(one|two|three|four|five|six|seven|eight|nine))?\b/i.exec(
      input,
    );
  if (compoundMatch) {
    const tens = TENS_WORD_NUMBERS[compoundMatch[1]!.toLowerCase()]!;
    const ones = compoundMatch[2] ? ONES_WORD_NUMBERS[compoundMatch[2].toLowerCase()]! : 0;
    return { value: tens + ones, length: compoundMatch[0].length, isWord: true, isArticle: false };
  }

  const wordMatch = /^([a-z]+)\b/i.exec(input);
  if (!wordMatch) return null;
  const lowered = wordMatch[1]!.toLowerCase();
  const isArticle = lowered === "a" || lowered === "an";
  if (isArticle && !allowArticle) return null;
  if (lowered in WORD_NUMBERS) {
    return { value: WORD_NUMBERS[lowered]!, length: wordMatch[0].length, isWord: true, isArticle };
  }
  return null;
}

function validateTimerLabel(raw: string, hasIntroducer: boolean): string | null {
  const candidate = raw.trim();
  if (candidate.length < MIN_TIMER_LABEL_LENGTH) return null;
  if (!/^[a-z][a-z '-]{0,23}$/i.test(candidate)) return null;
  const words = candidate.split(/\s+/);
  if (words.length > MAX_TIMER_LABEL_WORDS) return null;

  const normalizedWords = words.map((w) => w.toLowerCase().replace(/['-]/g, ""));
  if (!hasIntroducer && TRAILING_LABEL_STOPWORDS.has(normalizedWords[0]!)) return null;
  if (TRAILING_LABEL_STOPWORDS.has(normalizedWords[normalizedWords.length - 1]!)) return null;

  for (const word of normalizedWords) {
    if (!word || NON_LABEL_WORDS.has(word)) return null;
    if (word !== "a" && word !== "an" && word in WORD_NUMBERS) return null;
  }
  return candidate;
}

function normalizeDurationParts(
  rawHours: number,
  rawMinutes: number,
  rawSeconds: number,
): { hours: number; minutes: number; seconds: number } | null {
  const hours = Math.floor(rawHours);
  let minutes = rawMinutes + (rawHours - hours) * MINUTES_PER_HOUR;
  const wholeMinutes = Math.floor(minutes + FRACTION_EPSILON);
  const fracMinutes = minutes - wholeMinutes;
  let seconds = rawSeconds;
  if (Math.abs(fracMinutes) > FRACTION_EPSILON) {
    minutes = Math.floor(minutes);
    seconds += (rawMinutes + (rawHours - hours) * MINUTES_PER_HOUR - minutes) * SECONDS_PER_MINUTE;
  } else {
    minutes = wholeMinutes;
  }

  const roundedSeconds = Math.round(seconds);
  if (Math.abs(seconds - roundedSeconds) > FRACTION_EPSILON) return null;
  seconds = roundedSeconds;
  if (hours === 0 && minutes === 0 && seconds === 0) return null;
  return { hours, minutes, seconds };
}

function parseSetTimerUtterance(
  text: string,
): { hours: number; minutes: number; seconds: number; label?: string } | null {
  // Pattern A: "(set|start|create) (a|my)? timer (for)? <duration> (called/named/for <label>)?"
  let rest: string | null = null;
  let postLabel: string | null = null;

  const formA = /^(?:(?:set|start|create)\s+(?:a\s+|my\s+)?)?timer\s+(?:for\s+)?(.+)$/i.exec(text);
  if (formA) {
    rest = formA[1]!.trim();
  } else {
    // Pattern B: "(set|start)? (a|an)? <duration> (<label>)? timer (for/called/named <label>)?"
    // Keep "a"/"an" when it directly quantifies a unit ("an hour timer", "a minute and a half timer").
    const formB =
      /^(?:(?:set|start|create)\s+)?(?:an?\s+(?!hours?\b|hrs?\b|minutes?\b|mins?\b|seconds?\b|secs?\b))?(.+?)\s+timer(?:\s+(?:for|called|named|labeled)\s+(.+))?$/i.exec(
        text,
      );
    if (formB) {
      rest = formB[1]!.trim();
      if (formB[2]) postLabel = formB[2].trim();
    }
  }
  if (!rest) return null;

  let hours = 0;
  let minutes = 0;
  let seconds = 0;
  const seenUnits = new Set<DurationUnit>();
  let lastUnit: DurationUnit | null = null;
  let sawHalf = false;
  let count = 0;
  let pos = 0;

  // Standalone "half an hour", "a half hour", "half a minute"
  const standaloneHalf = /^(?:a\s+)?half\s+(?:an?\s+)?(hours?|hrs?|minutes?|mins?)\b/i.exec(rest);
  if (standaloneHalf) {
    const unit = parseUnitToken(standaloneHalf[1]!);
    if (unit === "h") {
      minutes += HALF_HOUR_MINUTES;
      seenUnits.add("h");
      seenUnits.add("m");
      lastUnit = "m";
    } else {
      seconds += HALF_MINUTE_SECONDS;
      seenUnits.add("m");
      seenUnits.add("s");
      lastUnit = "s";
    }
    sawHalf = true;
    count = 1;
    pos = standaloneHalf[0].length;
  } else {
    while (pos < rest.length) {
      let cur = pos;
      if (count > 0) {
        const sep = /^(?:\s*,\s*(?:and\s+)?|\s+and\s+|\s+)/i.exec(rest.slice(pos));
        if (!sep) break;
        cur = pos + sep[0].length;
      }

      const slice = rest.slice(cur);

      // "<N> and a half hours|minutes" (e.g. "2 and a half hours", "one and a half minutes")
      const mixedNum = matchNumberAt(slice, false);
      if (mixedNum && Number.isInteger(mixedNum.value)) {
        const mixedHalf = /^\s+and\s+a\s+half\s+(hours?|hrs?|minutes?|mins?)\b/i.exec(
          slice.slice(mixedNum.length),
        );
        if (mixedHalf) {
          const unit = parseUnitToken(mixedHalf[1]!);
          const subUnit: DurationUnit = unit === "h" ? "m" : "s";
          if (seenUnits.has(unit) || seenUnits.has(subUnit)) return null;
          if (unit === "h") {
            hours += mixedNum.value;
            minutes += HALF_HOUR_MINUTES;
          } else {
            minutes += mixedNum.value;
            seconds += HALF_MINUTE_SECONDS;
          }
          seenUnits.add(unit);
          seenUnits.add(subUnit);
          lastUnit = subUnit;
          sawHalf = true;
          count++;
          pos = cur + mixedNum.length + mixedHalf[0].length;
          continue;
        }
      }

      // Standard "<num> <unit>" optionally followed by "and a half"
      const num = matchNumberAt(slice, true);
      if (num) {
        const afterNum = slice.slice(num.length);
        const unitMatch = num.isArticle
          ? /^\s+(hours?|hrs?|minutes?|mins?|seconds?|secs?)\b/i.exec(afterNum)
          : num.isWord
            ? /^\s+(hours?|hrs?|h|minutes?|mins?|m|seconds?|secs?|s)\b/i.exec(afterNum)
            : /^\s*(hours?|hrs?|h|minutes?|mins?|m|seconds?|secs?|s)\b/i.exec(afterNum);
        if (unitMatch) {
          const unit = parseUnitToken(unitMatch[1]!);
          if (seenUnits.has(unit)) return null;
          if (unit === "h") hours += num.value;
          else if (unit === "m") minutes += num.value;
          else seconds += num.value;
          seenUnits.add(unit);
          lastUnit = unit;
          count++;
          pos = cur + num.length + unitMatch[0].length;

          // "<N> hour(s)|minute(s) and a half"
          if (Number.isInteger(num.value) && (unit === "h" || unit === "m")) {
            const subUnit: DurationUnit = unit === "h" ? "m" : "s";
            if (!seenUnits.has(subUnit)) {
              const trailingHalf = /^\s+and\s+a\s+half\b/i.exec(rest.slice(pos));
              if (trailingHalf) {
                if (unit === "h") minutes += HALF_HOUR_MINUTES;
                else seconds += HALF_MINUTE_SECONDS;
                seenUnits.add(subUnit);
                lastUnit = subUnit;
                sawHalf = true;
                pos += trailingHalf[0].length;
              }
            }
          }
          continue;
        }
      }

      // Implied sub-unit after hours or minutes (e.g. "2 hours 30", "5 minutes 30", "one hour thirty")
      if (
        count > 0 &&
        !sawHalf &&
        ((lastUnit === "h" && !seenUnits.has("m")) || (lastUnit === "m" && !seenUnits.has("s")))
      ) {
        const subNum = matchNumberAt(slice, false);
        if (subNum && Number.isInteger(subNum.value)) {
          const afterSub = slice.slice(subNum.length);
          const endsCleanly = afterSub.length === 0 || /^\s/.test(afterSub);
          const limit = lastUnit === "h" ? MINUTES_PER_HOUR : SECONDS_PER_MINUTE;
          if (endsCleanly && subNum.value >= 1 && subNum.value < limit) {
            if (lastUnit === "h") {
              minutes += subNum.value;
              seenUnits.add("m");
              lastUnit = "m";
            } else {
              seconds += subNum.value;
              seenUnits.add("s");
              lastUnit = "s";
            }
            count++;
            pos = cur + subNum.length;
            break;
          }
        }
      }

      break;
    }
  }

  if (count === 0) return null;

  const normalized = normalizeDurationParts(hours, minutes, seconds);
  if (!normalized) return null;

  const tail = rest.slice(pos).trim();
  if (tail && postLabel) return null;

  let label = "";
  if (postLabel) {
    const valid = validateTimerLabel(postLabel, true);
    if (!valid) return null;
    label = valid;
  } else if (tail) {
    const intro = /^(?:for|called|named|labeled)\s+(.+)$/i.exec(tail);
    const valid = intro ? validateTimerLabel(intro[1]!, true) : validateTimerLabel(tail, false);
    if (!valid) return null;
    label = valid;
  }

  return { ...normalized, ...(label ? { label } : {}) };
}

function parseSmallNumber(raw: string): number | null {
  const lowered = raw.toLowerCase().replace(/-/g, "");
  if (lowered in WORD_NUMBERS) return WORD_NUMBERS[lowered]!;
  if (/^\d+(?:\.\d+)?$/.test(lowered)) {
    const num = Number(lowered);
    return Number.isFinite(num) ? num : null;
  }
  return null;
}

function formatCompactDuration(hours: number, minutes: number, seconds: number): string {
  const parts: string[] = [];
  if (hours) parts.push(`${hours}h`);
  if (minutes) parts.push(`${minutes}m`);
  if (seconds) parts.push(`${seconds}s`);
  return parts.join(" ") || "0s";
}

// ---------------------------------------------------------------------------
// Music / media fast path

function matchMusicFastPath(text: string): FastPathMatch | null {
  // Now playing
  if (/^(?:what(?:'s|\s+is)\s+(?:currently\s+)?playing|now\s+playing|what\s+(?:song|track)\s+is\s+this)$/i.test(text)) {
    return {
      domain: "music",
      immediateStatus: "Checking music...",
      execute: async (registry) => {
        const res = await callRegistryTool(registry, "media.now_playing", {});
        if (res.fallbackToModel) return res;
        return {
          ...res,
          quickActions: [
            { kind: "utterance", id: "music-toggle", label: "Play / Pause", utterance: "toggle playback" },
            { kind: "utterance", id: "music-next", label: "Next track", utterance: "next track" },
          ],
        };
      },
    };
  }

  // Play / pause transport (explicit music/media phrasing so "pause timer" never collides)
  if (/^(?:(?:pause|stop|resume|unpause|play)\s+(?:the\s+)?(?:music|media|audio|playback|song|track|spotify)|play\s*\/?\s*pause|toggle\s+(?:music|playback))$/i.test(text)) {
    const verb = /^(?:pause|stop)/i.test(text) ? "Pausing music..." : "Updating playback...";
    return {
      domain: "music",
      immediateStatus: verb,
      execute: async (registry) => {
        const isToggle = /^(?:play\s*\/?\s*pause|toggle\s+(?:music|playback))$/i.test(text);
        const target = isToggle
          ? undefined
          : /^(?:pause|stop)/i.test(text)
            ? "paused"
            : /^(?:resume|unpause|play)\b/i.test(text)
              ? "playing"
              : undefined;
        const res = await callRegistryTool(registry, "media.play_pause", target ? { target } : {});
        if (res.fallbackToModel) return res;
        return {
          ...res,
          quickActions: res.ok
            ? [
                { kind: "utterance", id: "music-next", label: "Next track", utterance: "next track" },
                { kind: "utterance", id: "music-now", label: "Now playing", utterance: "what's playing" },
              ]
            : undefined,
        };
      },
    };
  }

  // Next track
  if (/^(?:next\s+(?:song|track)|skip(?:\s+(?:this\s+|the\s+)?(?:song|track))?)$/i.test(text)) {
    return {
      domain: "music",
      immediateStatus: "Next track...",
      execute: async (registry) => {
        const res = await callRegistryTool(registry, "media.next", {});
        if (res.fallbackToModel) return res;
        return {
          ...res,
          quickActions: res.ok
            ? [
                { kind: "utterance", id: "music-toggle", label: "Play / Pause", utterance: "toggle playback" },
                { kind: "utterance", id: "music-next", label: "Next track", utterance: "next track" },
              ]
            : undefined,
        };
      },
    };
  }

  // Previous track (via host media bridge when supported)
  if (/^(?:previous\s+(?:song|track)|last\s+(?:song|track)|go\s+back\s+a\s+(?:song|track))$/i.test(text)) {
    return {
      domain: "music",
      immediateStatus: "Previous track...",
      execute: async (_registry, host) => {
        if (!host.previousTrack) return { ok: false, reply: "", fallbackToModel: true };
        const result = await host.previousTrack();
        return {
          ok: result.ok,
          reply: result.ok ? result.content ?? "Went to the previous track." : result.error ?? "Can't go to the previous track.",
          quickActions: result.ok
            ? [
                { kind: "utterance", id: "music-toggle", label: "Play / Pause", utterance: "toggle playback" },
                { kind: "utterance", id: "music-next", label: "Next track", utterance: "next track" },
              ]
            : undefined,
        };
      },
    };
  }

  // Explicit Spotify play ("play <query> on spotify") when media.spotify_play is available
  const spotifyPlay = /^play\s+(?:the\s+(album|playlist|artist|song|track)\s+)?(.+?)\s+on\s+spotify$/i.exec(text);
  if (spotifyPlay) {
    const rawKind = spotifyPlay[1]?.toLowerCase();
    const kind = rawKind === "song" ? "track" : (rawKind ?? "track");
    const query = spotifyPlay[2]!.trim();
    if (query.length > 0 && query.length <= 80) {
      return {
        domain: "music",
        immediateStatus: `Spotify · ${query.slice(0, 20)}`,
        execute: async (registry) => callRegistryTool(registry, "media.spotify_play", { query, kind }),
      };
    }
  }

  return null;
}

// ---------------------------------------------------------------------------
// Navigation fast path

const AMBIGUOUS_DESTINATION_RE =
  /^(?:there|here|that|this|it|that\s+place|that\s+address|the\s+address|where\s+.+|my\s+(?!home$|work$).+|his\s+.+|her\s+.+|their\s+.+)$/i;

function matchNavigationFastPath(text: string): FastPathMatch | null {
  // Stop navigation
  if (/^(?:stop|cancel|end)\s+(?:the\s+|my\s+)?(?:navigation|directions|route)$/i.test(text)) {
    return {
      domain: "navigation",
      immediateStatus: "Stopping navigation...",
      execute: async (registry) => callRegistryTool(registry, "nav.stop_navigation", {}),
    };
  }

  // Route status / ETA
  if (/^(?:(?:navigation|route)\s+status|how\s+far(?:\s+away)?(?:\s+am\s+i)?|what(?:'s|\s+is)\s+(?:my\s+|the\s+)?eta|when\s+(?:do\s+i|will\s+i)\s+arrive)$/i.test(text)) {
    return {
      domain: "navigation",
      immediateStatus: "Checking route...",
      execute: async (registry) => callRegistryTool(registry, "nav.route_status", {}),
    };
  }

  // Start navigation with optional travel profile
  let profile: "driving" | "walking" | "cycling" | undefined;
  let destination = "";

  const homeShortcut = /^(?:navigate|take\s+me|directions|drive|walk|bike|cycle)\s+(home|work)$/i.exec(text);
  if (homeShortcut) {
    const verb = text.split(/\s+/)[0]!.toLowerCase();
    if (verb === "walk") profile = "walking";
    else if (verb === "bike" || verb === "cycle") profile = "cycling";
    else if (verb === "drive") profile = "driving";
    destination = homeShortcut[1]!.toLowerCase();
  } else {
    const explicitNav =
      /^(?:(walking|cycling|biking|driving)\s+)?(?:navigate|directions|route|take\s+me|drive|walk|bike|cycle)\s+to\s+(.+)$/i.exec(text);
    if (!explicitNav) return null;
    const modeHint = (explicitNav[1] ?? text.split(/\s+/)[0] ?? "").toLowerCase();
    if (modeHint.startsWith("walk")) profile = "walking";
    else if (modeHint.startsWith("cycl") || modeHint.startsWith("bik")) profile = "cycling";
    else if (modeHint.startsWith("driv")) profile = "driving";
    destination = explicitNav[2]!.trim();
  }

  // Trailing mode qualifier: "navigate to central park walking" / "by bike"
  const trailingMode = /^(.+?)\s+(?:by\s+)?(walking|on\s+foot|cycling|by\s+bike|driving|by\s+car)$/i.exec(destination);
  if (trailingMode) {
    destination = trailingMode[1]!.trim();
    const m = trailingMode[2]!.toLowerCase();
    if (m.includes("walk") || m.includes("foot")) profile = "walking";
    else if (m.includes("cycl") || m.includes("bike")) profile = "cycling";
    else profile = "driving";
  }

  if (!destination || destination.length > 100 || AMBIGUOUS_DESTINATION_RE.test(destination)) {
    return null;
  }
  // Reject vague references like "that cafe Sarah mentioned"
  if (/\b(?:mentioned|said|told\s+me|earlier|before)\b/i.test(destination)) {
    return null;
  }

  return {
    domain: "navigation",
    immediateStatus: `Navigating · ${destination.slice(0, 22)}`,
    execute: async (registry) => {
      const res = await callRegistryTool(registry, "nav.start_navigation", {
        destination,
        ...(profile ? { profile } : {}),
      });
      if (res.fallbackToModel) return res;
      return {
        ...res,
        quickActions: res.ok
          ? [
              { kind: "utterance", id: "nav-status", label: "Route status", utterance: "route status" },
              { kind: "utterance", id: "nav-stop", label: "Stop navigation", utterance: "stop navigation" },
            ]
          : undefined,
      };
    },
  };
}
