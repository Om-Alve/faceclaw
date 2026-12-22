import { requestInWords } from "../assistant/agent-surface";
import {
  formatTaskDuration,
  formatTaskStatusLabel,
  isTerminalTaskStatus,
  needsApproval,
  type BackgroundTaskRecord,
  type BackgroundTaskStore,
} from "../assistant/background-tasks";

/**
 * Pure presentation helpers for phone-side Assistant Activity and
 * continue-on-phone views. NativeScript-free so it runs under plain Node tests.
 */

export type ActivityBannerState = {
  visible: boolean;
  title: string;
  body: string;
  moreSubtitle: string;
};

export type PhoneTaskPresentation = {
  id: string;
  title: string;
  statusLabel: string;
  meta: string;
  body: string;
  hasBody: boolean;
  canConfirm: boolean;
  canCancel: boolean;
  canRetry: boolean;
  canShowSurface: boolean;
  canContinue: boolean;
};

export function summarizeActivityBanner(store: BackgroundTaskStore, nowMs = Date.now()): ActivityBannerState {
  const tasks = store.list();
  const pending = store.pendingApprovalCount();
  const running = store.runningCount();
  const unread = store.unreadCount();
  const top = tasks.find(needsApproval) ?? tasks.find((task) => task.status === "running") ?? tasks.find((task) => task.unread);

  const subtitleParts: string[] = [];
  if (pending > 0) subtitleParts.push(`${pending} to review`);
  if (running > 0) subtitleParts.push(`${running} running`);
  if (unread > 0 && pending === 0) subtitleParts.push(`${unread} new`);
  if (!subtitleParts.length && tasks.length > 0) subtitleParts.push(`${tasks.length} recent`);
  const moreSubtitle = subtitleParts.length
    ? subtitleParts.join(" · ")
    : "Background tasks & continue on phone";

  if (!store.hasAttention() || !top) {
    return { visible: false, title: "", body: "", moreSubtitle };
  }

  let title = "Assistant activity";
  if (pending > 0) {
    title = pending > 1 ? `${pending} Hermes tasks need review`
      : top.status === "awaiting_confirmation" ? "Hermes task needs confirmation" : "Hermes approval ready";
  } else if (running > 0) {
    const elapsed = top.startedAtMs ? ` · ${formatTaskDuration(nowMs - top.startedAtMs)}` : "";
    title = running === 1 ? `Hermes running${elapsed}` : `${running} Hermes tasks running`;
  } else if (unread > 0) {
    title = top.status === "failed"
      ? "Hermes task failed"
      : top.status === "interrupted"
        ? "Hermes task interrupted"
        : "Hermes task finished";
  }

  const body = top.status === "completed" && top.resultText
    ? top.resultText
    : top.error
      ? `${top.summary} — ${top.error}`
      : top.summary;

  return { visible: true, title, body, moreSubtitle };
}

/** Most tasks the phone's main screen lists; the rest are in Activity. */
const NOW_MAX_ROWS = 3;

export type NowState = {
  title: string;
  /** Under the title when there is nothing to list. */
  idleHint: string;
  rows: Array<{ title: string; meta: string }>;
};

/** The top of the phone's main screen: what needs the wearer, then what is running, then what has finished. */
export function summarizeNow(store: BackgroundTaskStore): NowState {
  const tasks = store.list();
  const waiting = tasks.filter(needsApproval);
  const running = tasks.filter((task) => task.status === "running");
  const finished = tasks.filter((task) => task.unread && !waiting.includes(task) && !running.includes(task));
  const listed = [...waiting, ...running, ...finished];

  const parts: string[] = [];
  if (waiting.length) parts.push(waiting.length === 1 ? "1 needs you" : `${waiting.length} need you`);
  if (running.length) parts.push(`${running.length} running`);
  if (finished.length) parts.push(`${finished.length} finished`);

  const rows = listed.slice(0, NOW_MAX_ROWS).map((task) => ({
    title: task.summary,
    meta: needsApproval(task) ? "Needs you"
      : task.status === "running" ? task.liveStep || "Working"
        : formatTaskStatusLabel(task.status),
  }));
  const unlisted = listed.length - rows.length;
  if (unlisted > 0) parts.push(`${unlisted} more in Activity`);
  return {
    title: parts.join(" · ") || "Nothing needs you",
    idleHint: listed.length ? "" : "Say “Hey Even”, or type below",
    rows,
  };
}

export function presentPhoneTask(task: BackgroundTaskRecord, nowMs = Date.now()): PhoneTaskPresentation {
  const statusLabel = task.status === "completed" && needsApproval(task) ? "Approval ready" : formatTaskStatusLabel(task.status);
  const metaParts: string[] = [statusLabel];
  if (task.status === "running" && task.startedAtMs) {
    metaParts.push(formatTaskDuration(nowMs - task.startedAtMs));
  } else if (task.startedAtMs && task.finishedAtMs) {
    metaParts.push(formatTaskDuration(task.finishedAtMs - task.startedAtMs));
  }
  if (task.background) metaParts.push("Background");
  if (task.confirmationReason && task.status === "awaiting_confirmation") {
    metaParts.push(task.confirmationReason);
  }

  const bodyParts: string[] = [];
  const request = requestInWords(task.task);
  if (request !== task.summary) bodyParts.push(request);
  if (task.status === "awaiting_confirmation") {
    bodyParts.push("Once confirmed and sent, Hermes executes its own remote tools directly.");
  }
  if (task.resultText) bodyParts.push(task.resultText);
  if (task.error) bodyParts.push(task.error);
  const body = bodyParts.join("\n\n");

  const terminal = isTerminalTaskStatus(task.status);
  return {
    id: task.id,
    title: task.summary,
    statusLabel,
    meta: metaParts.join(" · "),
    body,
    hasBody: body.length > 0,
    canConfirm: task.status === "awaiting_confirmation",
    canCancel: task.status === "running" || task.status === "awaiting_confirmation",
    canRetry: task.status === "failed" || task.status === "interrupted" || task.status === "cancelled",
    canShowSurface: task.status === "completed" && Boolean(task.surface),
    canContinue: terminal && Boolean(task.hermesSessionId),
  };
}
