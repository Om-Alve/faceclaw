import { formatElapsed } from "../../apps/timer/timer-model";
import { isApprovalCardSurface, requestInWords } from "../../assistant/agent-surface";
import { stripHudMarkdown } from "../../assistant/hud-text";
import {
  formatTaskDuration,
  formatTaskStatusLabel,
  needsApproval,
  type BackgroundTaskRecord,
  type BackgroundTaskStatus,
  type BackgroundTaskStore,
  type ConfirmationDecision,
} from "../../assistant/background-tasks";
import type { GrayImage } from "../../graphics/image";
import type { Plane } from "../../graphics/plane";
import { GESTURE_CLICK, GESTURE_DOUBLE_CLICK, GESTURE_SCROLL, gestureHints, type InputEvent } from "../gestures";
import { stereoInterface } from "../interface-style";
import type { Layer, LayerActions, LayerContext } from "../layers";
import { createInputDialogMenu, inputDialogParts, paintInputDialog, type InputDialogContent, type InputDialogRow } from "./input-dialog";

/** How often running durations refresh while Activity is visible. */
const RUNNING_TICK_MS = 1000;
const ERROR_VALUE = 200;
const STATUS_VALUE = 130;
const CLEAR_FINISHED_ROW_ID = "__clear_finished__";

type ActivityListRow = InputDialogRow & {
  taskId: string;
};

type ActivityActionRow = InputDialogRow & {
  onSelect: () => void;
};

export type ActivityLayerCallbacks = {
  onResolveConfirmation: (taskId: string, decision: ConfirmationDecision) => void;
  onCancelTask: (taskId: string) => void;
  onRetryTask: (taskId: string) => void;
  onFollowUpTask: (taskId: string) => void;
  onOpenSurface: (taskId: string) => void;
  onClose: () => void;
  onRemoved?: () => void;
};

/**
 * Glasses overlay for inspecting and acting on durable Hermes background tasks
 * and pending confirmations. Scroll selects, click inspects/acts, double-click
 * steps back or closes.
 */
export class ActivityLayer implements Layer {
  private pageIndex = 0;
  private totalPages = 1;
  private selectedTaskId: string | null = null;
  private readonly listMenu = createInputDialogMenu<ActivityListRow>([]);
  private readonly actionMenu = createInputDialogMenu<ActivityActionRow>([]);
  private unsubscribeStore: (() => void) | null = null;
  private ticker: ReturnType<typeof setInterval> | null = null;

  constructor(
    private readonly actions: Pick<LayerActions, "requestRender">,
    private readonly store: BackgroundTaskStore,
    private readonly callbacks: ActivityLayerCallbacks,
    focusTaskId?: string,
  ) {
    this.focus(focusTaskId);
    this.unsubscribeStore = this.store.onChanged(() => {
      this.syncTicker();
      this.actions.requestRender();
    });
    this.syncTicker();
  }

  /** Direct entry reads only the opened result. Guarded cards require review. */
  focus(taskId?: string): void {
    const task = taskId ? this.store.get(taskId) : null;
    this.selectedTaskId = task?.id ?? null;
    this.pageIndex = 0;
    this.totalPages = 1;
    this.actionMenu.select(0);
    if (!task) this.store.markAllRead();
    else if (!needsApproval(task)) this.store.markRead(task.id);
  }

  /** The task whose details are open. */
  openTask(): BackgroundTaskRecord | null {
    return this.selectedTaskId ? this.store.get(this.selectedTaskId) : null;
  }

  get clearsView(): boolean {
    return stereoInterface();
  }

  paint(_ctx: LayerContext, paintBelow: () => GrayImage): GrayImage {
    const image = paintBelow();
    this.showContent((content) => paintInputDialog(image, content));
    return image;
  }

  paintParts(): Plane[] | null {
    return this.showContent((content) => inputDialogParts(content));
  }

  private showContent<T>(show: <R extends InputDialogRow>(content: InputDialogContent<R>) => T): T {
    const tasks = this.store.list();
    if (this.selectedTaskId) {
      const task = this.store.get(this.selectedTaskId);
      if (task) return show(this.detailContent(task));
      this.selectedTaskId = null;
    }
    return show(this.listContent(tasks));
  }

  handleInput(event: InputEvent, _ctx: LayerContext): void {
    if (this.selectedTaskId) {
      this.handleDetailInput(event);
      return;
    }
    this.handleListInput(event);
  }

  onRemoved(): void {
    this.unsubscribeStore?.();
    this.unsubscribeStore = null;
    this.stopTicker();
    this.callbacks.onRemoved?.();
  }

  private listContent(tasks: readonly BackgroundTaskRecord[]): InputDialogContent<ActivityListRow> {
    const rows = this.syncListRows(tasks);
    const running = this.store.runningCount();
    const pending = this.store.pendingApprovalCount();
    const statusParts: string[] = [];
    if (pending > 0) statusParts.push(`! Approval (${pending})`);
    if (running > 0) statusParts.push(`${running} running`);
    if (!statusParts.length) statusParts.push(tasks.length ? `${tasks.length} recent` : "Idle");

    if (rows.length === 0) {
      return {
        title: "Activity",
        icon: "activity",
        status: statusParts.join(" · "),
        text: "No background tasks.\nTap during a Hermes reply to background it.",
        menu: null,
        hint: `${GESTURE_DOUBLE_CLICK} close`,
      };
    }

    const highlighted = this.listMenu.selectedItem;
    const previewTask = highlighted && highlighted.taskId !== CLEAR_FINISHED_ROW_ID
      ? this.store.get(highlighted.taskId)
      : null;
    const summaryText = previewTask ? previewSummary(previewTask) : "Clear finished tasks. Approvals stay.";
    return {
      title: "Activity",
      icon: "activity",
      status: statusParts.join(" · "),
      headerRight: stereoInterface() ? undefined : gestureHints([[GESTURE_SCROLL, "move"], [GESTURE_CLICK, "open"]]),
      text: stripHudMarkdown(summaryText),
      pageIndex: 0,
      menu: this.listMenu,
    };
  }

  private detailContent(task: BackgroundTaskRecord): InputDialogContent<ActivityActionRow> {
    const actions = this.buildActionRows(task);
    this.actionMenu.setItems(this.detailRows(actions));
    const duration = task.status === "running"
      ? formatElapsed(Date.now() - (task.startedAtMs ?? task.createdAtMs), false) : taskDurationText(task);
    const bodyLines = [
      requestInWords(task.task),
      ...(task.confirmationReason && task.status === "awaiting_confirmation"
        ? [task.confirmationReason, "Once sent, Hermes runs its own tools directly."]
        : []),
      ...(task.resultText ? [task.resultText] : []),
      ...(task.error && task.status !== "awaiting_confirmation" ? [task.error] : []),
    ];
    const progress = task.status === "running" && task.liveStep ? `${duration} · ${stripHudMarkdown(task.liveStep)}` : duration;
    return {
      icon: "activity",
      title: isApprovalCardSurface(task.surface) ? "! Approval" : `Task · ${formatTaskStatusLabel(task.status)}`,
      // Stereo has no title for the task's state to go in.
      status: stereoInterface() ? [formatTaskStatusLabel(task.status), progress].filter(Boolean).join(" · ") : progress,
      statusValue: task.status === "failed" || task.status === "interrupted" ? ERROR_VALUE : STATUS_VALUE,
      headerRight: stereoInterface() ? undefined : `${GESTURE_DOUBLE_CLICK} back`,
      text: stripHudMarkdown(bodyLines.join("\n")),
      pageIndex: this.pageIndex,
      baseMenuRows: actions.length,
      onPageInfo: ({ page, pages }) => {
        if (this.pageIndex === page && this.totalPages === pages) return;
        this.pageIndex = page;
        this.totalPages = pages;
        this.actionMenu.setItems(this.detailRows(actions));
      },
      menu: this.actionMenu,
    };
  }

  private handleListInput(event: InputEvent): void {
    const tasks = this.store.list();
    const rows = this.syncListRows(tasks);
    switch (event.type) {
      case "scroll-up":
      case "scroll-down":
        if (rows.length > 0) {
          void this.listMenu.handleInput(event);
          this.actions.requestRender();
        }
        return;
      case "click": {
        const selected = this.listMenu.selectedItem;
        if (!selected) {
          this.callbacks.onClose();
          return;
        }
        if (selected.taskId === CLEAR_FINISHED_ROW_ID) {
          this.store.clearFinished();
          this.listMenu.select(0);
          this.actions.requestRender();
          return;
        }
        this.focus(selected.taskId);
        this.actions.requestRender();
        return;
      }
      case "double-click":
        this.callbacks.onClose();
        return;
      default:
        return;
    }
  }

  private handleDetailInput(event: InputEvent): void {
    const task = this.selectedTaskId ? this.store.get(this.selectedTaskId) : null;
    if (!task) {
      this.selectedTaskId = null;
      this.actions.requestRender();
      return;
    }
    this.actionMenu.setItems(this.detailRows(this.buildActionRows(task)));
    switch (event.type) {
      case "scroll-up":
      case "scroll-down":
        void this.actionMenu.handleInput(event);
        this.actions.requestRender();
        return;
      case "click":
        this.actionMenu.selectedItem?.onSelect();
        return;
      case "double-click":
        this.focus();
        this.actions.requestRender();
        return;
      default:
        return;
    }
  }

  private detailRows(actions: ActivityActionRow[]): ActivityActionRow[] {
    if (this.totalPages <= 1) return actions;
    const next: ActivityActionRow = {
      label: `Next page (${this.pageIndex + 1}/${this.totalPages})`,
      dim: false,
      onSelect: () => {
        this.pageIndex = (this.pageIndex + 1) % this.totalPages;
        this.actions.requestRender();
      },
    };
    return [actions[0]!, next, ...actions.slice(1)];
  }

  private syncListRows(tasks: readonly BackgroundTaskRecord[]): ActivityListRow[] {
    const selected = this.listMenu.selectedItem?.taskId;
    const rows: ActivityListRow[] = tasks.map((task) => {
      const glyph = isApprovalCardSurface(task.surface) ? "[!]" : statusGlyph(task.status);
      const timing = isApprovalCardSurface(task.surface) ? "" : taskDurationText(task);
      const suffix = timing ? ` (${timing})` : "";
      return {
        taskId: task.id,
        label: `${glyph} ${stripHudMarkdown(task.summary)}${suffix}`,
        dim: task.status === "cancelled",
      };
    });
    if (this.store.hasClearable()) {
      rows.push({ taskId: CLEAR_FINISHED_ROW_ID, label: "Clear finished", dim: false });
    }
    const index = rows.findIndex((row) => row.taskId === selected);
    this.listMenu.setItems(rows, index >= 0 ? index : 0);
    return rows;
  }

  private buildActionRows(task: BackgroundTaskRecord): ActivityActionRow[] {
    const backRow: ActivityActionRow = {
      label: "Back",
      dim: false,
      onSelect: () => {
        this.focus();
        this.actions.requestRender();
      },
    };
    // Back comes first where the other rows act on the task, so a stray tap does nothing.
    if (task.status === "awaiting_confirmation") {
      return [
        backRow,
        {
          label: "Send now",
          dim: false,
          onSelect: () => {
            this.callbacks.onClose();
            this.callbacks.onResolveConfirmation(task.id, "confirm");
          },
        },
        {
          label: "Send in background",
          dim: false,
          onSelect: () => {
            this.callbacks.onClose();
            this.callbacks.onResolveConfirmation(task.id, "background");
          },
        },
        {
          label: "Cancel",
          dim: false,
          onSelect: () => {
            this.callbacks.onResolveConfirmation(task.id, "cancel");
            this.selectedTaskId = null;
            this.actions.requestRender();
          },
        },
      ];
    }
    if (task.status === "running") {
      return [
        backRow,
        {
          label: "Cancel task",
          dim: false,
          onSelect: () => {
            this.callbacks.onCancelTask(task.id);
            this.actions.requestRender();
          },
        },
      ];
    }
    const rows: ActivityActionRow[] = [];
    if (task.status === "completed" && task.surface) {
      rows.push({
        label: isApprovalCardSurface(task.surface) ? "Review & approve" : "View result",
        dim: false,
        onSelect: () => {
          this.callbacks.onClose();
          this.callbacks.onOpenSurface(task.id);
        },
      });
    }
    if (task.status === "interrupted" || task.status === "failed" || task.status === "cancelled") {
      rows.push({
        label: "Retry",
        dim: false,
        onSelect: () => {
          this.callbacks.onClose();
          this.callbacks.onRetryTask(task.id);
        },
      });
    }
    rows.push({
      label: "Follow up",
      dim: false,
      onSelect: () => {
        this.callbacks.onClose();
        this.callbacks.onFollowUpTask(task.id);
      },
    });
    rows.push(backRow);
    return rows;
  }

  private syncTicker(): void {
    if (this.store.runningCount() > 0) {
      if (this.ticker === null && typeof setInterval === "function") {
        this.ticker = setInterval(() => this.actions.requestRender(), RUNNING_TICK_MS);
      }
    } else {
      this.stopTicker();
    }
  }

  private stopTicker(): void {
    if (this.ticker !== null && typeof clearInterval === "function") {
      clearInterval(this.ticker);
    }
    this.ticker = null;
  }
}

function statusGlyph(status: BackgroundTaskStatus): string {
  switch (status) {
    case "awaiting_confirmation":
      return "[!]";
    case "running":
      return "[●]";
    case "completed":
      return "[✓]";
    case "failed":
      return "[×]";
    case "interrupted":
      return "[~]";
    case "cancelled":
      return "[-]";
  }
}

function taskDurationText(task: BackgroundTaskRecord): string {
  if (task.status === "running" && task.startedAtMs !== undefined) {
    return formatTaskDuration(Date.now() - task.startedAtMs);
  }
  if (task.startedAtMs !== undefined && task.finishedAtMs !== undefined) {
    return formatTaskDuration(task.finishedAtMs - task.startedAtMs);
  }
  return "";
}

function previewSummary(task: BackgroundTaskRecord): string {
  if (task.status === "awaiting_confirmation") {
    return `Needs confirmation: ${task.summary}`;
  }
  if (task.status === "running") {
    return `Running: ${task.summary}`;
  }
  if (isApprovalCardSurface(task.surface)) return `Approval ready: ${task.surface.title}`;
  if (task.resultText) return task.resultText;
  if (task.error) return task.error;
  return task.summary;
}
