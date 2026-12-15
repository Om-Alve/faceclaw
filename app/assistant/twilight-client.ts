import { hermesHealthUrl, hermesNowUrl, isTailscaleUrl } from "../native/hermes";
import { stripHudMarkdown } from "./hud-text";

/**
 * Twilight / Hermes reachability, NOW.md parsing, and quiet-hours gating for
 * proactive whispers. Pure TypeScript (injectable fetch) so it runs cleanly
 * under plain Node tests as well as Android/iOS.
 */

export const DEFAULT_QUIET_START_HOUR = 22;
export const DEFAULT_QUIET_END_HOUR = 8;
export const TWILIGHT_POLL_INTERVAL_MS = 60_000;
export const TWILIGHT_PROBE_TIMEOUT_MS = 5_000;
export const MAX_NOW_LOOPS = 6;

export type TwilightNowData = {
  header?: string;
  nextEvent?: string;
  loops: string[];
};

export type TwilightStatusSnapshot = {
  configured: boolean;
  online: boolean;
  checkedAtMs: number;
  tailscaleHint: boolean;
  header?: string;
  nextEvent?: string;
  loops: string[];
  error?: string;
};

export type FetchLike = (
  url: string,
  init?: { method?: string; headers?: Record<string, string>; signal?: AbortSignal },
) => Promise<{ ok: boolean; status: number; text(): Promise<string> }>;

/**
 * Whether `now` falls inside the quiet-hours window `[startHour, endHour)`.
 * Supports overnight windows (e.g. 22 -> 8) and daytime windows (e.g. 13 -> 15).
 * When `startHour === endHour`, quiet hours are disabled.
 */
export function isInQuietHours(
  now: Date = new Date(),
  startHour = DEFAULT_QUIET_START_HOUR,
  endHour = DEFAULT_QUIET_END_HOUR,
): boolean {
  const start = ((Math.floor(startHour) % 24) + 24) % 24;
  const end = ((Math.floor(endHour) % 24) + 24) % 24;
  if (start === end) return false;
  const hour = now.getHours();
  return start < end ? hour >= start && hour < end : hour >= start || hour < end;
}

/**
 * Parse a `/now` response — either structured JSON (`{ header?, next_event?, loops? }`)
 * or raw `NOW.md` Markdown — into clean HUD lines.
 */
export function parseTwilightNow(raw: string): TwilightNowData {
  const trimmed = (raw ?? "").trim();
  if (!trimmed) return { loops: [] };
  if (trimmed.startsWith("{")) {
    try {
      const parsed = JSON.parse(trimmed) as Record<string, unknown>;
      const header = typeof parsed.header === "string" ? stripHudMarkdown(parsed.header).trim() : undefined;
      const rawNext = typeof parsed.nextEvent === "string"
        ? parsed.nextEvent
        : typeof parsed.next_event === "string"
          ? parsed.next_event
          : undefined;
      const nextEvent = rawNext ? stripHudMarkdown(rawNext).trim() : undefined;
      const rawLoops = Array.isArray(parsed.loops)
        ? parsed.loops
        : Array.isArray(parsed.pages)
          ? parsed.pages
          : [];
      const loops = rawLoops
        .filter((item): item is string => typeof item === "string")
        .map((item) => stripHudMarkdown(item).replace(/\s+/g, " ").trim())
        .filter(Boolean)
        .slice(0, MAX_NOW_LOOPS);
      return { header, nextEvent, loops };
    } catch {
      // Fall through to plain Markdown parsing.
    }
  }
  const loops: string[] = [];
  for (const rawLine of trimmed.split(/\r?\n/)) {
    const bullet = /^[ \t]*[-*•]\s+(.+)$/.exec(rawLine);
    if (!bullet) continue;
    const clean = stripHudMarkdown(bullet[1]!).replace(/\s+/g, " ").trim();
    if (!clean) continue;
    loops.push(clean);
    if (loops.length >= MAX_NOW_LOOPS) break;
  }
  return { loops };
}

/** Probe Hermes `/health` and optionally fetch `/now` for the Twilight Glanceboard widget. */
export async function fetchTwilightStatus(options: {
  baseUrl: string;
  apiKey?: string;
  fetcher?: FetchLike;
  timeoutMs?: number;
  now?: () => number;
}): Promise<TwilightStatusSnapshot> {
  const checkedAtMs = (options.now ?? Date.now)();
  const healthUrl = hermesHealthUrl(options.baseUrl);
  const nowUrl = hermesNowUrl(options.baseUrl);
  const tailscaleHint = isTailscaleUrl(options.baseUrl);
  if (!healthUrl) {
    return { configured: false, online: false, checkedAtMs, tailscaleHint: false, loops: [] };
  }
  const fetcher: FetchLike | undefined = options.fetcher ?? (typeof fetch === "function" ? fetch : undefined);
  if (!fetcher) {
    return { configured: true, online: false, checkedAtMs, tailscaleHint, loops: [], error: "No HTTP client" };
  }
  const headers: Record<string, string> = {};
  const key = options.apiKey?.trim();
  if (key) headers.Authorization = `Bearer ${key}`;

  const withTimeout = async (url: string) => {
    const controller = typeof AbortController === "function" ? new AbortController() : null;
    const timer = controller && typeof setTimeout === "function"
      ? setTimeout(() => controller.abort(), options.timeoutMs ?? TWILIGHT_PROBE_TIMEOUT_MS)
      : null;
    try {
      return await fetcher(url, { method: "GET", headers, signal: controller?.signal });
    } finally {
      if (timer !== null && typeof clearTimeout === "function") clearTimeout(timer);
    }
  };

  try {
    const health = await withTimeout(healthUrl);
    if (!health.ok) {
      return {
        configured: true,
        online: false,
        checkedAtMs,
        tailscaleHint,
        loops: [],
        error: `HTTP ${health.status}`,
      };
    }
  } catch (error) {
    return {
      configured: true,
      online: false,
      checkedAtMs,
      tailscaleHint,
      loops: [],
      error: String((error as Error)?.message ?? error),
    };
  }

  let nowData: TwilightNowData = { loops: [] };
  if (nowUrl) {
    try {
      const response = await withTimeout(nowUrl);
      if (response.ok) nowData = parseTwilightNow(await response.text());
    } catch {
      // Optional /now endpoint: Hermes is still online even without it.
    }
  }
  return {
    configured: true,
    online: true,
    checkedAtMs,
    tailscaleHint,
    header: nowData.header,
    nextEvent: nowData.nextEvent,
    loops: nowData.loops,
  };
}
