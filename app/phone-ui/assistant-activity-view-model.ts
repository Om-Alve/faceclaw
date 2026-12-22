import { Dialogs, Observable } from "@nativescript/core";
import { assistantModelLabel } from "../assistant/models";
import { assistantBackendSetting } from "../ui/dashboard-settings";
import { shell } from "../ui/shell/shell";
import { presentPhoneTask } from "./assistant-activity-model";

const ELAPSED_REFRESH_MS = 1000;

export type PhoneActivityTaskRow = Observable & {
  id: string;
  title: string;
  meta: string;
  body: string;
  bodyVisibility: "visible" | "collapse";
  confirmVisibility: "visible" | "collapse";
  cancelVisibility: "visible" | "collapse";
  retryVisibility: "visible" | "collapse";
  surfaceVisibility: "visible" | "collapse";
  continueVisibility: "visible" | "collapse";
  onConfirmTap: () => void;
  onBackgroundTap: () => void;
  onCancelTap: () => void;
  onRetryTap: () => void;
  onShowSurfaceTap: () => void;
  onContinueTap: () => void;
};

export type PhoneTranscriptRow = {
  speaker: string;
  text: string;
  rowClass: string;
};

/**
 * View model for the phone Assistant & Activity page:
 * - Lists durable background tasks and pending pre-dispatch confirmations.
 * - Lets the user confirm, background, cancel, retry, re-open a surface, or
 *   continue any session directly from the phone using the shared
 *   AssistantConversations store.
 */
export class AssistantActivityViewModel extends Observable {
  private _draft = "";
  private failure = "";
  private targetRemoved = false;
  private _taskRows: PhoneActivityTaskRow[] = [];
  private _transcriptRows: PhoneTranscriptRow[] = [];
  private _targetTaskId: string | null = null;
  private _targetLabel = "";
  private unsubscribers: Array<() => void> = [];
  private ticker: ReturnType<typeof setInterval> | null = null;

  constructor() {
    super();
    this.attach();
  }

  attach(): void {
    if (this.unsubscribers.length > 0) return;
    const tasks = shell.getBackgroundTasks();
    tasks.markAllRead();
    const convs = shell.getAssistantConversations();
    this.unsubscribers.push(
      tasks.onChanged(() => this.refresh()),
      convs.onChanged(() => this.refresh()),
    );
    this.refresh();
  }

  dispose(): void {
    for (const unsub of this.unsubscribers.splice(0)) unsub();
    this.stopTicker();
  }

  get draft(): string {
    return this._draft;
  }

  set draft(value: string) {
    if (this._draft !== value) {
      this._draft = value;
      if (!value.trim()) this.targetRemoved = false;
      this.notifyPropertyChange("draft", value);
    }
  }

  get taskRows(): PhoneActivityTaskRow[] {
    return this._taskRows;
  }

  get emptyTasksVisibility(): "visible" | "collapse" {
    return this._taskRows.length === 0 ? "visible" : "collapse";
  }

  get transcriptRows(): PhoneTranscriptRow[] {
    return this._transcriptRows;
  }

  get emptyTranscriptVisibility(): "visible" | "collapse" {
    return this._transcriptRows.length === 0 ? "visible" : "collapse";
  }

  get conversationHeader(): string {
    const convs = shell.getAssistantConversations();
    const current = convs.current();
    const modelLabel = assistantBackendSetting.get() === "external"
      ? "External agent"
      : assistantModelLabel(current.model);
    return `${convs.title(current)} · ${modelLabel}`;
  }

  get statusText(): string {
    if (this.failure) return this.failure;
    if (!shell.isAssistantAvailable()) return shell.assistantSetupHint();
    const session = shell.getAssistantConversations().current().session;
    return session?.status ?? "";
  }

  get statusVisibility(): "visible" | "collapse" {
    return this.statusText ? "visible" : "collapse";
  }

  get isTurnActive(): boolean {
    return Boolean(shell.getAssistantConversations().current().session?.isTurnActive());
  }

  get cancelTurnVisibility(): "visible" | "collapse" {
    return this.isTurnActive ? "visible" : "collapse";
  }

  get sendEnabled(): boolean {
    return shell.isAssistantAvailable() && !this.isTurnActive;
  }

  get targetBannerVisibility(): "visible" | "collapse" {
    return this._targetTaskId ? "visible" : "collapse";
  }

  get targetBannerText(): string {
    return this._targetLabel ? `Continuing Hermes session: ${this._targetLabel}` : "";
  }

  onClearTargetTap = (): void => {
    this.failure = "";
    this.targetRemoved = false;
    this._targetTaskId = null;
    this._targetLabel = "";
    this.notifyPropertyChange("targetBannerVisibility", this.targetBannerVisibility);
    this.notifyPropertyChange("targetBannerText", this.targetBannerText);
  };

  onSendTap = (): void => {
    const text = this._draft.trim();
    if (!text || this.targetRemoved) return;
    this.failure = "";
    const failed = (message: string) => { this.failure = message; };
    const sent = this.sendEnabled && (this._targetTaskId
      ? shell.followUpBackgroundTask(this._targetTaskId, text, false, failed)
      : shell.sendToAssistant(text, false, "assistant", false, failed));
    if (sent) {
      this.draft = "";
      this.onClearTargetTap();
    } else if (!this.failure) {
      this.failure = !shell.isAssistantAvailable() ? shell.assistantSetupHint()
        : this.isTurnActive ? "Assistant busy." : "Conversation unavailable.";
    }
    this.refresh();
  };

  onCancelTurnTap = (): void => {
    shell.getAssistantConversations().current().session?.cancel();
    this.refresh();
  };

  onNewSessionTap = (): void => {
    const convs = shell.getAssistantConversations();
    if (convs.create()) {
      this.onClearTargetTap();
      this.refresh();
    }
  };

  onSwitchSessionTap = async (): Promise<void> => {
    const convs = shell.getAssistantConversations();
    const list = [...convs.list()].reverse();
    if (list.length <= 1) return;
    const labels = list.map((item, idx) => `${idx + 1}. ${convs.title(item)}`);
    const picked = await Dialogs.action({
      title: "Assistant sessions",
      cancelButtonText: "Cancel",
      actions: labels,
    });
    const index = labels.indexOf(picked);
    if (index >= 0) {
      convs.select(list[index]!.id);
      this.onClearTargetTap();
      this.refresh();
    }
  };

  onClearFinishedTap = (): void => {
    shell.getBackgroundTasks().clearFinished();
    this.refresh();
  };

  refresh(): void {
    const store = shell.getBackgroundTasks();
    const tasks = store.list();
    if (this._targetTaskId && !store.get(this._targetTaskId)) {
      this.onClearTargetTap();
      this.targetRemoved = Boolean(this.draft.trim());
      this.failure = "Task removed. Choose another session.";
    }
    this._taskRows = tasks.map((task) => {
      const p = presentPhoneTask(task);
      return Object.assign(new Observable(), {
        id: p.id,
        title: p.title,
        meta: p.meta,
        body: p.body,
        bodyVisibility: p.hasBody ? "visible" : "collapse",
        confirmVisibility: p.canConfirm ? "visible" : "collapse",
        cancelVisibility: p.canCancel && !p.canConfirm ? "visible" : "collapse",
        retryVisibility: p.canRetry ? "visible" : "collapse",
        surfaceVisibility: p.canShowSurface ? "visible" : "collapse",
        continueVisibility: p.canContinue ? "visible" : "collapse",
        onConfirmTap: () => {
          this.failure = shell.resolvePendingDelegation(p.id, "confirm", false) ? "" : task.error || "Could not send. Check the task and try again.";
          this.refresh();
        },
        onBackgroundTap: () => {
          this.failure = shell.resolvePendingDelegation(p.id, "background", false) ? "" : task.error || "Could not send. Check the task and try again.";
          this.refresh();
        },
        onCancelTap: () => {
          shell.cancelBackgroundTask(p.id);
          this.refresh();
        },
        onRetryTap: () => {
          this.failure = shell.retryBackgroundTask(p.id, false) ? "" : task.error || "Could not send. Check the task and try again.";
          this.refresh();
        },
        onShowSurfaceTap: () => {
          shell.openBackgroundTaskSurface(p.id);
          this.refresh();
        },
        onContinueTap: () => {
          const convs = shell.getAssistantConversations();
          if (task.conversationId && convs.findById(task.conversationId) && !this.isTurnActive) {
            convs.select(task.conversationId);
          }
          this.failure = "";
          this.targetRemoved = false;
          this._targetTaskId = task.id;
          this._targetLabel = task.summary;
          this.refresh();
        },
      } as const);
    });

    const record = shell.getAssistantConversations().current();
    const transcript = record.session?.transcript ?? record.history?.transcript ?? [];
    this._transcriptRows = transcript
      .filter((entry) => entry.text.trim().length > 0)
      .slice(-40)
      .map((entry) => ({
        speaker: entry.role === "user" ? "You" : "Assistant",
        text: entry.text,
        rowClass: entry.role === "user" ? "conversation-row" : "conversation-row",
      }));

    if (store.runningCount() > 0) this.startTicker();
    else this.stopTicker();

    this.notifyPropertyChange("taskRows", this._taskRows);
    this.notifyPropertyChange("emptyTasksVisibility", this.emptyTasksVisibility);
    this.notifyPropertyChange("transcriptRows", this._transcriptRows);
    this.notifyPropertyChange("emptyTranscriptVisibility", this.emptyTranscriptVisibility);
    this.notifyPropertyChange("conversationHeader", this.conversationHeader);
    this.notifyPropertyChange("statusText", this.statusText);
    this.notifyPropertyChange("statusVisibility", this.statusVisibility);
    this.notifyPropertyChange("isTurnActive", this.isTurnActive);
    this.notifyPropertyChange("cancelTurnVisibility", this.cancelTurnVisibility);
    this.notifyPropertyChange("sendEnabled", this.sendEnabled);
    this.notifyPropertyChange("targetBannerVisibility", this.targetBannerVisibility);
    this.notifyPropertyChange("targetBannerText", this.targetBannerText);
  }

  private startTicker(): void {
    if (this.ticker !== null) return;
    this.ticker = setInterval(() => {
      const store = shell.getBackgroundTasks();
      for (const row of this._taskRows) {
        const task = store.get(row.id);
        if (task?.status === "running") row.set("meta", presentPhoneTask(task).meta);
      }
    }, ELAPSED_REFRESH_MS);
  }

  private stopTicker(): void {
    if (this.ticker !== null) {
      clearInterval(this.ticker);
      this.ticker = null;
    }
  }
}
