import { needsApproval, type BackgroundTaskStore } from "../../assistant/background-tasks";
import { stripHudMarkdown } from "../../assistant/hud-text";
import type { AssistantSession } from "../../assistant/session";
import { GrayImage } from "../../graphics/image";
import { truncateText, wrapText } from "../../graphics/textwrap";
import { getDefaultMediumFont, getDefaultSmallFont } from "../../graphics/ui-fonts";
import { formatClockDate, formatClockTime } from "../../ui/clock-format";
import type { ViewportSize } from "../../ui/viewport";
import { formatElapsed } from "../timer/timer-model";

const LEFT = 24;
const TOP = 20;
const COMPACT_TOP = 10;
const COMPACT_HEIGHT = 200;
const DATE_GAP = 14;
const BLOCK_GAP = 16;
const COMPACT_BLOCK_GAP = 8;
const ACCENT_WIDTH = 2;
const TEXT_INSET = 14;
const BLOCK_WIDTH = 400;
const ROW_GAP = 3;
const MIN_STATUS_ROWS = 4;
const CLOCK_DIGITS_WITH_SEPARATOR = 5;
const BRIGHT = 255;
const BODY = 215;
const MUTED = 155;
const ACCENT = 120;
const MAX_PREVIEW_LINES = 2;
const SECOND_MS = 1000;
const MINUTE_MS = 60 * SECOND_MS;

type CornerStatus =
  | { kind: "approval"; taskId: string; title: string; preview: string; card: boolean }
  | { kind: "working"; taskId?: string; title: string; step: string; startedAtMs: number; more: number }
  | { kind: "result"; taskId: string; title: string; failed: boolean };

/** The same priority order controls both the visible cue and the next tap. */
export function cornerStatus(store: BackgroundTaskStore, session: AssistantSession | null): CornerStatus | null {
  const tasks = store.list();
  const approval = tasks.find(needsApproval);
  if (approval) {
    const card = approval.surface?.kind === "card" ? approval.surface : null;
    return {
      kind: "approval", taskId: approval.id, card: !!card,
      title: card?.title || approval.summary,
      preview: card?.lines.join(" ") || approval.confirmationReason || approval.task,
    };
  }
  const running = tasks.find(task => task.status === "running");
  const turn = session?.activeTurn();
  if (running) {
    // A confirmed foreground dispatch already has a durable running record.
    const extraTurn = turn && !tasks.some(task => task.status === "running" && !task.background);
    return {
      kind: "working", taskId: running.id, title: running.summary,
      step: running.liveStep || (!running.background && turn?.liveStep) || "Working…",
      startedAtMs: running.startedAtMs ?? running.createdAtMs,
      more: store.runningCount() - 1 + (extraTurn ? 1 : 0),
    };
  }
  if (turn) {
    return {
      kind: "working", title: turn.task, step: turn.liveStep || "Working…",
      startedAtMs: turn.startedAtMs, more: 0,
    };
  }
  const result = tasks.find(task => task.unread);
  return result ? {
    kind: "result", taskId: result.id, failed: result.status !== "completed",
    title: result.error || result.surface?.title || result.resultText || result.summary,
  } : null;
}

export function nextCornerUpdate(status: CornerStatus | null, nowMs: number): number {
  const minute = MINUTE_MS - nowMs % MINUTE_MS;
  if (status?.kind !== "working") return minute;
  return Math.min(minute, SECOND_MS - Math.max(0, nowMs - status.startedAtMs) % SECOND_MS);
}

function clean(text: string): string {
  return stripHudMarkdown(text).replace(/\s+/g, " ").trim();
}

export function paintCornerHud(size: ViewportSize, status: CornerStatus | null, now: Date): GrayImage {
  const image = new GrayImage(size.width, size.height, 0);
  const clock = getDefaultMediumFont();
  const font = getDefaultSmallFont();
  const compact = size.height < COMPACT_HEIGHT;
  const top = compact ? COMPACT_TOP : TOP;
  const time = formatClockTime(now);
  image.drawText(clock, LEFT, top, time, BRIGHT);
  const dateX = LEFT + Math.ceil(clock.measureText(time)) + DATE_GAP;
  image.drawText(font, dateX, top + clock.ascent - font.ascent, formatClockDate(now), MUTED);
  if (!status) return image;

  const x = LEFT + TEXT_INSET;
  const width = Math.min(BLOCK_WIDTH, size.width - x - LEFT);
  const start = top + clock.lineHeight + (compact ? COMPACT_BLOCK_GAP : BLOCK_GAP);
  // A two-row bottom switcher can leave the iO even less than its usual 164px.
  const pitch = Math.min(font.lineHeight + ROW_GAP, Math.floor((size.height - start) / MIN_STATUS_ROWS));
  let y = start;
  const row = (text: string, value: number) => {
    image.drawText(font, x, y, truncateText(font, text, width), value);
    y += pitch;
  };

  if (status.kind === "approval") {
    row("! Approval needed", BRIGHT);
    row(clean(status.title), BODY);
    const lines = wrapText(font, clean(status.preview), width);
    const available = Math.floor((size.height - y) / pitch) - 1;
    const count = Math.min(lines.length, MAX_PREVIEW_LINES, available);
    for (let i = 0; i < count; i++) {
      const tail = i === count - 1 && count < lines.length ? "…" : "";
      row(lines[i]! + tail, BODY);
    }
    row("● review", MUTED);
  } else if (status.kind === "working") {
    const more = status.more > 0 ? `   +${status.more} more` : "";
    const timer = formatElapsed(now.getTime() - status.startedAtMs, false).padStart(CLOCK_DIGITS_WITH_SEPARATOR, "0");
    row(`● Hermes   ${timer}${more}`, BRIGHT);
    row(clean(status.title), BODY);
    row(clean(status.step), BODY);
    row("● open", MUTED);
  } else {
    row(`${status.failed ? "!" : "✓"} Hermes   ● view`, BODY);
    row(clean(status.title), BODY);
  }
  image.fillRect(LEFT, start, ACCENT_WIDTH, y - start - pitch + font.lineHeight, ACCENT);
  return image;
}
