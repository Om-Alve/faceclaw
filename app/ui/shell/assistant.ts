import { SURFACE_DRAWING_ACTIVITY } from "../../assistant/agent-surface";
import { stripHudMarkdown } from "../../assistant/hud-text";
import { formatElapsedBadge, formatToolActivityLabel } from "../../assistant/progress-labels";
import type { AssistantTurnMeta } from "../../assistant/types";
import { type GrayImage } from "../../graphics/image";
import { type Plane } from "../../graphics/plane";
import { GESTURE_CLICK, GESTURE_DOUBLE_CLICK, gestureHints, type InputEvent } from "../gestures";
import { stereoInterface } from "../interface-style";
import { Layer, type LayerActions, type LayerContext } from "../layers";
import { createInputDialogMenu, inputDialogParts, paintInputDialog, type InputDialogContent, type InputDialogRow } from "./input-dialog";
import { type ListeningContent, listeningViewParts, paintListening } from "./notice-view";

/** How often the elapsed progress counter refreshes while a turn is running. */
const ELAPSED_TICK_MS = 1000;
/** A Hermes task that has been silent for this long goes on in the background, off the lens. */
const HAND_OFF_MS = 5000;
/** As above once its card has started to arrive, of which nothing can be shown until it is whole. */
const DRAWING_HAND_OFF_MS = 20_000;
/** Most contextual quick actions appended below Done / Follow-up so the dialog stays compact. */
const MAX_QUICK_ACTIONS = 2;

const FOLLOW_UP_ROW = 1;
const STANDARD_ACTIONS = 2;
const STATUS_VALUE = 130;
const ERROR_VALUE = 200;
const FAST_PATH_VALUE = 185;

export type AssistantQuickAction = {
  id: string;
  label: string;
  onSelect: () => void;
};

type AssistantMenuRow = InputDialogRow & {
  onSelect: () => void;
};

/** thinking: turn running; done/error: finished, showing Done / Follow-up + contextual actions. */
type AssistantPhase = "thinking" | "done" | "error";

export type AssistantLayerCallbacks = {
  /** Record another utterance and continue this conversation. */
  onFollowUp: () => void;
  /** Abort the in-flight turn (double-click while thinking). */
  onCancel: () => void;
  /** Move a waiting Hermes delegation to the background (click while it runs). */
  onBackground?: () => void;
  /** The user closed the overlay (Done). */
  onClose: () => void;
  /** The layer left the stack by any path (Done, or the screen sleeping). */
  onRemoved?: () => void;
};

/**
 * The assistant overlay: streamed reply text with readable progress status,
 * elapsed/fast-path timing in the header, and a contextual Done / Follow-up
 * menu once the turn ends. Double-click cancels an in-flight turn.
 */
export class AssistantLayer implements Layer {
  get acceptsDirectional(): boolean {
    return this.phase !== "thinking" && this.totalPages > 1;
  }

  private phase: AssistantPhase = "thinking";
  private replyText = "";
  private errorText = "";
  /** What the wearer asked, shown while there is no reply yet. */
  private request = "";
  private status = "Thinking...";
  /** The turn is waiting on a Hermes delegation that can move to the background. */
  private canBackground = false;
  private turnStartedAtMs = Date.now();
  private elapsedTicker: ReturnType<typeof setInterval> | null = null;
  private handOffTimer: ReturnType<typeof setTimeout> | null = null;
  private turnMeta: AssistantTurnMeta | null = null;
  private quickActions: AssistantQuickAction[] = [];
  private pageIndex = 0;
  private totalPages = 1;
  private readonly menu = createInputDialogMenu<AssistantMenuRow>(this.buildMenuRows());

  constructor(
    private readonly actions: LayerActions,
    private readonly callbacks: AssistantLayerCallbacks,
  ) {}

  /** Shell: a new turn (initial utterance or follow-up) is starting. */
  startTurn(request = ""): void {
    this.stopHandOff();
    this.phase = "thinking";
    this.request = request;
    this.canBackground = false;
    this.replyText = "";
    this.errorText = "";
    this.status = "Thinking...";
    this.turnStartedAtMs = Date.now();
    this.turnMeta = null;
    this.quickActions = [];
    this.pageIndex = 0;
    this.totalPages = 1;
    this.syncMenuRows();
    this.menu.select(0);
    this.startElapsedTicker();
    this.actions.requestRender();
  }

  onTextDelta(_delta: string, textSoFar: string): void {
    this.replyText = textSoFar;
    // Its answer is arriving: that is worth staying for.
    this.startHandOff();
    if (this.phase === "thinking") {
      this.status = textSoFar.trim() ? "Replying..." : "Thinking...";
    }
    this.actions.requestRender();
  }

  onToolActivity(label: string): void {
    if (this.phase === "thinking") this.status = formatToolActivityLabel(label);
    if (label === SURFACE_DRAWING_ACTIVITY) this.startHandOff(DRAWING_HAND_OFF_MS);
    this.actions.requestRender();
  }

  /** Shell: the turn is now waiting on a Hermes delegation that can be backgrounded. */
  setCanBackground(canBackground: boolean): void {
    this.canBackground = canBackground;
    this.startHandOff();
    this.actions.requestRender();
  }

  /** Shell: attach fast-path timing / domain metadata for header feedback. */
  setTurnMeta(meta: AssistantTurnMeta): void {
    this.turnMeta = { ...this.turnMeta, ...meta };
    this.actions.requestRender();
  }

  /** Shell: contextual follow-up actions shown below Done / Follow-up once finished. */
  setQuickActions(actions: readonly AssistantQuickAction[]): void {
    this.quickActions = actions.slice(0, MAX_QUICK_ACTIONS);
    this.syncMenuRows();
    this.actions.requestRender();
  }

  onTurnDone(): void {
    this.stopHandOff();
    this.phase = "done";
    this.canBackground = false;
    this.errorText = "";
    this.pageIndex = 0;
    this.totalPages = 1;
    this.stopElapsedTicker();
    this.status = this.replyText.trim()
      ? (this.turnMeta?.fastPath ? "Instant" : "")
      : "(no reply)";
    this.syncMenuRows();
    this.menu.select(0);
    this.actions.requestRender();
  }

  onError(message: string): void {
    this.stopHandOff();
    this.phase = "error";
    this.canBackground = false;
    this.pageIndex = 0;
    this.totalPages = 1;
    this.stopElapsedTicker();
    this.status = "Error";
    this.errorText = message.trim();
    this.syncMenuRows();
    this.menu.select(0);
    this.actions.requestRender();
  }

  /** Stereo answers with nothing else in view, as it listened. */
  get clearsView(): boolean {
    return stereoInterface();
  }

  paint(_ctx: LayerContext, paintBelow: () => GrayImage): GrayImage {
    const image = paintBelow();
    const { listening, dialog } = this.content();
    if (listening) paintListening(image, listening);
    else paintInputDialog(image, dialog);
    return image;
  }

  paintParts(): Plane[] | null {
    const { listening, dialog } = this.content();
    return listening ? listeningViewParts(listening) : inputDialogParts(dialog);
  }

  /** What to show: the listening view until there is a reply, then the reply. */
  private content(): { listening: ListeningContent; dialog?: undefined } | { listening?: undefined; dialog: InputDialogContent<AssistantMenuRow> } {
    const inMenu = this.phase !== "thinking";

    const cleanReply = stripHudMarkdown(this.replyText);
    const cleanError = stripHudMarkdown(this.errorText).trim();
    const bodyText =
      this.phase === "error"
        ? cleanReply.trim() && cleanError
          ? `${cleanReply.trim()}\n\nError: ${cleanError}`
          : cleanReply.trim() || cleanError
        : cleanReply;
    const hint = this.backgroundable()
      ? gestureHints([[GESTURE_CLICK, "background"], [GESTURE_DOUBLE_CLICK, "cancel"]])
      : `${GESTURE_DOUBLE_CLICK} cancel`;
    if (!inMenu && !cleanReply.trim()) {
      // Carries on from the listening view, with the wearer's words in place.
      return { listening: {
        status: stripHudMarkdown(this.status),
        words: this.request,
        wordsMuted: true,
        badge: this.headerRightText(),
        hint,
      } };
    }
    const headerRight = () => this.headerRightText();
    return { dialog: {
      title: this.phase === "thinking" ? "Assistant ●" : "Assistant",
      status: stripHudMarkdown(this.status),
      statusValue: this.phase === "error" ? ERROR_VALUE : STATUS_VALUE,
      get headerRight() { return headerRight(); },
      headerRightValue: this.turnMeta?.fastPath ? FAST_PATH_VALUE : STATUS_VALUE,
      text: bodyText,
      menu: inMenu ? this.menu : null,
      pageIndex: inMenu ? this.pageIndex : undefined,
      baseMenuRows: inMenu ? STANDARD_ACTIONS + this.quickActions.length : undefined,
      onPageInfo: ({ page, pages }) => {
        if (this.phase === "thinking") return;
        const changed = pages !== this.totalPages || page !== this.pageIndex;
        this.pageIndex = page;
        this.totalPages = pages;
        if (changed) this.syncMenuRows();
      },
      hint: inMenu ? undefined : hint,
    } };
  }

  /** Stop the turn in progress and say so. */
  cancelTurn(): void {
    if (this.phase !== "thinking") return;
    this.stopHandOff();
    this.stopElapsedTicker();
    this.callbacks.onCancel();
    this.phase = "done";
    this.errorText = "";
    this.status = "Cancelled";
    this.syncMenuRows();
    this.menu.select(0);
    this.actions.requestRender();
  }

  handleInput(event: InputEvent, _ctx: LayerContext): void {
    if (this.phase === "thinking") {
      if (event.type === "click" && this.backgroundable()) {
        this.background();
        return;
      }
      if (event.type === "double-click") {
        this.cancelTurn();
      }
      return;
    }
    // done / error: Done / Follow-up + contextual actions.
    switch (event.type) {
      case "swipe-up":
      case "swipe-down":
        this.menu.moveSelection(event.type === "swipe-up" ? -1 : 1);
        this.actions.requestRender();
        return;
      case "scroll-up":
      case "scroll-down":
        void this.menu.handleInput(event);
        this.actions.requestRender();
        return;
      case "click": {
        const selected = this.menu.selectedItem;
        if (selected) {
          selected.onSelect();
        } else if (this.menu.selectedIndex === FOLLOW_UP_ROW) {
          this.callbacks.onFollowUp();
        } else {
          this.callbacks.onClose();
        }
        return;
      }
      case "swipe-left":
      case "swipe-right":
        if (this.totalPages > 1) this.movePage(event.type === "swipe-left" ? 1 : -1);
        return;
      case "double-click":
        this.callbacks.onClose();
        return;
      default:
        return;
    }
  }

  private movePage(delta: number): void {
    this.pageIndex = (this.pageIndex + delta + this.totalPages) % this.totalPages;
    this.syncMenuRows();
    this.actions.requestRender();
  }

  private buildMenuRows(): AssistantMenuRow[] {
    const rows: AssistantMenuRow[] = [
      { label: "Done", dim: false, onSelect: () => this.callbacks.onClose() },
      { label: "Follow-up", dim: false, onSelect: () => this.callbacks.onFollowUp() },
    ];
    if (this.phase !== "thinking" && this.totalPages > 1) {
      rows.push({
        label: `Next page (${this.pageIndex + 1}/${this.totalPages})`,
        dim: false,
        onSelect: () => this.movePage(1),
      });
    }
    for (const action of this.quickActions) {
      rows.push({ label: action.label, dim: false, onSelect: action.onSelect });
    }
    return rows;
  }

  private syncMenuRows(): void {
    this.menu.setItems?.(this.buildMenuRows());
  }

  private headerRightText(): string {
    if (this.phase === "thinking") {
      return formatElapsedBadge(Date.now() - this.turnStartedAtMs, false);
    }
    if (this.totalPages > 1) {
      return `${this.pageIndex + 1}/${this.totalPages}`;
    }
    if (this.turnMeta?.fastPath && typeof this.turnMeta.elapsedMs === "number") {
      return formatElapsedBadge(this.turnMeta.elapsedMs, true);
    }
    return "";
  }

  private startElapsedTicker(): void {
    this.stopElapsedTicker();
    if (typeof setInterval !== "function") return;
    this.elapsedTicker = setInterval(() => {
      if (this.phase !== "thinking") {
        this.stopElapsedTicker();
        return;
      }
      if (formatElapsedBadge(Date.now() - this.turnStartedAtMs)) {
        this.actions.requestRender();
      }
    }, ELAPSED_TICK_MS);
  }

  private stopElapsedTicker(): void {
    if (this.elapsedTicker !== null && typeof clearInterval === "function") {
      clearInterval(this.elapsedTicker);
    }
    this.elapsedTicker = null;
  }

  private startHandOff(afterMs = HAND_OFF_MS): void {
    this.stopHandOff();
    if (!this.backgroundable() || typeof setTimeout !== "function") return;
    this.handOffTimer = setTimeout(() => {
      this.handOffTimer = null;
      if (this.phase === "thinking" && this.backgroundable()) this.background();
    }, afterMs);
  }

  private stopHandOff(): void {
    if (this.handOffTimer !== null) clearTimeout(this.handOffTimer);
    this.handOffTimer = null;
  }

  private background(): void {
    this.stopHandOff();
    this.canBackground = false;
    this.callbacks.onBackground?.();
  }

  private backgroundable(): boolean {
    return this.canBackground && !!this.callbacks.onBackground;
  }

  onRemoved(): void {
    this.stopHandOff();
    this.stopElapsedTicker();
    this.callbacks.onRemoved?.();
  }
}
