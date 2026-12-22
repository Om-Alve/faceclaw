/**
 * Which apps the wearer is most likely to want now, from what they opened
 * lately and at about this time of day. The launcher shows them as its first
 * row. Kept on the phone only. No NativeScript imports, so it runs under
 * plain node in tests.
 */

export const LAUNCH_HISTORY_STORAGE_KEY = "launcher.launchHistory";

const MAX_LAUNCHES = 200;
const HOUR_MS = 60 * 60 * 1000;
const DAY_MS = 24 * HOUR_MS;
const HOURS_PER_DAY = 24;
/** A launch counts half as much after this long. */
const HALF_LIFE_MS = 7 * DAY_MS;
/** Launches within this many hours of the present time of day count as "about now". */
const SAME_TIME_HOURS = 2;
const SAME_TIME_WEIGHT = 3;

/** What fills the row before there is history, most useful first. */
const STARTING_APPS = ["notifications", "music", "calendar", "timer", "navigate", "weather", "settings"];

export type Launch = { appId: string; atMs: number };

export function parseLaunchHistory(saved: string): Launch[] {
  if (!saved) return [];
  try {
    const parsed: unknown = JSON.parse(saved);
    if (!Array.isArray(parsed)) return [];
    return parsed.filter((entry): entry is Launch =>
      !!entry && typeof entry.appId === "string" && Number.isFinite(entry.atMs)).slice(-MAX_LAUNCHES);
  } catch {
    return [];
  }
}

export function addLaunch(history: readonly Launch[], appId: string, atMs: number): Launch[] {
  return [...history, { appId, atMs }].slice(-MAX_LAUNCHES);
}

function hoursApart(a: Date, b: Date): number {
  const apart = Math.abs(a.getHours() - b.getHours());
  return Math.min(apart, HOURS_PER_DAY - apart);
}

/** Up to `count` of `available`, likeliest first. */
export function likelyApps(history: readonly Launch[], available: readonly string[], count: number, nowMs: number): string[] {
  const now = new Date(nowMs);
  const scores = new Map<string, number>();
  for (const { appId, atMs } of history) {
    const recency = Math.pow(0.5, Math.max(0, nowMs - atMs) / HALF_LIFE_MS);
    const weight = hoursApart(new Date(atMs), now) <= SAME_TIME_HOURS ? SAME_TIME_WEIGHT : 1;
    scores.set(appId, (scores.get(appId) ?? 0) + recency * weight);
  }
  const known = new Set(available);
  const ranked = Array.from(scores.keys()).sort((a, b) => scores.get(b)! - scores.get(a)!);
  return Array.from(new Set([...ranked, ...STARTING_APPS])).filter((appId) => known.has(appId)).slice(0, count);
}

/**
 * Lay a row out from its middle: a tap on a grid row selects the middle cell,
 * so the likeliest app goes there, and the next ones either side of it.
 */
export function likeliestInMiddle<T>(ranked: readonly T[]): T[] {
  const row: T[] = [];
  ranked.forEach((item, index) => (index % 2 === 1 ? row.push(item) : row.unshift(item)));
  return row;
}
