import { stripHudMarkdown } from "./hud-text";
import { approvalTitle, needsApproval, type BackgroundTaskRecord } from "./background-tasks";

/** What a Hermes task is at, as the mark before its line shows it. */
export type TaskLineState = "approval" | "failed" | "answer" | "working";

/** The one line the home screen has for all of Hermes's tasks. */
export type TaskLine = {
  taskId: string;
  state: TaskLineState;
  text: string;
  /** How long it has been at it, from the first full minute. */
  elapsed: string;
  /** How many other tasks are running or waiting for the wearer. */
  more: number;
};

const MS_PER_MINUTE = 60_000;
const MINUTES_PER_HOUR = 60;

/** The order in which tasks get the line. */
const PRIORITY: readonly TaskLineState[] = ["approval", "failed", "answer", "working"];

function stateOf(task: BackgroundTaskRecord): TaskLineState | null {
  if (needsApproval(task)) return "approval";
  if (task.status === "running") return "working";
  if (!task.unread) return null;
  if (task.status === "completed") return "answer";
  return task.status === "failed" || task.status === "interrupted" ? "failed" : null;
}

/** The first sentence of an answer: Hermes is asked to open with the outcome. */
export function answerHeadline(text: string): string {
  const line = stripHudMarkdown(text).split("\n").map((part) => part.trim()).find(Boolean) ?? "";
  return (/^.+?[.!?](?=\s|$)/.exec(line)?.[0] ?? line).replace(/\.$/, "");
}

function textOf(task: BackgroundTaskRecord, state: TaskLineState): string {
  const name = stripHudMarkdown(task.summary);
  switch (state) {
    case "approval":
      return `Approve: ${stripHudMarkdown(approvalTitle(task))}`;
    case "failed":
      return `${task.status === "interrupted" ? "Interrupted" : "Failed"}: ${name}`;
    case "answer":
      return answerHeadline(task.resultText ?? "") || name;
    case "working":
      return (task.liveStep ?? "").replace(/[.…]+$/, "") || name;
  }
}

function elapsedOf(task: BackgroundTaskRecord, nowMs: number): string {
  const minutes = Math.floor((nowMs - (task.startedAtMs ?? task.createdAtMs)) / MS_PER_MINUTE);
  if (minutes < 1) return "";
  return minutes < MINUTES_PER_HOUR ? `${minutes}m` : `${Math.floor(minutes / MINUTES_PER_HOUR)}h`;
}

/** The task that matters most, the latest of its kind; null when none is running or waiting for the wearer. */
export function taskLine(tasks: readonly BackgroundTaskRecord[], nowMs: number): TaskLine | null {
  let best: { task: BackgroundTaskRecord; state: TaskLineState } | null = null;
  let count = 0;
  for (const task of tasks) {
    const state = stateOf(task);
    if (!state) continue;
    count++;
    const order = best ? PRIORITY.indexOf(state) - PRIORITY.indexOf(best.state) : -1;
    if (order < 0 || (order === 0 && task.updatedAtMs > best!.task.updatedAtMs)) best = { task, state };
  }
  if (!best) return null;
  const { task, state } = best;
  return { taskId: task.id, state, text: textOf(task, state), elapsed: state === "working" ? elapsedOf(task, nowMs) : "", more: count - 1 };
}
