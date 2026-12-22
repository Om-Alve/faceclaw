import type { GrayImage } from "../../graphics/image";
import { GESTURE_CLICK, GESTURE_DOUBLE_CLICK, gestureHints, type InputEvent } from "../gestures";
import type { Layer, LayerContext, PaintBelow } from "../layers";
import { type Notice, paintNotice } from "./notice-view";

export type NotificationPopupOptions = {
  /** The line to show first, or null to open in full (nothing to say in a line). */
  summary: () => Omit<Notice, "hint"> | null;
  /** How many more notifications are waiting behind this one. */
  waiting: () => number;
  /** The notification in full, with its actions. */
  full: Layer;
  /** Clear this notice and those waiting behind it; they stay in Notifications. */
  onDismissAll: () => void;
  /** Where a tap goes instead of the full view, for a notice that belongs to a screen of its own. */
  onOpen?: () => void;
  onInput: () => void;
  onRemoved: () => void;
};

/**
 * A new notification: one line at the bottom of the view, which a tap (or a
 * scroll) opens into the full notification with its actions, and a double tap
 * clears.
 */
export class NotificationPopupLayer implements Layer {
  private expanded: boolean;

  constructor(private readonly options: NotificationPopupOptions) {
    this.expanded = options.summary() === null;
  }

  get isExpanded(): boolean {
    return this.expanded;
  }

  /** As a line it leaves the view as it is; in full it is the full view's to say. */
  get clearsView(): boolean {
    return (this.expanded || !this.options.summary()) && !!this.options.full.clearsView;
  }

  paint(ctx: LayerContext, paintBelow: PaintBelow): GrayImage {
    const summary = this.expanded ? null : this.options.summary();
    // Withdrawn while showing as a line: the full view closes itself.
    if (!summary) return this.options.full.paint(ctx, paintBelow);
    const image = paintBelow();
    const waiting = this.options.waiting();
    const hint = gestureHints([[GESTURE_CLICK, "open"], [GESTURE_DOUBLE_CLICK, "clear"]]);
    paintNotice(image, { ...summary, hint: waiting > 0 ? `+${waiting} more   ${hint}` : hint });
    return image;
  }

  async handleInput(event: InputEvent, ctx: LayerContext): Promise<void> {
    this.options.onInput();
    if (this.expanded) {
      await this.options.full.handleInput(event, ctx);
      return;
    }
    const onOpen = this.options.onOpen;
    if (event.type === "double-click") {
      this.options.onDismissAll();
    } else if (onOpen) {
      if (event.type === "click") onOpen();
    } else if (event.type === "click" || event.type === "scroll-up" || event.type === "scroll-down") {
      this.expanded = true;
      ctx.actions.requestRender();
    }
  }

  onRemoved(): void {
    this.options.onRemoved();
  }
}
