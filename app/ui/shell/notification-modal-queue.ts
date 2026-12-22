/**
 * New-notification modals, one at a time. Each modal is a near-64 KiB
 * on-glasses surface, and stacking one per posted notification overflowed the
 * glasses' resource cache (#42). Notifications that arrive while a modal is
 * open wait here and open in turn as each one closes.
 *
 * `M` is the host's modal handle; the host creates and stacks modals, and
 * reports back how each one left the stack.
 */
export interface NotificationModalHost<M> {
  /** Create and stack a modal showing this notification. */
  open(notificationKey: string): M;
  /** Take a modal off the stack for an urgent one; its notification waits and opens again after. */
  displace(modal: M): void;
  /** Whether a queued notification is still worth opening (not dismissed, popups still on). */
  isAvailable(notificationKey: string): boolean;
  /** Put the screen back to sleep. */
  sleep(): void;
}

interface Entry {
  readonly notificationKey: string;
  /** Whether this notification woke the screen, so closing the last modal sleeps again. */
  readonly wokeScreen: boolean;
  /** An alert found nowhere else (a glucose alert): shows ahead of the rest, and only closing it clears it. */
  readonly urgent: boolean;
}

export class NotificationModalQueue<M> {
  private current: (Entry & { readonly modal: M }) | null = null;
  private readonly queued: Entry[] = [];

  constructor(private readonly host: NotificationModalHost<M>) {}

  /**
   * A notification was posted. Opens it now, or queues it behind the open
   * modal. A repost of the open notification needs nothing: its modal repaints
   * from the live notification. An urgent one takes the place of an open
   * notification that isn't, which waits behind it.
   */
  post(notificationKey: string, wokeScreen: boolean, urgent = false): void {
    const current = this.current;
    if (!current) {
      this.current = { modal: this.host.open(notificationKey), notificationKey, wokeScreen, urgent };
      return;
    }
    if (current.notificationKey === notificationKey
        || this.queued.some((entry) => entry.notificationKey === notificationKey)) return;
    if (urgent && !current.urgent) {
      this.queued.unshift({ notificationKey: current.notificationKey, wokeScreen: current.wokeScreen, urgent: false });
      this.current = null;
      this.host.displace(current.modal);
      this.current = { modal: this.host.open(notificationKey), notificationKey, wokeScreen, urgent };
      return;
    }
    const firstOrdinary = urgent ? this.queued.findIndex((entry) => !entry.urgent) : -1;
    this.queued.splice(firstOrdinary < 0 ? this.queued.length : firstOrdinary, 0, { notificationKey, wokeScreen, urgent });
  }

  /**
   * The user closed `modal`. Opens the next queued notification; once none
   * are left, goes back to sleep if any of them woke the screen. Call before
   * unstacking the modal, so the removal it reports is already accounted for.
   */
  closed(modal: M): void {
    const current = this.current;
    if (current?.modal !== modal) return;
    this.current = null;
    if (!this.openNext(current.wokeScreen) && current.wokeScreen) {
      this.host.sleep();
    }
  }

  /**
   * The user cleared `modal` and the notifications waiting behind it (they
   * stay in the Notifications app). Urgent ones are not cleared unseen.
   */
  dismissedAll(modal: M): void {
    if (this.current?.modal !== modal) return;
    const urgent = this.queued.filter((entry) => entry.urgent);
    this.queued.splice(0, this.queued.length, ...urgent);
    this.closed(modal);
  }

  /**
   * `modal` left the stack some other way. Going to sleep clears popups (the
   * notifications stay in the Notifications app), so a screen that is off
   * drops the queue; otherwise the next notification opens.
   */
  removed(modal: M, screenOn: boolean): void {
    const current = this.current;
    if (current?.modal !== modal) return;
    this.current = null;
    if (!screenOn) {
      this.queued.length = 0;
      return;
    }
    this.openNext(current.wokeScreen);
  }

  /**
   * The notification went away on the phone (its source cancelled it, or it
   * was dismissed there). Drops it from the queue, and returns the open modal
   * if that is the one showing it, for the host to close (via closed()).
   */
  withdrawn(notificationKey: string): M | null {
    const index = this.queued.findIndex((entry) => entry.notificationKey === notificationKey);
    if (index >= 0) this.queued.splice(index, 1);
    return this.current?.notificationKey === notificationKey ? this.current.modal : null;
  }

  isShowing(): boolean {
    return this.current !== null;
  }

  /** Take the waiting notifications off the queue, to be posted again later. Urgent ones stay. */
  takeQueued(): string[] {
    const waiting = this.queued.filter((entry) => !entry.urgent).map((entry) => entry.notificationKey);
    this.queued.splice(0, this.queued.length, ...this.queued.filter((entry) => entry.urgent));
    return waiting;
  }

  /** Notifications waiting behind the open modal. */
  queuedKeys(): string[] {
    return this.queued.map((entry) => entry.notificationKey);
  }

  private openNext(wokeScreen: boolean): boolean {
    while (this.queued.length > 0) {
      const next = this.queued.shift()!;
      if (!this.host.isAvailable(next.notificationKey)) continue;
      this.post(next.notificationKey, wokeScreen || next.wokeScreen, next.urgent);
      return true;
    }
    return false;
  }
}
