import {
  formatTaskDuration,
  formatTaskStatusLabel,
  isTerminalTaskStatus,
  type BackgroundTaskRecord,
  type BackgroundTaskStatus,
  type BackgroundTaskStore,
  type ConfirmationDecision,
} from "../../assistant/background-tasks";
import type { GrayImage } from "../../graphics/image";
import { truncateText } from "../../graphics/textwrap";
import { getDefaultSmallFont } from "../../graphics/ui-fonts";
import { GESTURE_CLICK, GESTURE_DOUBLE_CLICK, GESTURE_SCROLL, gestureHints, type InputEvent } from "../gestures";
import type { Layer, LayerActions, LayerContext } from "../layers";
import { createInputDialogMenu, paintInputDialog, type InputDialogRow } from "./input-dialog";

/** How often running durations refresh while Activity is visible. */
const RUNNING_TICK_MS = 1000;
const LIST_ROW_CHARS = 42;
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
  private selectedTaskId: string | null = null;
  private readonly listMenu = createInputDialogMenu<ActivityListRow>([]);
  private readonly actionMenu = createInputDialogMenu<ActivityActionRow>([]);
  private unsubscribeStore: (() => void) | null = null;
  private ticker: ReturnType<typeof setInterval> | null = null;

  constructor(
    private readonly actions: Pick<LayerActions, "requestRender">,
    private readonly store: BackgroundTaskStore,
    private readonly callbacks: ActivityLayerCallbacks,
  ) {
    this.store.markAllRead();
    this.unsubscribeStore = this.store.onChanged(() => {
      this.syncTicker();
      this.actions.requestRender();
    });
    this.syncTicker();
  }

  paint(_ctx: LayerContext, paintBelow: () => GrayImage): GrayImage {
    const image = paintBelow();
    const tasks = this.store.list();
    if (this.selectedTaskId) {
      const task = this.store.get(this.selectedTaskId);
      if (task) {
        this.paintDetail(image, task);
        return image;
      }
      this.selectedTaskId = null;
    }
    this.paintList(image, tasks);
    return image;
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

  private paintList(image: GrayImage, tasks: readonly BackgroundTaskRecord[]): void {
    const rows = this.buildListRows(tasks);
    this.listMenu.setItems(rows);
    const running = this.store.runningCount();
    const pending = this.store.pendingConfirmationCount();
    const statusParts: string[] = [];
    if (pending > 0) statusParts.push(`${pending} confirm`);
    if (running > 0) statusParts.push(`${running} running`);
    if (!statusParts.length) statusParts.push(tasks.length ? `${tasks.length} recent` : "Idle");

    if (rows.length === 0) {
      paintInputDialog(image, {
        title: "Activity",
        status: statusParts.join(" · "),
        text: "No background tasks yet.\n\nDelegate tasks to Hermes or tap to move a running task to the background.",
        menu: null,
        hint: `${GESTURE_DOUBLE_CLICK} close`,
      });
      return;
    }

    const highlighted = this.listMenu.selectedItem;
    const previewTask = highlighted && highlighted.taskId !== CLEAR_FINISHED_ROW_ID
      ? this.store.get(highlighted.taskId)
      : null;
    const summaryText = previewTask ? previewSummary(previewTask) : "Remove completed, failed, cancelled, and interrupted tasks.";
    paintInputDialog(image, {
      title: "Activity",
      status: statusParts.join(" · "),
      headerRight: gestureHints([[GESTURE_SCROLL, "move"], [GESTURE_CLICK, "open"]]),
      text: summaryText,
      menu: this.listMenu,
    });
  }

  private paintDetail(image: GrayImage, task: BackgroundTaskRecord): void {
    const actions = this.buildActionRows(task);
    this.actionMenu.setItems(actions);
    const duration = taskDurationText(task);
    const bodyLines = [
      ...(task.confirmationReason && task.status === "awaiting_confirmation"
        ? [`Reason: ${task.confirmationReason}`, "Once sent, Hermes runs its own tools directly."]
        : []),
      task.task,
      ...(task.resultText ? [task.resultText] : []),
      ...(task.error && task.status !== "awaiting_confirmation" ? [task.error] : []),
    ];
    paintInputDialog(image, {
      title: `Task · ${formatTaskStatusLabel(task.status)}`,
      status: duration,
      statusValue: task.status === "failed" || task.status === "interrupted" ? 200 : 130,
      text: bodyLines.join("\n"),
      menu: this.actionMenu,
    });
  }

  private handleListInput(event: InputEvent): void {
    const tasks = this.store.list();
    const rows = this.buildListRows(tasks);
    this.listMenu.setItems(rows);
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
        this.selectedTaskId = selected.taskId;
        this.store.markRead(selected.taskId);
        this.actionMenu.select(0);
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
    this.actionMenu.setItems(this.buildActionRows(task));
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
        this.selectedTaskId = null;
        this.actions.requestRender();
        return;
      default:
        return;
    }
  }

  private buildListRows(tasks: readonly BackgroundTaskRecord[]): ActivityListRow[] {
    const font = getDefaultSmallFont();
    const rows: ActivityListRow[] = tasks.map((task) => {
      const glyph = statusGlyph(task.status);
      const timing = taskDurationText(task);
      const suffix = timing ? ` (${timing})` : "";
      const rawLabel = `${glyph} ${task.summary}${suffix}`;
      const label = typeof font?.measureText === "function"
        ? truncateText(font, rawLabel, LIST_ROW_CHARS * 8)
        : rawLabel.slice(0, LIST_ROW_CHARS);
      return {
        taskId: task.id,
        label,
        dim: task.status === "cancelled",
      };
    });
    if (tasks.some((task) => isTerminalTaskStatus(task.status))) {
      rows.push({ taskId: CLEAR_FINISHED_ROW_ID, label: "Clear finished", dim: false });
    }
    return rows;
  }

  private buildActionRows(task: BackgroundTaskRecord): ActivityActionRow[] {
    const backRow: ActivityActionRow = {
      label: "Back",
      dim: false,
      onSelect: () => {
        this.selectedTaskId = null;
        this.actions.requestRender();
      },
    };
    if (task.status === "awaiting_confirmation") {
      return [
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
        backRow,
      ];
    }
    if (task.status === "running") {
      return [
        {
          label: "Cancel task",
          dim: false,
          onSelect: () => {
            this.callbacks.onCancelTask(task.id);
            this.actions.requestRender();
          },
        },
        backRow,
      ];
    }
    const rows: ActivityActionRow[] = [];
    if (task.status === "completed" && task.surface) {
      rows.push({
        label: "View result",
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
  if (task.status === "running" && task.startedAtMs) {
    return formatTaskDuration(Date.now() - task.startedAtMs);
  }
  if (task.startedAtMs && task.finishedAtMs) {
    return formatTaskDuration(task.finishedAtMs - task.startedAtMs);
  }
  return formatTaskStatusLabel(task.status);
}

function previewSummary(task: BackgroundTaskRecord): string {
  if (task.status === "awaiting_confirmation") {
    return `Needs confirmation: ${task.summary}`;
  }
  if (task.status === "running") {
    return `Running: ${task.summary}`;
  }
  if (task.resultText) return task.resultText;
  if (task.error) return task.error;
  return task.summary;
}
