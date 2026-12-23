import { type GrayImage } from "../../graphics/image";
import { type Plane } from "../../graphics/plane";
import { voiceControlBridge, type VoiceTranscriptEvent } from "../../native/voice-control";
import { refineDictation, type AnthropicStreamHandle } from "../../native/anthropic";
import { anthropicApiKeySetting } from "../dashboard-settings";
import { GESTURE_CLICK, GESTURE_DOUBLE_CLICK, gestureHints, type InputEvent } from "../gestures";
import { stereoInterface } from "../interface-style";
import { menuAnimationDurationMs } from "../menu-animation-pref";
import { Layer, type LayerActions, type LayerContext } from "../layers";
import { MicLevelMeter } from "../listening-header";
import { type Menu } from "../menu-core";
import { createInputDialogMenu, inputDialogParts, paintInputDialog, type InputDialogContent, type InputDialogRow } from "./input-dialog";
import { LISTENING_STATUS, type ListeningContent, listeningViewParts, paintListening } from "./notice-view";
// Includes both Whisper server attempts and the retry delay.
const FINALIZE_TIMEOUT_MS = 30000;
const SILENCE_NOTICE_MS = 1800;
/** The capture hint while the press that started this utterance is still held. */
const HELD_PRESS_HINT = "Release when done";

/**
 * "capturing" records the first utterance. From the send / Continue / Discard
 * menu, "continuing" records a follow-up (click-to-finish or hold to talk).
 * "refining" streams the merged text, then returns to "menu".
 */
type VoicePhase = "capturing" | "menu" | "continuing" | "refining";

/** A menu row; dim rows still take clicks, and onSelect decides what they do. */
type VoiceMenuRow = InputDialogRow & { onSelect: () => void };

/**
 * A destination the captured text can be sent to. The shell supplies these per
 * entry point: "Send to Assistant" (hand off to the voice assistant) and/or
 * "Type Into App" (deliver to the foreground window's text input).
 */
export type VoiceSendTarget = {
  id: string;
  label: string;
  unavailable?: () => string | undefined;
  onSend: (text: string) => void;
};

export type VoiceInputLayerOptions = {
  actions: LayerActions;
  /** Post-removal cleanup (also fires when the screen turns off). */
  onClosed: (sentTo?: string) => void;
  onSilence?: () => void;
  /** Pop this layer off the shell stack. */
  dismiss: () => void;
  /** Ordered send destinations shown as the first menu rows. */
  sendTargets: VoiceSendTarget[];
  /** Which send target is highlighted by default (entry-point dependent). */
  defaultTargetIndex?: number;
  /** A single click ends the utterance (opened from a menu, no held button). */
  finishOnClick?: boolean;
  /** Wakeword flow: mic starts immediately and ends on detected silence. */
  handsFree?: boolean;
  /**
   * Opened by a press that is still held (a wake gesture listening until
   * release): letting go ends the utterance. A click does too, in case the
   * release never arrives.
   */
  heldPress?: boolean;
  /**
   * Whether a long-press release ends the utterance (default true). False
   * for a dialog a held press opened without listening until its release.
   */
  releaseEndsCapture?: boolean;
  /** Skip the menu: on capture end, send straight to the default target. */
  autoSend?: boolean;
  /** The answer the words are a follow-up to, e.g. "About your Delhi flight". */
  about?: string;
  /** The wearer asks something else instead; gives where that can be sent. */
  onNewQuestion?: () => VoiceSendTarget[];
};

/**
 * Push-to-talk voice dialog, drawn on top of whatever is already on screen.
 * The mic runs while the button is held (long-press); releasing it stops the
 * mic and sends to the assistant or opens the review menu. App dictation
 * always opens that menu. Discard or double-click closes
 * the dialog. Selecting Continue or holding anywhere in the menu records more
 * content or a spoken edit ("change X to Y"). An LLM merges it into the
 * message before the menu reappears.
 *
 * When opened from a menu instead of a held button (finishOnClick), there is
 * no release event to end the capture, so a single click stops the mic.
 *
 * When opened by the "Hey Even" wakeword (handsFree), there is likewise no
 * button involved: the mic starts immediately and stops when the speaker does,
 * via endpoint detection on the decoded PCM. A click still ends it early.
 *
 * A wake gesture set to voice input (Settings > Gestures) opens it in
 * whichever of those ways its Listen until setting names: a press still held
 * (heldPress), endpoint detection, or a click.
 */
export class VoiceInputLayer implements Layer {
  private phase: VoicePhase = "capturing";
  private status = "Starting microphone...";
  /** Mirrors the bridge: only true while audio is actually being transcribed. */
  private listening = false;
  /** Bridge guidance shown in place of the empty transcript (e.g. "check your phone"). */
  private detail = "";
  // The active utterance. displayText() is what the dialog shows and what
  // Send delivers; the refine flow also writes the merged result here.
  private finalizedText = "";
  private liveText = "";
  // Snapshot of the message when Continue starts, so a failed or cancelled
  // continuation can fall back to it.
  private baseText = "";
  /** A hold in the menu ends on release regardless of how the dialog opened. */
  private continuationHeld = false;
  /** Whether the mic is running (capture bookkeeping, not UI state). */
  private capturing = false;
  private finalizeTimer: ReturnType<typeof setTimeout> | null = null;
  private receivedFinal = false;
  private provisional = false;
  private stoppingCapture = false;
  private stopGeneration = 0;
  private acceptingTranscript = true;
  private refineHandle: AnthropicStreamHandle | null = null;
  /** The send / Continue / Discard menu; its rows are rebuilt on every paint and input. */
  private pageIndex = 0;
  private totalPages = 1;
  private readonly menu: Menu<VoiceMenuRow>;
  /** Auto-send is waiting to fire. */
  private pendingAutoSend = false;
  private unsubscribeTranscript: (() => void) | null = null;
  private unsubscribeStatus: (() => void) | null = null;
  private unsubscribeSpeechEnd: (() => void) | null = null;
  private micMeter: MicLevelMeter | null = null;

  private readonly actions: LayerActions;
  private sentTo?: string;
  private readonly onClosed: (sentTo?: string) => void;
  private readonly onSilence?: () => void;
  private silenceTimer: ReturnType<typeof setTimeout> | null = null;
  private readonly dismiss: () => void;
  private sendTargets: VoiceSendTarget[];
  private defaultTargetIndex: number;
  private readonly finishOnClick: boolean;
  private readonly handsFree: boolean;
  private readonly heldPress: boolean;
  private readonly releaseEndsCapture: boolean;
  private readonly autoSend: boolean;
  private about: string | undefined;
  private readonly onNewQuestion?: () => VoiceSendTarget[];

  constructor(options: VoiceInputLayerOptions) {
    this.actions = options.actions;
    this.onClosed = options.onClosed;
    this.dismiss = options.dismiss;
    this.onSilence = options.onSilence;
    this.sendTargets = options.sendTargets;
    this.finishOnClick = options.finishOnClick ?? false;
    this.handsFree = options.handsFree ?? false;
    this.heldPress = options.heldPress ?? false;
    this.releaseEndsCapture = options.releaseEndsCapture ?? true;
    this.autoSend = options.autoSend ?? false;
    this.about = options.about;
    this.onNewQuestion = options.onNewQuestion;
    const defaultIndex = options.defaultTargetIndex ?? 0;
    this.defaultTargetIndex = Math.min(Math.max(0, defaultIndex), Math.max(0, this.sendTargets.length - 1));
    this.menu = createInputDialogMenu(this.menuRows(), this.defaultTargetIndex);
  }

  startCapture(): void {
    if (this.capturing) return;
    this.unsubscribeTranscript = voiceControlBridge.onTranscript((event) => this.onTranscript(event));
    this.unsubscribeStatus = voiceControlBridge.onStatus((state) => {
      // The refine stage owns the status line ("Refining...", error text).
      if (!this.acceptingTranscript) return;
      if (state.failed) {
        this.detail = state.detail;
        this.failCapture(state.status);
        return;
      }
      this.status = state.status;
      this.listening = state.listening;
      this.detail = state.detail;
      this.actions.requestRender();
    });
    if (this.handsFree || global.isIOS) {
      // Endpointing or the recognizer ending its session can finish capture.
      // endCapture() is idempotent, including after a manual button release.
      this.unsubscribeSpeechEnd = voiceControlBridge.onSpeechEnd(() => {
        if (this.phase === "capturing") {
          this.endCapture();
        }
      });
    }
    this.capturing = true;
    this.startMicMeter();
    this.startMic(this.handsFree);
    this.actions.requestRender();
  }

  private startMic(endpointing = false): void {
    const generation = this.stopGeneration;
    try {
      const started = this.actions.startVoiceCapture(endpointing);
      if (started) void started.catch(error => {
        if (generation === this.stopGeneration) this.failCapture(String(error));
      });
    } catch (error) {
      this.failCapture(String(error));
    }
  }

  private startMicMeter(): void {
    if (this.micMeter || typeof voiceControlBridge.onMicLevel !== "function") return;
    if (typeof MicLevelMeter !== "function") return;
    const meter = new MicLevelMeter();
    meter.start(() => this.actions.requestRender(), () => this.capturing && this.listening, voiceControlBridge,
      stereoInterface() && menuAnimationDurationMs(1) > 0);
    this.micMeter = meter;
  }

  private stopMicMeter(): void {
    this.micMeter?.stop();
    this.micMeter = null;
  }

  /**
   * Whether a single click ends the utterance. True when there is no held
   * button to release: opened from the overlay menu (finishOnClick), or
   * hands-free from the wakeword — where it also lets the user cut the
   * silence-detection wait short. And under a held press, whose release may
   * get lost on the way.
   */
  private get clickEndsCapture(): boolean {
    return this.finishOnClick || this.handsFree || this.heldPress;
  }

  /** A long-press was released: it ends the utterance unless this dialog is not listening for it. */
  pressReleased(): void {
    if (this.phase === "continuing" ? this.continuationHeld : this.releaseEndsCapture) this.endCapture();
  }

  /** Button released (or click when clickEndsCapture): stop the mic. */
  endCapture(): void {
    if (!this.capturing) return;
    this.capturing = false;
    this.stopMicMeter();
    if (this.phase !== "continuing") {
      this.phase = "menu";
      this.pendingAutoSend = this.autoSend && this.sendTargets.length > 0;
    }
    this.status = "Finishing transcription...";
    this.stoppingCapture = true;
    const generation = ++this.stopGeneration;
    const afterStop = () => {
      if (generation !== this.stopGeneration || !this.stoppingCapture) return;
      if (this.receivedFinal) this.finishCapture();
      else this.finalizeTimer = setTimeout(() => this.finishCapture(), FINALIZE_TIMEOUT_MS);
    };
    const stopped = this.actions.stopVoiceCapture();
    if (stopped) void stopped.then(afterStop, error => {
      if (generation === this.stopGeneration) this.finishCapture(String(error));
    });
    else afterStop();
    this.actions.requestRender();
  }

  private failCapture(message: string): void {
    if (!this.acceptingTranscript) return;
    if (this.capturing) {
      this.capturing = false;
      this.stopMicMeter();
      this.acceptingTranscript = false;
      void this.actions.stopVoiceCapture();
    }
    this.finishCapture(message);
  }

  private clearFinalization(): void {
    ++this.stopGeneration;
    this.stoppingCapture = this.pendingAutoSend = this.acceptingTranscript = false;
    if (this.finalizeTimer !== null) clearTimeout(this.finalizeTimer);
    this.finalizeTimer = null;
  }

  private finishCapture(error = ""): void {
    const send = this.pendingAutoSend;
    this.clearFinalization();
    const confirmed = this.receivedFinal && !this.provisional && !error;
    const text = this.displayText().trim();
    const reason = error || (text && !confirmed ? "Check transcription" : "");
    if (this.phase === "continuing") {
      if (confirmed && text) this.beginRefine();
      else this.backToMenu(this.baseText, reason || "No follow-up heard");
      return;
    }
    this.phase = "menu";
    const target = this.sendTargets[this.defaultTargetIndex];
    if (send && confirmed && text && target) {
      this.send(target, text);
      return;
    }
    if (error && !this.detail) this.detail = error;
    if (this.handsFree && !text && !reason) {
      this.status = "No speech detected";
      this.silenceTimer = setTimeout(() => {
        this.dismiss();
        this.onSilence?.();
      }, SILENCE_NOTICE_MS);
    } else this.status = reason || "Send, continue, or discard?";
    this.actions.requestRender();
  }

  private send(target: VoiceSendTarget, text: string): void {
    const reason = target.unavailable?.();
    if (reason) {
      this.status = reason;
      this.actions.requestRender();
      return;
    }
    this.sentTo = target.id;
    this.dismiss();
    target.onSend(text);
  }

  private get continuationStatus(): "ready" | "busy" | "needs-key" {
    if (!anthropicApiKeySetting.get().trim()) return "needs-key";
    return this.stoppingCapture || this.pendingAutoSend ? "busy" : "ready";
  }

  /** The menu rows: one per send target, then Continue, then Discard. */
  private menuRows(): VoiceMenuRow[] {
    const text = this.displayText().trim();
    const hasText = text.length > 0 && !this.stoppingCapture;
    const continuation = this.continuationStatus;
    const rows: VoiceMenuRow[] = [];
    for (const target of this.sendTargets) {
      rows.push({
        label: target.label,
        dim: !hasText,
        onSelect: () => {
          if (this.stoppingCapture) return;
          if (hasText) this.send(target, text);
          else this.dismiss();
        },
      });
    }
    rows.push({
      label: continuation === "needs-key" ? "Continue (Needs LLM API key)" : "Continue (or hold)",
      dim: continuation !== "ready",
      onSelect: () => this.startContinuation(false),
    });
    if (this.totalPages > 1) rows.push({
      label: `Next page (${this.pageIndex + 1}/${this.totalPages})`,
      dim: false,
      onSelect: () => this.movePage(1),
    });
    rows.push({ label: "Discard", dim: false, onSelect: () => this.dismiss() });
    return rows;
  }

  /** Stereo listens with nothing else in view, whatever was up when it was called. */
  get clearsView(): boolean {
    return stereoInterface();
  }

  paint(_ctx: LayerContext, paintBelow: () => GrayImage): GrayImage {
    const image = paintBelow();
    if (this.reviewing) paintInputDialog(image, this.reviewContent());
    else paintListening(image, this.listeningContent());
    return image;
  }

  paintParts(): Plane[] | null {
    return this.reviewing ? inputDialogParts(this.reviewContent()) : listeningViewParts(this.listeningContent());
  }

  /** Whether the message is up to be sent, continued or discarded, rather than being spoken. */
  private get reviewing(): boolean {
    return this.phase === "menu" && !this.pendingAutoSend && this.silenceTimer === null;
  }

  get keepsScreenOn(): boolean {
    return !this.reviewing || this.stoppingCapture || !!this.displayText().trim();
  }

  private reviewContent(): InputDialogContent<VoiceMenuRow> {
    this.menu.setItems(this.menuRows());
    return {
      title: "Voice",
      status: this.headerStatusText(),
      text: this.displayText() || this.placeholderText(),
      menu: this.menu,
      baseMenuRows: this.menu.items.length - Number(this.totalPages > 1),
      pageIndex: this.pageIndex,
      onPageInfo: ({ page, pages }) => {
        if (page === this.pageIndex && pages === this.totalPages) return;
        this.pageIndex = page;
        this.totalPages = pages;
        this.menu.setItems(this.menuRows());
      },
    };
  }

  private listeningContent(): ListeningContent {
    const words = this.displayText();
    const meter = this.capturing && this.listening ? this.micMeter : null;
    return {
      status: this.headerStatusText(),
      words: words || this.placeholderText(),
      wordsMuted: !words,
      widget: meter?.mark(),
      level: meter?.level,
      hint: this.pendingAutoSend ? undefined : this.hintText(),
    };
  }

  private headerStatusText(): string {
    if (this.stoppingCapture) return "Finishing transcription...";
    if (this.capturing && this.listening) {
      // Which transcriber listens matters less than what the words are about.
      if (this.about) return this.about;
      if (this.status === "Listening...") return LISTENING_STATUS;
    }
    return this.status;
  }

  handleInput(event: InputEvent, _ctx: LayerContext): void {
    switch (this.phase) {
      case "capturing":
        if (event.type === "double-click") {
          if (this.about) this.askNewQuestion();
          else this.dismiss();
        } else if (this.clickEndsCapture && event.type === "click") {
          this.endCapture();
        }
        return;
      case "continuing":
        if (event.type === "click") {
          this.endCapture();
        } else if (event.type === "double-click") {
          this.cancelContinuation("Continuation cancelled");
        }
        return;
      case "refining":
        if (event.type === "double-click") {
          this.cancelContinuation("Refinement cancelled");
        }
        return;
      case "menu":
        if (!this.reviewing) {
          if (event.type === "double-click") this.dismiss();
        } else {
          this.handleMenuInput(event);
        }
        return;
    }
  }

  /** The words are not about the last answer after all; the microphone stays on. */
  private askNewQuestion(): void {
    this.about = undefined;
    const target = this.sendTargets[this.defaultTargetIndex]?.id;
    this.sendTargets = this.onNewQuestion?.() ?? this.sendTargets;
    this.defaultTargetIndex = Math.max(0, this.sendTargets.findIndex((item) => item.id === target));
    this.menu.setItems(this.menuRows(), this.defaultTargetIndex);
    this.actions.requestRender();
  }

  get acceptsDirectional(): boolean {
    return this.reviewing && this.totalPages > 1;
  }

  private movePage(delta: number): void {
    this.pageIndex = (this.pageIndex + delta + this.totalPages) % this.totalPages;
    this.actions.requestRender();
  }

  private handleMenuInput(event: InputEvent): void {
    this.menu.setItems(this.menuRows());
    switch (event.type) {
      case "swipe-left":
      case "swipe-right":
        this.movePage(event.type === "swipe-left" ? 1 : -1);
        return;
      case "scroll-up":
      case "scroll-down":
        void this.menu.handleInput(event);
        this.actions.requestRender();
        return;
      case "click":
        this.menu.selectedItem?.onSelect();
        return;
      case "long-press":
        this.startContinuation(true);
        return;
      case "double-click":
        this.dismiss();
        return;
      default:
        return;
    }
  }

  /** Keep the message aside and record a follow-up. */
  private startContinuation(held: boolean): void {
    if (this.continuationStatus !== "ready") return;
    this.continuationHeld = held;
    this.acceptingTranscript = true;
    this.receivedFinal = this.provisional = false;
    this.baseText = this.displayText().trim();
    this.finalizedText = "";
    this.liveText = "";
    this.phase = "continuing";
    this.status = "Listening...";
    this.capturing = true;
    this.startMicMeter();
    this.startMic();
    this.actions.requestRender();
  }

  private beginRefine(): void {
    const followup = this.displayText().trim();
    this.phase = "refining";
    this.finalizedText = "";
    this.liveText = "";
    this.status = "Refining...";
    this.actions.requestRender();
    this.refineHandle = refineDictation({
      apiKey: anthropicApiKeySetting.get(),
      original: this.baseText,
      followup,
      onTextDelta: (_delta, textSoFar) => {
        this.finalizedText = textSoFar;
        this.actions.requestRender();
      },
      onDone: (text) => {
        this.refineHandle = null;
        this.backToMenu(text, "Send, continue, or discard?");
      },
      onError: (message) => {
        this.refineHandle = null;
        this.backToMenu(this.baseText, message);
      },
    });
  }

  /** Abort a continuation (mic or LLM stage) and restore the prior message. */
  private cancelContinuation(status: string): void {
    this.acceptingTranscript = false;
    if (this.capturing) {
      this.capturing = false;
      this.stopMicMeter();
      void this.actions.stopVoiceCapture();
    }
    this.refineHandle?.cancel();
    this.refineHandle = null;
    this.backToMenu(this.baseText, status);
  }

  private backToMenu(text: string, status: string): void {
    this.clearFinalization();
    this.finalizedText = text;
    this.liveText = "";
    this.phase = "menu";
    this.pageIndex = 0;
    this.totalPages = 1;
    this.menu.select(this.defaultTargetIndex);
    this.status = status;
    this.actions.requestRender();
  }

  onRemoved(): void {
    if (this.silenceTimer !== null) clearTimeout(this.silenceTimer);
    this.clearFinalization();
    this.unsubscribeTranscript?.();
    this.unsubscribeTranscript = null;
    this.unsubscribeStatus?.();
    this.unsubscribeStatus = null;
    this.unsubscribeSpeechEnd?.();
    this.unsubscribeSpeechEnd = null;
    this.refineHandle?.cancel();
    this.refineHandle = null;
    this.stopMicMeter();
    if (this.capturing) {
      this.capturing = false;
      void this.actions.stopVoiceCapture();
    }
    if (global.isIOS) voiceControlBridge.cancelPushToTalk();
    this.onClosed(this.sentTo);
  }

  private displayText(): string {
    if (!this.finalizedText) return this.liveText;
    if (!this.liveText) return this.finalizedText;
    return `${this.finalizedText} ${this.liveText}`;
  }

  private placeholderText(): string {
    switch (this.phase) {
      case "capturing":
        // Only claim to listen when the mic is actually running; otherwise
        // the bridge's guidance (permission prompt on the phone, etc.), if any.
        return this.listening ? "" : this.detail;
      case "continuing":
        return "Say more, or describe an edit...";
      case "refining":
        return "";
      case "menu":
        return !this.reviewing ? "" : this.detail || "(no speech detected)";
    }
  }

  private hintText(): string {
    switch (this.phase) {
      case "capturing": {
        if (this.heldPress) return HELD_PRESS_HINT;
        // Hands-free, a pause ends it; the click is only a way to skip the wait.
        const leave = this.about ? "new question" : "cancel";
        if (this.handsFree) return `Pause to ${this.autoSend ? "send" : "finish"}   ${GESTURE_DOUBLE_CLICK} ${leave}`;
        return this.clickEndsCapture
          ? gestureHints([[GESTURE_CLICK, "done"], [GESTURE_DOUBLE_CLICK, leave]])
          : `${GESTURE_DOUBLE_CLICK} ${leave}`;
      }
      case "continuing":
        if (!this.capturing) return `${GESTURE_DOUBLE_CLICK} cancel`;
        if (this.continuationHeld) return HELD_PRESS_HINT;
        return gestureHints([[GESTURE_CLICK, "done"], [GESTURE_DOUBLE_CLICK, "cancel"]]);
      case "refining":
      default:
        return `${GESTURE_DOUBLE_CLICK} cancel`;
    }
  }

  private onTranscript(event: VoiceTranscriptEvent): void {
    // The refine stream owns the text buffers once it starts; a transcript
    // that trails in after that point is stale.
    if (!this.acceptingTranscript || this.phase === "refining") return;
    if (event.rejected) {
      this.finalizedText = this.liveText = "";
      this.detail = "";
      this.failCapture("Ignored — not your enrolled voice");
      return;
    }
    if (event.isFinal) {
      const finalText = event.text.trim();
      if (finalText) {
        this.finalizedText = this.finalizedText ? `${this.finalizedText} ${finalText}` : finalText;
      }
      this.liveText = "";
      this.provisional ||= !!event.provisional;
      this.receivedFinal = !event.paragraphBreakAfter;
      if (this.receivedFinal && this.stoppingCapture) {
        this.finishCapture();
        return;
      }
    } else {
      this.receivedFinal = false;
      this.liveText = event.text.trim();
    }
    this.actions.requestRender();
  }
}
