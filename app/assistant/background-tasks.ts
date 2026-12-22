import { APPROVAL_EXPIRY_SEC, isApprovalCardSurface, requestInWords, type AgentSurfaceSpec } from "./agent-surface";

/**
 * Durable store for assistant background tasks and pre-dispatch Hermes
 * confirmations. Persisted through an injected storage callback (settings-store
 * in production) without credentials so it runs cleanly under plain Node tests
 * and survives app restarts.
 *
 * Honesty about process restarts: Hermes runs are driven by open HTTP/SSE
 * streams from the phone, and Hermes's OpenAI-compatible API has no server-side
 * task-reattach endpoint. When the phone process restarts, any task that was
 * "running" (or "awaiting_confirmation") is therefore marked "interrupted" on
 * load rather than pretending it is still live.
 */

export const BACKGROUND_TASKS_STORAGE_KEY = "assistant.backgroundTasks";
const MAX_PERSISTED_TASKS = 40;
const SUMMARY_MAX_CHARS = 56;
const ELLIPSIS = "…";

export const INTERRUPTED_RUNNING_ERROR =
  "Interrupted when Faceclaw restarted. Remote Hermes streams cannot reattach after a restart; retry or ask Hermes for status.";
export const INTERRUPTED_CONFIRMATION_ERROR =
  "Interrupted when Faceclaw restarted before confirmation. Nothing was sent to Hermes.";
export const CANCELLED_BEFORE_DISPATCH_ERROR = "Cancelled before sending to Hermes.";
export const CANCELLED_BY_USER_ERROR = "Cancelled by user.";

export type BackgroundTaskStatus =
  | "awaiting_confirmation"
  | "running"
  | "completed"
  | "failed"
  | "cancelled"
  | "interrupted";

export type BackgroundTaskSource = "hermes-delegate" | "hermes-interaction" | "hermes-detached";

export type BackgroundTaskRecord = {
  id: string;
  /** Full task instruction (or formatted tap interaction) for Hermes. */
  task: string;
  /** Compact one-line summary for Activity lists and ambient cards. */
  summary: string;
  status: BackgroundTaskStatus;
  source: BackgroundTaskSource;
  /** Conversation ID in AssistantConversations that owns this task. */
  conversationId: string;
  /** Exact server-side Hermes session ID for session-bound resume and surface taps. */
  hermesSessionId: string;
  /** Whether the user/model requested background execution. */
  background: boolean;
  /** Why pre-dispatch confirmation was requested, when gated. */
  confirmationReason?: string;
  /** What the wearer is asked to confirm, where the instruction itself doesn't show it (a tap on a card). */
  preview?: string;
  approvalExpiresAtMs?: number;
  createdAtMs: number;
  updatedAtMs: number;
  startedAtMs?: number;
  /** Current tool label for the live stream only. Never persisted. */
  liveStep?: string;
  finishedAtMs?: number;
  resultText?: string;
  error?: string;
  surface?: AgentSurfaceSpec | null;
  /** Activity clears ordinary updates. Guarded cards stay unread until opened. */
  unread: boolean;
};

export type ConfirmationDecision = "confirm" | "background" | "cancel";

export type CreateBackgroundTaskInput = {
  id?: string;
  task: string;
  summary?: string;
  status: "awaiting_confirmation" | "running";
  source: BackgroundTaskSource;
  conversationId: string;
  hermesSessionId: string;
  background: boolean;
  confirmationReason?: string;
  preview?: string;
  /** A foreground stream may already have been running before detaching. */
  startedAtMs?: number;
};

type PersistedPayload = {
  version: 1;
  tasks: BackgroundTaskRecord[];
};

const VALID_STATUSES: readonly BackgroundTaskStatus[] = [
  "awaiting_confirmation",
  "running",
  "completed",
  "failed",
  "cancelled",
  "interrupted",
];

const VALID_SOURCES: readonly BackgroundTaskSource[] = [
  "hermes-delegate",
  "hermes-interaction",
  "hermes-detached",
];

export function summarizeTaskLabel(task: string, maxChars = SUMMARY_MAX_CHARS): string {
  const singleLine = requestInWords(task).replace(/\s+/g, " ").trim();
  if (singleLine.length <= maxChars) return singleLine;
  return singleLine.slice(0, Math.max(1, maxChars - ELLIPSIS.length)).trimEnd() + ELLIPSIS;
}

export function needsApproval(task: BackgroundTaskRecord): boolean {
  return task.status === "awaiting_confirmation" ||
    (task.status === "completed" && task.unread && isApprovalCardSurface(task.surface));
}

/** What an approval is for: the card's title, or the task to be confirmed. */
export function approvalTitle(task: BackgroundTaskRecord): string {
  return task.surface?.title ?? task.summary;
}

/** Finished, with no approval still waiting on the wearer. */
function isClearable(task: BackgroundTaskRecord): boolean {
  return isTerminalTaskStatus(task.status) && !needsApproval(task);
}

export function isTerminalTaskStatus(status: BackgroundTaskStatus): boolean {
  return status === "completed" || status === "failed" || status === "cancelled" || status === "interrupted";
}

export function formatTaskDuration(ms: number): string {
  const seconds = Math.max(0, Math.round(ms / 1000));
  if (seconds < 60) return `${seconds}s`;
  const minutes = Math.floor(seconds / 60);
  const remSeconds = seconds % 60;
  if (minutes < 60) return remSeconds > 0 ? `${minutes}m ${remSeconds}s` : `${minutes}m`;
  const hours = Math.floor(minutes / 60);
  const remMinutes = minutes % 60;
  return remMinutes > 0 ? `${hours}h ${remMinutes}m` : `${hours}h`;
}

export function formatTaskStatusLabel(status: BackgroundTaskStatus): string {
  switch (status) {
    case "awaiting_confirmation":
      return "Confirm";
    case "running":
      return "Running";
    case "completed":
      return "Done";
    case "failed":
      return "Failed";
    case "cancelled":
      return "Cancelled";
    case "interrupted":
      return "Interrupted";
  }
}

export class BackgroundTaskStore {
  private readonly tasks: BackgroundTaskRecord[] = [];
  private readonly liveCancels = new Map<string, () => void>();
  private readonly listeners = new Set<() => void>();
  private sequence = 0;
  private expiryTimer: ReturnType<typeof setTimeout> | null = null;

  private expireApprovals(): void {
    const now = this.now();
    let dirty = false;
    for (const task of this.tasks) {
      if (task.approvalExpiresAtMs === undefined || now < task.approvalExpiresAtMs) continue;
      if (task.status === "awaiting_confirmation") {
        task.status = "cancelled";
        task.error = "Confirmation expired.";
        task.updatedAtMs = task.finishedAtMs = now;
      }
      task.surface = null;
      task.unread = false;
      delete task.approvalExpiresAtMs;
      dirty = true;
    }
    if (dirty) this.changed();
  }

  private scheduleExpiry(): void {
    if (this.expiryTimer !== null) clearTimeout(this.expiryTimer);
    const next = Math.min(...this.tasks.map(task => task.approvalExpiresAtMs ?? Infinity));
    if (!Number.isFinite(next) || !this.listeners.size || typeof setTimeout !== "function") return;
    this.expiryTimer = setTimeout(() => {
      this.expiryTimer = null;
      this.expireApprovals();
      this.scheduleExpiry();
    }, Math.max(0, next - this.now()));
    (this.expiryTimer as unknown as { unref?: () => void }).unref?.();
  }

  constructor(
    private readonly persist: (value: string) => void = () => {},
    saved = "",
    private readonly now: () => number = Date.now,
  ) {
    let recovered = false;
    if (saved) {
      try {
        const parsed = JSON.parse(saved) as Partial<PersistedPayload>;
        if (Array.isArray(parsed.tasks)) {
          const ts = this.now();
          for (const raw of parsed.tasks) {
            const record = sanitizeRecord(raw);
            if (!record) continue;
            if (record.status === "running") {
              record.status = "interrupted";
              record.updatedAtMs = ts;
              record.finishedAtMs = ts;
              record.error = INTERRUPTED_RUNNING_ERROR;
              record.unread = true;
              recovered = true;
            } else if (record.status === "awaiting_confirmation") {
              record.status = "interrupted";
              record.updatedAtMs = ts;
              record.finishedAtMs = ts;
              record.error = INTERRUPTED_CONFIRMATION_ERROR;
              record.unread = true;
              recovered = true;
            } else if (record.status === "completed") {
              bindDeadline(record);
            }
            if (record.approvalExpiresAtMs !== undefined && ts >= record.approvalExpiresAtMs) {
              delete record.approvalExpiresAtMs;
              record.surface = null;
              record.unread = false;
              recovered = true;
            }
            this.tasks.push(record);
          }
          this.trim();
        }
      } catch {
        // Ignore corrupt or uninitialized persisted JSON.
      }
    }
    if (recovered) {
      this.save();
    }
  }

  onChanged(listener: () => void): () => void {
    this.listeners.add(listener);
    this.scheduleExpiry();
    return () => this.listeners.delete(listener);
  }

  /** Approvals first, then running tasks and recent results, newest first within each group. */
  list(): readonly BackgroundTaskRecord[] {
    this.expireApprovals();
    return [...this.tasks].sort((a, b) => {
      const rankDiff = statusSortRank(a) - statusSortRank(b);
      if (rankDiff !== 0) return rankDiff;
      return b.updatedAtMs - a.updatedAtMs;
    });
  }

  get(id: string): BackgroundTaskRecord | null {
    this.expireApprovals();
    return this.tasks.find((task) => task.id === id) ?? null;
  }

  runningCount(): number {
    return this.tasks.filter((task) => task.status === "running").length;
  }

  pendingConfirmationCount(): number {
    this.expireApprovals();
    return this.tasks.filter((task) => task.status === "awaiting_confirmation").length;
  }

  /** Pending local confirmations plus unread completed tasks carrying a guarded approval card. */
  pendingApprovalCount(): number {
    this.expireApprovals();
    return this.tasks.filter(needsApproval).length;
  }

  attentionCount(): number {
    this.expireApprovals();
    return this.tasks.filter((task) => task.unread || !isTerminalTaskStatus(task.status)).length;
  }

  unreadCount(): number {
    this.expireApprovals();
    return this.tasks.filter((task) => task.unread).length;
  }

  activeCount(): number {
    this.expireApprovals();
    return this.tasks.filter((task) => task.status === "running" || task.status === "awaiting_confirmation").length;
  }

  /** True when the glasses chrome or System menu should surface an unobtrusive Activity cue. */
  hasAttention(): boolean {
    return this.attentionCount() > 0;
  }

  createTask(input: CreateBackgroundTaskInput): BackgroundTaskRecord {
    const ts = this.now();
    const id = input.id?.trim() || `task-${ts.toString(36)}-${(++this.sequence).toString(36)}`;
    const record: BackgroundTaskRecord = {
      id,
      task: input.task.trim(),
      summary: input.summary?.trim() || summarizeTaskLabel(input.task),
      status: input.status,
      source: input.source,
      conversationId: input.conversationId,
      hermesSessionId: input.hermesSessionId,
      background: input.background,
      ...(input.confirmationReason ? { confirmationReason: input.confirmationReason } : {}),
      ...(input.preview ? { preview: input.preview } : {}),
      createdAtMs: ts,
      updatedAtMs: ts,
      ...(input.status === "running" ? { startedAtMs: input.startedAtMs ?? ts } : {}),
      unread: input.status === "awaiting_confirmation",
    };
    bindDeadline(record);
    this.tasks.unshift(record);
    this.trim();
    this.changed();
    return record;
  }

  setLiveStep(id: string, label: string): void {
    const task = this.get(id);
    if (!task || task.status !== "running" || task.liveStep === label) return;
    task.liveStep = label;
    this.notify();
  }

  attachLiveCancel(id: string, cancel: () => void): void {
    const task = this.get(id);
    if (!task || task.status !== "running") return;
    this.liveCancels.set(id, cancel);
  }

  reportDispatchError(id: string, message: string): void {
    const task = this.get(id);
    if (!task) return;
    task.error = message;
    this.changed();
  }

  requestRetryConfirmation(id: string, reason: string): boolean {
    const task = this.get(id);
    if (!task || !isTerminalTaskStatus(task.status) || task.status === "completed") return false;
    task.status = "awaiting_confirmation";
    bindDeadline(task, this.now());
    task.confirmationReason = reason;
    task.error = undefined;
    task.startedAtMs = undefined;
    task.updatedAtMs = this.now();
    task.unread = true;
    task.finishedAtMs = undefined;
    this.changed();
    return true;
  }

  /** Replace the instruction on an awaiting_confirmation task (e.g. after a voice edit). */
  updatePendingTask(id: string, updatedTask: string, preview?: string): boolean {
    const task = this.get(id);
    const trimmed = updatedTask.trim();
    if (!task || task.status !== "awaiting_confirmation" || !trimmed) return false;
    task.task = trimmed;
    if (preview) task.preview = preview;
    else task.summary = summarizeTaskLabel(trimmed);
    task.updatedAtMs = this.now();
    this.changed();
    return true;
  }

  /** Transition an awaiting_confirmation (or existing) task to running with its assigned Hermes session. */
  markRunning(id: string, options: { hermesSessionId?: string; background?: boolean; source?: BackgroundTaskSource } = {}): BackgroundTaskRecord | null {
    const task = this.get(id);
    if (!task) return null;
    const ts = this.now();
    if (task.status !== "running") task.startedAtMs = ts;
    delete task.approvalExpiresAtMs;
    task.status = "running";
    if (options.hermesSessionId) task.hermesSessionId = options.hermesSessionId;
    if (options.background !== undefined) task.background = options.background;
    if (options.source) task.source = options.source;
    task.updatedAtMs = ts;
    task.finishedAtMs = undefined;
    task.error = undefined;
    task.unread = false;
    this.changed();
    return task;
  }

  markCompleted(
    id: string,
    resultText: string,
    surface: AgentSurfaceSpec | null = null,
    hermesSessionId?: string,
  ): BackgroundTaskRecord | null {
    const task = this.get(id);
    if (!task || isTerminalTaskStatus(task.status)) return null;
    this.liveCancels.delete(id);
    delete task.liveStep;
    const ts = this.now();
    delete task.approvalExpiresAtMs;
    task.status = "completed";
    if (hermesSessionId) task.hermesSessionId = hermesSessionId;
    task.resultText = resultText;
    task.surface = surface ?? null;
    task.error = undefined;
    task.updatedAtMs = ts;
    task.finishedAtMs = ts;
    task.unread = true;
    bindDeadline(task);
    this.changed();
    return task;
  }

  markFailed(id: string, error: string, hermesSessionId?: string): BackgroundTaskRecord | null {
    const task = this.get(id);
    if (!task || isTerminalTaskStatus(task.status)) return null;
    this.liveCancels.delete(id);
    delete task.liveStep;
    const ts = this.now();
    delete task.approvalExpiresAtMs;
    task.status = "failed";
    if (hermesSessionId) task.hermesSessionId = hermesSessionId;
    task.error = error;
    task.updatedAtMs = ts;
    task.finishedAtMs = ts;
    task.unread = true;
    this.changed();
    return task;
  }

  /** Cancel a running or awaiting_confirmation task, aborting any live Hermes stream. */
  cancelTask(id: string): boolean {
    const task = this.get(id);
    if (!task) return false;
    const pending = task.status === "awaiting_confirmation";
    if (!pending && task.status !== "running") return false;
    const cancel = this.liveCancels.get(id);
    this.liveCancels.delete(id);
    delete task.liveStep;
    const ts = this.now();
    delete task.approvalExpiresAtMs;
    task.status = "cancelled";
    task.error = pending ? CANCELLED_BEFORE_DISPATCH_ERROR : CANCELLED_BY_USER_ERROR;
    task.updatedAtMs = ts;
    task.finishedAtMs = ts;
    task.unread = false;
    this.changed();
    try {
      cancel?.();
    } catch (error) {
      console.warn("background task cancel failed", error);
    }
    return true;
  }

  /**
   * Called when the shell actually mounts a result, including after deferred
   * capture. An approval stays open until it is answered (retireApproval).
   */
  markSurfaceRead(surface: AgentSurfaceSpec): void {
    if (isApprovalCardSurface(surface)) return;
    const task = this.tasks.find((item) => item.surface === surface);
    if (task) this.markRead(task.id);
  }

  /** Retire a single-use surface without removing the task or its transcript. */
  retireApproval(surface: AgentSurfaceSpec): void {
    if (!isApprovalCardSurface(surface)) return;
    const task = this.tasks.find((item) => item.surface === surface);
    if (!task) return;
    delete task.approvalExpiresAtMs;
    task.surface = null;
    task.unread = false;
    this.changed();
  }

  markRead(id: string): void {
    const task = this.get(id);
    if (!task || !task.unread) return;
    task.unread = false;
    this.changed();
  }

  markAllRead(): void {
    let dirty = false;
    for (const task of this.tasks) {
      if (task.unread && !needsApproval(task)) {
        task.unread = false;
        dirty = true;
      }
    }
    if (dirty) this.changed();
  }

  removeTask(id: string): boolean {
    const index = this.tasks.findIndex((task) => task.id === id);
    if (index < 0) return false;
    const task = this.tasks[index]!;
    if (task.status === "running" || task.status === "awaiting_confirmation") {
      this.cancelTask(id);
    }
    const afterIndex = this.tasks.findIndex((item) => item.id === id);
    if (afterIndex >= 0) this.tasks.splice(afterIndex, 1);
    this.changed();
    return true;
  }

  /** Whether "Clear finished" has anything to clear. */
  hasClearable(): boolean {
    this.expireApprovals();
    return this.tasks.some(isClearable);
  }

  clearFinished(): number {
    this.expireApprovals();
    const before = this.tasks.length;
    for (let i = this.tasks.length - 1; i >= 0; i--) {
      if (isClearable(this.tasks[i]!)) {
        this.tasks.splice(i, 1);
      }
    }
    const removed = before - this.tasks.length;
    if (removed > 0) this.changed();
    return removed;
  }

  private trim(): void {
    if (this.tasks.length <= MAX_PERSISTED_TASKS) return;
    // Drop oldest terminal tasks first, never dropping active tasks or ones awaiting approval.
    const ordered = this.list();
    const keepIds = new Set<string>();
    for (const task of ordered) {
      if (!isClearable(task) || keepIds.size < MAX_PERSISTED_TASKS) {
        keepIds.add(task.id);
      }
    }
    for (let i = this.tasks.length - 1; i >= 0; i--) {
      if (!keepIds.has(this.tasks[i]!.id)) {
        this.tasks.splice(i, 1);
      }
    }
  }

  private save(): void {
    const payload: PersistedPayload = { version: 1, tasks: this.tasks };
    try {
      this.persist(JSON.stringify(payload, (key, value: unknown) => key === "liveStep" ? undefined : value));
    } catch (error) {
      console.warn("background task persist failed", error);
    }
  }

  private changed(): void {
    this.scheduleExpiry();
    this.save();
    this.notify();
  }

  private notify(): void {
    for (const listener of Array.from(this.listeners)) {
      try {
        listener();
      } catch (error) {
        console.warn("background task listener failed", error);
      }
    }
  }
}

const MS_PER_SECOND = 1000;

// The persisted completion timestamp also anchors cards saved by older versions.
const deadlines = new WeakMap<AgentSurfaceSpec, number>();

export function approvalDeadline(surface: AgentSurfaceSpec, now: number, saved?: number): number | null {
  if (surface.kind !== "card" || surface.expiresInSec === undefined) return null;
  const deadline = Math.min(deadlines.get(surface) ?? Infinity, saved ?? Infinity, now + surface.expiresInSec * MS_PER_SECOND);
  deadlines.set(surface, deadline);
  return deadline;
}

function bindDeadline(task: BackgroundTaskRecord, start = task.createdAtMs): void {
  if (task.status === "awaiting_confirmation") {
    task.approvalExpiresAtMs = start + APPROVAL_EXPIRY_SEC * MS_PER_SECOND;
  } else if (task.surface) {
    task.approvalExpiresAtMs = approvalDeadline(task.surface, task.finishedAtMs ?? task.updatedAtMs, task.approvalExpiresAtMs) ?? undefined;
  }
}

function statusSortRank(task: BackgroundTaskRecord): number {
  if (needsApproval(task)) return 0;
  return task.status === "running" ? 1 : 2;
}

function sanitizeRecord(raw: unknown): BackgroundTaskRecord | null {
  if (!raw || typeof raw !== "object") return null;
  const item = raw as Record<string, unknown>;
  if (typeof item.id !== "string" || !item.id.trim()) return null;
  if (typeof item.task !== "string" || !item.task.trim()) return null;
  if (!VALID_STATUSES.includes(item.status as BackgroundTaskStatus)) return null;
  if (!VALID_SOURCES.includes(item.source as BackgroundTaskSource)) return null;
  const createdAtMs = typeof item.createdAtMs === "number" && Number.isFinite(item.createdAtMs) ? item.createdAtMs : Date.now();
  const updatedAtMs = typeof item.updatedAtMs === "number" && Number.isFinite(item.updatedAtMs) ? item.updatedAtMs : createdAtMs;
  return {
    id: item.id,
    task: item.task,
    summary: typeof item.summary === "string" && item.summary.trim() ? item.summary.trim() : summarizeTaskLabel(item.task),
    status: item.status as BackgroundTaskStatus,
    source: item.source as BackgroundTaskSource,
    conversationId: typeof item.conversationId === "string" ? item.conversationId : "",
    hermesSessionId: typeof item.hermesSessionId === "string" ? item.hermesSessionId : "",
    background: item.background === true,
    ...(typeof item.confirmationReason === "string" && item.confirmationReason ? { confirmationReason: item.confirmationReason } : {}),
    ...(typeof item.preview === "string" && item.preview ? { preview: item.preview } : {}),
    createdAtMs,
    updatedAtMs,
    ...(item.status === "completed" && typeof item.approvalExpiresAtMs === "number" && Number.isFinite(item.approvalExpiresAtMs)
      ? { approvalExpiresAtMs: item.approvalExpiresAtMs } : {}),
    ...(typeof item.startedAtMs === "number" && Number.isFinite(item.startedAtMs) ? { startedAtMs: item.startedAtMs } : {}),
    ...(typeof item.finishedAtMs === "number" && Number.isFinite(item.finishedAtMs) ? { finishedAtMs: item.finishedAtMs } : {}),
    ...(typeof item.resultText === "string" ? { resultText: item.resultText } : {}),
    ...(typeof item.error === "string" ? { error: item.error } : {}),
    ...(item.surface && typeof item.surface === "object" ? { surface: item.surface as AgentSurfaceSpec } : {}),
    unread: item.unread === true,
  };
}
