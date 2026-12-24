import { runWithFrame, spanCurrent } from "../../native/frame-timings";
import { encodeShellScene } from "../../graphics/shell-scene";
import { GrayImage } from "../../graphics/image";
import { singlePlane, type Plane } from "../../graphics/plane";
import { getDefaultSmallFont } from "../../graphics/ui-fonts";
import { EvenAIStatus, EventSourceType, OsEventTypeList, WatchGestureType } from "../../g2/events";
import { acceptInput } from "../input-monitor";
import type { RawInputEvent } from "../../native/faceclaw-communicator";
import {
  directionalFallback,
  type DirectionalInputEvent,
  InputEvent,
  type InputEventPayload,
  type InputSource,
  isDirectionalInput,
  isWatchInput,
  makeInputEvent,
} from "../gestures";
import type { KeyEvent } from "../../g2/keyboard/keys";
import { Layer, LayerActions, LayerContext, LayerStack, noopLayerActions, type NotificationReplyRequest } from "../layers";
import { contextMenuDim, MenuLayer, type MenuItem } from "../menu";
import { VoiceInputLayer, type VoiceInputLayerOptions, type VoiceSendTarget } from "./voice-input";
import { KeyboardInputLayer, type KeyboardInputSession, type KeyboardInputVisibility } from "./keyboard-input";
import { voiceActivity } from "./voice-activity";
import { ActivityLayer } from "./activity-layer";
import { AssistantLayer, type AssistantQuickAction } from "./assistant";
import {
  BACKGROUND_TASKS_STORAGE_KEY,
  BackgroundTaskStore,
  approvalDeadline,
  needsApproval,
  type BackgroundTaskRecord,
  type BackgroundTaskSource,
  type ConfirmationDecision,
} from "../../assistant/background-tasks";
import {
  buildDelegationConfirmSurface,
  classifySurfaceTapInteraction,
  classifyHermesDelegation,
  DELEGATION_CONFIRM_SURFACE_PREFIX,
  parseDelegationConfirmActionId,
} from "../../assistant/delegation-guard";
import { matchLocalFastPath, runLocalFastPath, type FastPathHost } from "../../assistant/local-fast-path";
import { AssistantSession, type AssistantBackendConfig } from "../../assistant/session";
import { resolveAssistantModel, resolveHermesDelegation, type AssistantModel } from "../../assistant/models";
import { AssistantConversations, type ReasoningLevel } from "../../assistant/conversations";
import { getStringSetting, setStringSetting } from "../../native/settings-store";
import type { AssistantContext, AssistantTurnCallbacks, AssistantTurnMeta } from "../../assistant/types";
import {
  DEFAULT_SURFACE_ID,
  formatSurfaceEdit,
  formatSurfaceInteraction,
  isApprovalCardSurface,
  requestInWords,
  formatStepQuestion,
  withoutStepContext,
  summarizeAgentSurface,
  type AgentSurfaceDraftMeta,
  type AgentSurfaceInteraction,
  type AgentSurfaceSource,
  type AgentSurfaceSpec,
  type AgentSurfaceState,
} from "../../assistant/agent-surface";
import { AgentSurfaceLayer } from "./agent-surface-layer";
import { aboutCard, aboutRequest, RecentAnswer, type AnswerThread, type AssistantRoute } from "./answer-thread";
import { notificationSummary, SingleNotificationLayer } from "../notifications";
import {
  anthropicApiKeySetting,
  assistantConfirmDelegationSetting,
  assistantFastPathSetting,
  assistantHermesDelegationSetting,
  assistantHermesKeySetting,
  assistantHermesUrlSetting,
  assistantBackendSetting,
  assistantBridgeHostSetting,
  assistantBridgePortSetting,
  assistantBridgeTokenSetting,
  assistantModelSetting,
  assistantOpenAiCompatibleKeySetting,
  assistantOpenAiCompatibleModelSetting,
  assistantOpenAiCompatibleUrlSetting,
  assistantSkipConfirmationSetting,
  brightnessSetting,
  BRIGHTNESS_VALUES,
  veniceWebSearchSetting,
  batteryIndicatorSettingsKey,
  newNotificationDisplaySetting,
  newNotificationDisplayTimeoutMs,
  onAnySettingChanged,
  openAiApiKeySetting,
  shouldPopUpNewNotification,
  statusBarPositionSetting,
  statusBarVisibilitySetting,
  timeFormatSetting,
  wakeWordActionSetting,
  windowBorderSetting,
  type AppSwitcherPosition,
  type BrightnessSetting,
} from "../dashboard-settings";
import {
  regularUiDestination,
  wakeGestureForInput,
  wakeGestureIsHeld,
  type ListenUntil,
  type WakeDestination,
  type WakeGesture,
} from "../../g2/wake-gestures";
import { wakeGestureDestination, wakeGestures, wakeListenUntil } from "../wake-gesture-settings";
import { longPressActionSetting, longPressListenUntilSetting } from "../long-press-settings";
import {
  initialSystemMenuIndex,
  SYSTEM_MENU_TITLE,
  systemMenuEntries,
  type SystemMenuAction,
  type SystemMenuEntry,
} from "../system-menu";
import { type AmbientCard, onAmbientCardsChanged, setHermesResultHandler } from "./ambient-cards";
import {
  sameStatusItem,
  ShellChromeLayer,
  sidebarContentSpan,
  type ShellChromeState,
  type ShellChromeWindow,
  type StatusItem,
  ACTIVITY_TRAY_ID,
  type StereoHome,
} from "./chrome-layer";
import type { GlanceWeather } from "./stereo/glance-view";
import { wheelIndex } from "./stereo/stereo-wheel";
import { ShellModalLayer } from "./modal-layer";
import { answerShownMs, cardShownMs, TaskResultLayer, type TaskResult } from "./task-result-layer";
import { taskLine, type TaskLine } from "../../assistant/task-line";
import { NotificationModalQueue } from "./notification-modal-queue";
import { NotificationPopupLayer } from "./notification-popup-layer";
import { NotificationPopupTimeout } from "./notification-popup-timeout";
import { paintNotice } from "./notice-view";
import { ALL_NOTIFICATIONS, readActiveNotifications, replyToNotification } from "../../native/notification-icons";
import { ToolDebugMenuLayer } from "./tool-debug-layer";
import type { InProcessWindow } from "./in-process-window";
import { BrightnessPickerLayer } from "./brightness-picker-layer";
import { toolRegistry } from "../../assistant/tool-registry";
import { isHermesSessionBusy } from "../../assistant/hermes-delegation";
import { formatDateTime } from "../../assistant/date-format";
import {
  appViewportRect,
  LAUNCHER_APP_ID,
  sidebarWidth,
  switcherPosition,
  switcherRowHeight,
  uiDepth,
  windowBandHeight,
  windowFramed,
  windowTop,
  type WindowHeightMode,
  screenHeight,
  screenWidth,
} from "./geometry";
import type { Viewport } from "../viewport";
import { stereoInterface } from "../interface-style";

/**
 * The shell: owns the window registry, focus, screen on/off, and the shell
 * surface (sidebar + top bar + shell overlays such as a notification modal
 * and the voice dialog). Runs on the main thread; windows are hosted in-process
 * or in per-app worker threads.
 *
 * Input flow: every event enters via receiveInput. The shell consumes
 * everything while the sidebar or a shell overlay has focus and forwards the
 * rest to the focused window.
 *
 * The 2.2.9 tap-then-hold gesture is the context menu's: it goes to the
 * foreground window (from the sidebar it focuses the window first), which
 * draws the menu (window-menu.ts): its own entries beside the System column
 * (Close window, Focus app switcher, Voice input, Brightness, Debug), whose
 * picked entry comes back here to be performed. A window that does not
 * answer the gesture gets those entries in a menu the shell draws itself, so
 * the shell keeps working when a window's handler hangs.
 *
 * Long-press is free: a window that claims it for a move of its own gets it
 * forwarded; otherwise it does what Settings > Gestures says, voice input or
 * the context menu. Over an open context menu both hold gestures are the
 * menu's (they move between its columns).
 */

export type ShellWindow = {
  appId: string;
  windowId: string;
  title: string;
  /** Compositor surface this window renders to; configured at connect / launch. */
  surfaceId: string;
  /** Whether the context menu's System column offers Close window (the launcher is pinned). */
  closeable: boolean;
  /**
   * True while the window's context menu, or another menu of its own, is up
   * and taking its input: the hold gestures then go to the window (they
   * move between the context menu's columns) whatever they do otherwise.
   */
  contextMenuOpen?: () => boolean;
  /**
   * True while the window gives long-press a meaning of its own (a game
   * move, a chat's hold to talk). The shell then forwards long-presses to it
   * instead of doing what Settings > Gestures gives them.
   */
  claimsLongPress?: () => boolean;
  /** A window owns microphone capture outside the shell voice dialog. */
  isVoiceCapturing?: () => boolean;
  /**
   * True while the window shows something the wearer watches without
   * touching anything (a playing video): the idle screen timeout waits, as
   * it does for voice capture, while this window is in the foreground.
   */
  keepsScreenOn?: () => boolean;
  /**
   * True when the window gives swipe-left / swipe-right (watch directional
   * input) a meaning; otherwise the shell forwards directionalFallback(event).
   */
  acceptsDirectional?: boolean;
  /**
   * Window height: the standard 288px band ("min") or the full screen
   * ("max", terminal views). Decides the surface rect and where the shell
   * draws this window's top bar.
   */
  heightMode: WindowHeightMode;
  /**
   * False for a window that must not bring its app back when Faceclaw
   * restarts (the controller's open-apps restore relaunches apps, not
   * windows): one that shows something a plain launch of its app would not,
   * where the relaunch would do something else in its place.
   */
  restoresApp?: boolean;
  /** App-side cleanup when the shell closes the window (worker notification, surface removal). */
  close?: () => void;
  drawIcon: ShellChromeWindow["drawIcon"];
  /**
   * Handle an input event the shell forwarded. Ownership of frameId (latency
   * tracking) passes to the window: it must eventually reach a frame submit
   * or a finishFrame call.
   */
  handleInput: (event: InputEvent, frameId: number) => Promise<void> | void;
  /** Repaint and resubmit this window's surface. */
  requestRender: () => void;
  /**
   * Re-measure against the current display mode and app switcher (viewport
   * size / band) and repaint. Windows without it are closed and relaunched
   * by the controller instead on a display mode change, and left at the size
   * they opened with when the bottom switcher changes height.
   */
  relayout?: () => void;
  /**
   * The viewport the window is laid out at (it changes on relayout), so the
   * controller can tell a window whose size, or whose edges, fell behind the
   * geometry from one whose surface merely moved.
   */
  layoutSize?: () => Viewport;
  /**
   * A touch from the phone's mirror at (x, y) in app-viewport coordinates.
   * True if the window acted on it; otherwise the controller sends a select.
   */
  hitTest?: (x: number, y: number) => Promise<boolean> | boolean;
  /**
   * Deliver a text string to the window (e.g. finalized voice input). Optional:
   * only windows that consume typed text (the terminal) implement it.
   */
  textInputContext?: string;
  onVoiceInputCancelled?: () => void;
  receiveTextInput?: (text: string, options?: { submit?: boolean }) => void;
  /**
   * Take a key from a hardware keyboard (app/g2/keyboard) as a key. Optional:
   * only windows that give keys a meaning of their own (the terminal)
   * implement it. They get the keys no keybinding claimed while they have
   * input focus, presses and releases alike; the rest of the time, and for
   * every other window, the navigation keys act as gestures (see
   * app/g2/keyboard/bindings.ts).
   */
  handleKeyEvent?: (event: KeyEvent) => void;
  /** Foreground state changed: this window's surface is (not) the visible one. */
  setForeground?: (foreground: boolean) => void;
  /**
   * Input focus moved into this window. `lastInput` is the most recent input
   * event the shell received — for a focus that a click or swipe caused, the
   * event that caused it. A programmatic focus (a worker's focus-window
   * request, a wake path) can deliver an older event: check timestampMs
   * before treating it as current.
   */
  onFocus?: (lastInput: InputEvent | null) => void;
  /** Screen turned on/off; hidden or screen-off windows should stop painting. */
  setScreenOn?: (on: boolean) => void;
  /**
   * Input focus arrived at or left this window: it is (no longer) where
   * ordinary input goes. Unlike setForeground / onFocus, this also tracks
   * shell overlays (a notification modal, the voice dialog) and screen-off,
   * so a game can pause on any of them. Sent on change only.
   */
  setInputFocus?: (focused: boolean) => void;
};

/** How a voice dialog is opened: the VoiceInputLayer options the entry point decides, and where Send is aimed. */
type VoiceDialogOptions = Pick<VoiceInputLayerOptions, "finishOnClick" | "handsFree" | "heldPress" | "releaseEndsCapture"> & {
  defaultTarget: "assistant" | "app";
  sendTargets?: VoiceSendTarget[];
  sleepOnSilence?: boolean;
  onCancelled?: () => void;
  stillValid?: () => boolean;
  editingDraft?: AgentSurfaceDraftMeta;
  /** The answer the words are taken to be a follow-up to. */
  thread?: AnswerThread | null;
};

export type ShellConfig = {
  /** Hosts without microphone support hide and reject voice entry points. */
  voiceInputEnabled?: boolean;
  /** Actions handed to shell overlay layers; requestRender must re-render the shell surface. */
  actions: LayerActions;
  canShowNotifications: () => boolean;
  getScreenTimeoutMs: () => number | null;
  requestShellRender: () => void;
  /**
   * Asked before the voice dialog opens; resolving false swallows the open.
   * Preview-only mode uses it to turn the tap into a mic-permission prompt
   * when RECORD_AUDIO isn't granted yet (the phone mic is the source there).
   */
  prepareVoiceCapture?: () => Promise<boolean>;
  /**
   * The keyboard dialog opened (with the session the phone types into) or
   * closed (null) by any path; the phone UI shows/hides its typing panel.
   */
  onKeyboardInputChanged?: (session: KeyboardInputSession | null) => void;
  /** Screen on/off changed: the controller blanks/unblanks the compositor. */
  onScreenStateChanged: (on: boolean) => void;
  /** Window registered/removed or foreground changed (persists the open-app list). */
  onWindowsChanged?: () => void;
  /**
   * The bottom switcher's layout changed its height (geometry.ts
   * setSwitcherBarHeight): windows have to move, or resize, to suit. Called
   * after the shell paint that found it.
   */
  onSwitcherBarHeightChanged?: () => void;
  /**
   * The Notifications app's window, opened in the background (neither
   * foregrounded nor focused) unless it is open already, for the switcher
   * to show a notification's detail view in; `opened` says this call opened
   * it. Hosts that leave it out offer no notifications to select.
   */
  openNotificationsWindow?: () => { window: InProcessWindow; opened: boolean } | null;
};

/**
 * What makes an app's tray icon (see Shell.setTrayIcon) a widget the app
 * switcher's selection can move onto, as it can onto a notification's icon
 * (bottom switcher only; see Shell.moveSelection).
 */
export type TrayWidget = {
  /**
   * The window to show while the selection is on the widget, opened in the
   * background (neither foregrounded nor focused) unless it is open
   * already; `opened` says this call opened it, and the shell closes it
   * again once the selection moves on. Null when it can't be opened.
   */
  openWindow: () => { window: ShellWindow; opened: boolean } | null;
};

/**
 * A new-notification popup: its layer on the shell stack, and the notification
 * view inside it (null for an app notification, which brings its own layer).
 */
type NotificationPopup = { modal: Layer; content: SingleNotificationLayer | null };

/**
 * The app switcher's selection while it is on a status bar item rather than
 * a window's icon (bottom switcher only; see Shell.moveSelection): a
 * notification's icon or an app widget. The item's window is the
 * foreground window meanwhile: a notification's is the Notifications app's,
 * with the notification's detail view on top of its stack; a widget's is
 * whatever window it gives (TrayWidget.openWindow).
 */
type StatusSelection = {
  item: StatusItem;
  /** Where the item sat among the selectable ones, for once it has gone. */
  index: number;
  host: ShellWindow;
  /** A notification's detail view, and the host's stack it is on. */
  detail: { stack: LayerStack; layer: SingleNotificationLayer } | null;
  /**
   * The host window was opened for the selection: it has no switcher icon
   * of its own, and closes once the selection moves off it.
   */
  transient: boolean;
  /** The window selected before, to go back to when the screen sleeps. */
  returnWindowId: string | null;
};

/** Which surfaces need re-rendering after an input event. */
export type ShellInputOutcome = { shell: boolean; window: boolean };

/**
 * Assistant overlay activity, for mirrors outside the glasses (the watch).
 * "streaming" carries the reply so far (replace semantics); "done" the final
 * reply; "error" the message; "closed" fires when the overlay leaves the
 * stack by any path.
 */
export type AssistantActivityEvent = {
  phase: "thinking" | "streaming" | "done" | "error" | "closed";
  text: string;
};

export type FocusKind = "sidebar" | "window";

/**
 * A notification an app posts itself, rather than one Android posted. It
 * opens in the same modal (and waits in the same queue) as Android
 * notifications, but is not listed in the Notifications app.
 */
export type AppNotification = {
  /** Unique per notification; must not collide with Android notification keys. */
  key: string;
  /** The modal's content; `close` takes the modal down. */
  createLayer: (close: () => void) => Layer;
};

/**
 * A result that has a screen of its own (a finished Hermes run): shown as a
 * line that a tap opens there. Unlike an AppNotification it can be found
 * again, so it waits its turn and closes by itself like a phone notification.
 */
type ResultNotice = { key: string; source: string; text: string; open: () => void; taskId?: string;
  card: AmbientCard;
  /** Shown with the view to itself rather than as a line. */
  result?: TaskResult;
  /** It answers what was asked about the card in view. */
  goesOn?: boolean };

const QUEUED_MESSAGE = "Sending this after the current reply";
/** Said over a working assistant, this stops it rather than waiting its turn. */
const STOP_REQUEST_RE = /^(?:please\s+)?(?:stop|cancel|never\s?mind)(?:\s+(?:that|it))?[.!]*$/i;

const noopActions: LayerActions = noopLayerActions;

/**
 * How long a window has to answer the context-menu gesture by opening its
 * menu before the shell takes it not to be answering (a hung app) and draws
 * the System entries itself. Long against a busy worker's turnaround, short
 * against the wearer trying the gesture again.
 */
const CONTEXT_MENU_FALLBACK_MS = 1000;

/** Settings-store key for the keyboard dialog's last-chosen KeyboardInputVisibility. */
const KEYBOARD_INPUT_VISIBILITY_KEY = "keyboardInput.visibility";

/** The shell-drawn System menu's box: a context-menu column's (window-menu.ts WINDOW_MENU_LAYOUT). */
const SYSTEM_MENU_WIDTH = 272;
const SYSTEM_MENU_MARGIN = 8;
const SYSTEM_MENU_MIN_HEIGHT = 150;
const SYSTEM_MENU_DEPTH = 4;

/**
 * The System entries as a menu on the shell surface: what the shell draws
 * for a window that did not answer the context-menu gesture. It sits where
 * the context menu's System column would with no column beside it.
 */
class ShellOverlayMenuLayer extends MenuLayer {
  constructor(items: MenuItem[]) {
    // Aligned to the min-height window band (like the sidebar), wherever the
    // vertical position setting currently puts it; centered over the
    // application area, i.e. the part of the screen beside a side strip
    // (the whole width with a bottom row, or over an immersive window, where
    // the strip overlays).
    const area = appViewportRect("min");
    super(SYSTEM_MENU_TITLE, items, {
      x: area.x + (((area.width - SYSTEM_MENU_WIDTH) / 2) | 0),
      y: area.y + SYSTEM_MENU_MARGIN,
      width: SYSTEM_MENU_WIDTH,
      minHeight: SYSTEM_MENU_MIN_HEIGHT,
      squareCorners: true,
      dimUnderneath: contextMenuDim(),
      depth: SYSTEM_MENU_DEPTH,
    });
  }
}

/** How long a show_alert popup stays before auto-dismissing. */
const ALERT_DISMISS_MS = 6000;
/** How long an untouched Hermes result notice stays up; the result stays in Activity. */
const RESULT_NOTICE_MS = 15_000;
/** How long after the wearer finishes speaking, typing or reading before a notification held back for it shows. */
const HELD_NOTIFICATION_DELAY_MS = 500;
/** How long a reply stays readable before the request that waited for it is sent. */
const QUEUED_SPEECH_DELAY_MS = 3000;
/** Stereo's glance goes dark again this long after a tap or a head tilt brought it up, unless it is used. */
const BRIEF_GLANCE_MS = 8000;
/** How long after the screen went off over instructions a wake still goes back to them. */
const INSTRUCTION_RESUME_MS = 60 * 60_000;

/**
 * A brief text popup on the shell surface (the assistant's show_alert tool and
 * other short notices). Auto-dismisses after a few seconds; a click or
 * double-click dismisses it early.
 */
class ShellAlertLayer implements Layer {
  private timer: ReturnType<typeof setTimeout> | null = null;

  constructor(private readonly text: string, private readonly source: string, private readonly onDismiss: () => void) {
    this.timer = setTimeout(() => {
      this.timer = null;
      this.onDismiss();
    }, ALERT_DISMISS_MS);
  }

  paint(_ctx: LayerContext, paintBelow: () => GrayImage): GrayImage {
    const image = paintBelow();
    paintNotice(image, { source: this.source, text: this.text });
    return image;
  }

  handleInput(event: InputEvent, _ctx: LayerContext): void {
    if (event.type === "click" || event.type === "double-click") {
      this.clearTimer();
      this.onDismiss();
    }
  }

  onRemoved(): void {
    this.clearTimer();
  }

  private clearTimer(): void {
    if (this.timer !== null) {
      clearTimeout(this.timer);
      this.timer = null;
    }
  }
}

/**
 * What a watch swipe means while the app switcher has focus, as the ring
 * gesture it stands for. Swipes are spatial: along the strip they move the
 * selection, toward the app area they enter the selected window, and away
 * from it there is nowhere further to go (ignored). A popup's row of icons
 * lies over the window, so either way across it enters the window.
 */
const SWITCHER_SWIPES: Record<
  AppSwitcherPosition,
  Partial<Record<DirectionalInputEvent["type"], "scroll-up" | "scroll-down" | "click">>
> = {
  left: { "swipe-up": "scroll-up", "swipe-down": "scroll-down", "swipe-right": "click" },
  right: { "swipe-up": "scroll-up", "swipe-down": "scroll-down", "swipe-left": "click" },
  bottom: { "swipe-left": "scroll-up", "swipe-right": "scroll-down", "swipe-up": "click" },
  popup: { "swipe-left": "scroll-up", "swipe-right": "scroll-down", "swipe-up": "click", "swipe-down": "click" },
};

/**
 * Every setting the shell's paint depends on that nothing else repaints it
 * for (the top bar's contents and placement, the window frame, the scene's
 * stereo depth), as one comparable string.
 */
function chromeSettingsKey(): string {
  return `${batteryIndicatorSettingsKey()}|${timeFormatSetting.get()}|${uiDepth()}|${statusBarPositionSetting.get()}`
    + `|${statusBarVisibilitySetting.get()}|${windowBorderSetting.get()}|${stereoInterface()}`;
}

class Shell {
  private windows: ShellWindow[] = [];
  private selectedIndex = 0;
  /** Window ids in most-recently-visible-first order; closing the visible window returns to the next entry. */
  private mruWindowIds: string[] = [];
  private focusKind: FocusKind = "sidebar";
  /** What Stereo's home shows while the shell has focus: the glance, or the running apps and which of them is picked. */
  private homeWheel: { windowIds: string[]; index: number } | null = null;
  /** The current weather for the glance; the Weather app's indicators supply it. */
  private glanceWeather: () => GlanceWeather | null = () => null;
  /** The window last told it holds input focus (see syncInputFocus). */
  private inputFocusedWindowId: string | null = null;
  private screenOn = true;
  private lastInputAtMs = Date.now();
  /** The most recent input event received, for windows gaining focus (see ShellWindow.onFocus). */
  private lastInput: InputEvent | null = null;
  private battery: ShellChromeState["battery"] = {
    headset: null, headsetCharging: null, ring: null, ringCharging: null, watch: null, watchCharging: null,
    case: null, caseCharging: null,
  };
  private readonly batteryListeners = new Set<() => void>();
  private attention = new Map<string, boolean>();
  /** Set while the switcher's selection is on a status bar item (see StatusSelection). */
  private selectedStatus: StatusSelection | null = null;
  // App-provided top-bar tray icons, keyed by owner id; drawn between the
  // notification icons and the battery indicators.
  private readonly trayIcons = new Map<string, { icon: GrayImage; widget?: TrayWidget }>();
  private activeVoiceLayer: VoiceInputLayer | null = null;
  private editingDraft: AgentSurfaceDraftMeta | null = null;
  /**
   * A held press the shell took for itself is still down: one that woke the
   * screen (a press and hold, or short-then-long), or a long press that
   * started voice input. Its release is the shell's, not the window's: it
   * ends a voice dialog that listens until release, and is otherwise dropped.
   */
  private shellPressHeld = false;
  /** That press was let go while its voice dialog was still opening (see openHeldPressVoiceDialog). */
  private shellPressReleasedEarly = false;
  private activeKeyboardLayer: KeyboardInputLayer | null = null;
  // Messages sent from keyboard dialogs, newest first; in memory only.
  private readonly keyboardInputHistory: string[] = [];
  // App-posted notifications that are open or queued, by key.
  private readonly appNotifications = new Map<string, AppNotification>();
  private timedPopup: Layer | null = null;
  private readonly notificationModals = new NotificationModalQueue<NotificationPopup>({
    open: (notificationKey) => this.pushNotificationModal(notificationKey),
    displace: (popup) => { this.stack.remove(popup.modal); },
    isAvailable: (notificationKey) => this.isNotificationAvailable(notificationKey),
    sleep: () => {
      // Replying to it: the screen stays on until that is done.
      if (this.inputDialogOpen()) this.sleepWhenIdle = true;
      else this.sleep();
    },
  });
  /** Finished Hermes runs that are open, queued or held, by key. */
  private readonly resultNotices = new Map<string, ResultNotice>();
  /** The screen came on for something that has since closed; it goes off again once nothing is open over the app. */
  private sleepWhenIdle = false;
  /** An overlay is open that the lens doesn't show (see sceneFailed). */
  private overlayUnseen = false;
  /** Stereo's glance came up at a tap or a head tilt and hasn't been used since (see BRIEF_GLANCE_MS). */
  private briefGlance = false;
  /** Said while the assistant was still working on the last request; sent once it is done. */
  private queuedSpeech: { conversationId: string; text: string; route: AssistantRoute } | null = null;
  private queuedSpeechSubscribed = false;
  /** Follow-ups to a Hermes thread that is still working in the background, each sent there once it is free. */
  private waitingFollowUps: { thread: AnswerThread; sessionId: string; text: string }[] = [];
  private waitingFollowUpsSubscribed = false;
  /** The instructions in view when the screen went off, and the page they were at. */
  private savedInstructions: { spec: AgentSurfaceSpec; source: AgentSurfaceSource; page: number; expires: number } | null = null;
  /** The answer that was last in view, which the next question may be about. */
  private readonly recentAnswer = new RecentAnswer();
  /** What the reply in the assistant overlay belongs to. */
  private replyThread: AnswerThread | null = null;
  /** The conversation each open surface was drawn in. */
  private readonly surfaceConversations = new WeakMap<AgentSurfaceSpec, string>();
  /** The notice of a finished Hermes task that is open. */
  private resultInView: { modal: Layer; taskId?: string; close: () => void } | null = null;
  /** A card that came up by itself and has not been touched: it closes by itself too. */
  private unattendedCard: { taskId: string; surface: AgentSurfaceSpec; timer: ReturnType<typeof setTimeout> } | null = null;
  /** Phone notifications waiting for the wearer to finish what they are doing. */
  private readonly heldNotifications = new Set<string>();
  private conversations: AssistantConversations | null = null;
  private backgroundTasks: BackgroundTaskStore | null = null;
  private activityLayer: ActivityLayer | null = null;
  private fastPathHostExtras: Partial<FastPathHost> = {};
  private get assistantSession(): AssistantSession | null {
    return this.conversations?.current().session ?? null;
  }

  /** Supply optional native fast-path capabilities (e.g. previousTrack) from system-tools. */
  setFastPathHostExtras(extras: Partial<FastPathHost>): void {
    this.fastPathHostExtras = { ...this.fastPathHostExtras, ...extras };
  }

  /** Durable store of Hermes background tasks and pending confirmations, shared with phone UI. */
  getBackgroundTasks(): BackgroundTaskStore {
    if (!this.backgroundTasks) {
      const store = new BackgroundTaskStore(
        (value) => setStringSetting?.(BACKGROUND_TASKS_STORAGE_KEY, value),
        typeof getStringSetting === "function" ? getStringSetting(BACKGROUND_TASKS_STORAGE_KEY, "") : "",
      );
      store.onChanged(() => this.syncActivityTrayIcon());
      this.backgroundTasks = store;
      this.syncActivityTrayIcon();
    }
    return this.backgroundTasks;
  }

  getAssistantConversations(): AssistantConversations {
    if (!this.conversations) {
      const taskStore = this.getBackgroundTasks();
      this.conversations = new AssistantConversations(
        (model, reasoning) => this.resolveAssistantConfiguration(model, reasoning),
        () => assistantModelSetting.get(),
        (value) => setStringSetting("assistant.conversations", value),
        getStringSetting("assistant.conversations", ""),
        {
          taskStore,
          onConfirmationRequired: (request) => this.registerPendingConfirmation({
            task: request.task,
            background: request.background,
            reason: request.reason,
            sessionId: request.sessionId,
            conversationId: request.conversationId,
            source: "hermes-delegate",
          }),
        },
      );
    }
    return this.conversations;
  }

  async prepareChatVoiceCapture(): Promise<boolean> {
    if (this.activeVoiceLayer || this.activeKeyboardLayer || this.voiceDialogPending) return false;
    const ready = (await this.config.prepareVoiceCapture?.()) ?? true;
    return ready && !this.activeVoiceLayer && !this.activeKeyboardLayer &&
      this.stack.isAtBase() && this.isWindowFocused("ai-chat");
  }
  private assistantLayer: AssistantLayer | null = null;
  private agentSurfaceLayer: AgentSurfaceLayer | null = null;
  private alertLayer: ShellAlertLayer | null = null;
  /** The card whose button a pending confirmation is for, by the confirmation's task. */
  private readonly confirmedFrom = new Map<string, string>();
  /** Incremented whenever showAgentSurface applies a surface, so onTurnDone knows a tool drew UI. */
  private surfaceApplySeq = 0;
  /** A surface held back while voice/keyboard input is open. */
  private pendingAgentSurfaces: { surface: AgentSurfaceSpec; source: AgentSurfaceSource }[] = [];
  private readonly assistantActivityListeners = new Set<(event: AssistantActivityEvent) => void>();
  private readonly alertListeners = new Set<(text: string) => void>();
  /** Running while a window has yet to answer the context-menu gesture (see CONTEXT_MENU_FALLBACK_MS). */
  private contextMenuFallback: { windowId: string; timer: ReturnType<typeof setTimeout> } | null = null;
  private readonly actions: LayerActions = { ...noopActions };
  private config: ShellConfig = {
    actions: noopActions,
    canShowNotifications: () => false,
    getScreenTimeoutMs: () => null,
    requestShellRender: () => {},
    onScreenStateChanged: () => {},
  };
  private readonly chrome = new ShellChromeLayer(() => this.chromeState(), () => this.switcherBarHeightChanged());
  private readonly stack = new LayerStack(this.chrome, this.actions);
  private switcherBarChangePending = false;

  // Top-bar settings we mirror into the chrome; a change to any of them
  // repaints the shell surface so the top bar reflects it immediately.
  private chromeSettingsSubscribed = false;
  private lastChromeSettingsKey: string | null = null;

  configure(config: ShellConfig): void {
    // Nearly every state change ends in a shell render request, so it is
    // the natural point to tell windows about input-focus changes too.
    this.config = {
      ...config,
      requestShellRender: () => {
        this.syncInputFocus();
        config.requestShellRender();
      },
    };
    this.stack.setActions(config.actions);
    this.subscribeToChromeSettings();
    this.subscribeToAmbientCards();
  }

  // Ambient (encounter) cards live in the chrome paint; a posted or expired
  // card repaints the shell surface so it appears and disappears on time.
  private ambientCardsSubscribed = false;

  private subscribeToAmbientCards(): void {
    if (this.ambientCardsSubscribed) return;
    this.ambientCardsSubscribed = true;
    onAmbientCardsChanged(() => {
      if (this.screenOn) {
        this.config.requestShellRender();
      }
    });
    setHermesResultHandler((card) => this.showHermesResult(card));
  }

  canShowNotifications(): boolean {
    return this.config.canShowNotifications();
  }

  /** A background Hermes run finished: say so, waking the screen as a phone notification does. */
  private showHermesResult(card: AmbientCard): void {
    if (!this.canShowNotifications()) return;
    const { taskId } = card;
    const task = taskId ? this.getBackgroundTasks().get(taskId) : null;
    // With nothing else in view it gets the view, as it does over the card it goes on from; over an app it is a line.
    const goesOn = !!task && this.cardFrom(task.hermesSessionId);
    const viewFree = goesOn || (stereoInterface() && (!this.screenOn || this.onGlance()));
    if (viewFree && task && needsApproval(task) && this.openBackgroundTaskSurface(task.id)) return;
    if (viewFree && task?.surface && !needsApproval(task) && !this.assistantSession?.isTurnActive() && (goesOn || !this.surfaceBlocked())) {
      const wokeScreen = !this.screenOn;
      if (this.openBackgroundTaskSurface(task.id, !goesOn)) {
        if (!goesOn) this.leaveUnattended(task.id, task.surface, wokeScreen);
        return;
      }
    }
    this.resultNotices.set(card.id, {
      key: card.id,
      source: card.title,
      text: card.lines.join(" "),
      taskId,
      card,
      goesOn,
      open: () => this.openTask(taskId),
      ...(viewFree && task && !needsApproval(task)
        ? { result: { state: task.status === "completed" ? "answer" : "failed", text: task.resultText ?? task.error ?? card.lines.join(" ") } } : {}),
    });
    const wokeScreen = this.screenOn ? false : this.wake("sidebar");
    this.openNotificationModal(card.id, wokeScreen);
  }

  /** Whether the card in view is from this Hermes session. A passing alert over it doesn't count. */
  private cardFrom(sessionId: string): boolean {
    const card = this.agentSurfaceLayer;
    const source = card && this.stack.isInView(card, this.alertLayer) ? card.showing()?.source : null;
    return !!sessionId && typeof source === "object" && source?.sessionId === sessionId;
  }

  /** Close a card nobody asked to open once there was time to read it. The task stays unread, so home keeps its line. */
  private leaveUnattended(taskId: string, surface: AgentSurfaceSpec, wokeScreen: boolean): void {
    const card = this.agentSurfaceLayer;
    if (!card) return;
    this.dropUnattended();
    const shownMs = cardShownMs(summarizeAgentSurface(surface));
    const leave = () => {
      const unattended = this.unattendedCard;
      if (!unattended || unattended.surface !== surface) return;
      if (!this.stack.topMatches((top) => top === card)) {
        // Something short is over it.
        unattended.timer = setTimeout(leave, shownMs);
        return;
      }
      this.unattendedCard = null;
      if (wokeScreen) this.sleepWhenIdle = true;
      this.stack.remove(card);
      this.config.requestShellRender();
    };
    this.unattendedCard = { taskId, surface, timer: setTimeout(leave, shownMs) };
  }

  private dropUnattended(): void {
    if (this.unattendedCard) clearTimeout(this.unattendedCard.timer);
    this.unattendedCard = null;
  }

  /** The wearer did something with a card that came up by itself: it is read, and stays until they close it. */
  private attendCard(): void {
    const unattended = this.unattendedCard;
    if (!unattended) return;
    this.dropUnattended();
    if (unattended.surface.kind === "answer") this.savedInstructions = null;
    this.getBackgroundTasks().markRead(unattended.taskId);
  }

  /** Stereo's glance is what the lens shows. */
  onGlance(): boolean {
    return stereoInterface() && this.screenOn && this.focus === "sidebar" && !this.homeWheel && this.stack.isAtBase();
  }

  /** Open a Hermes task: what it waits for the wearer to approve, else the task itself in Activity. */
  private openTask(taskId?: string): void {
    const task = taskId ? this.getBackgroundTasks().get(taskId) : null;
    if (task?.status === "awaiting_confirmation") {
      this.showAgentSurface(this.confirmSurface(task), "confirmation");
      return;
    }
    if (task?.status === "completed" && task.surface && this.openBackgroundTaskSurface(task.id)) return;
    this.openActivity(taskId);
  }

  private confirmSurface(task: BackgroundTaskRecord): AgentSurfaceSpec {
    const surface = buildDelegationConfirmSurface({
      taskId: task.id, task: task.task, preview: task.preview, reason: task.confirmationReason, defaultBackground: task.background,
    });
    approvalDeadline(surface, Date.now(), task.approvalExpiresAtMs);
    return surface;
  }

  private subscribeToChromeSettings(): void {
    if (this.chromeSettingsSubscribed) return;
    this.chromeSettingsSubscribed = true;
    this.lastChromeSettingsKey = chromeSettingsKey();
    onAnySettingChanged(() => {
      const key = chromeSettingsKey();
      if (key === this.lastChromeSettingsKey) return;
      this.lastChromeSettingsKey = key;
      this.config.requestShellRender();
    });
  }

  /**
   * The chrome found, mid-paint, that the bottom switcher's height changed.
   * The controller moves or resizes windows once the paint is over: a
   * window's relayout repaints it, which mustn't happen inside the shell's
   * own paint.
   */
  private switcherBarHeightChanged(): void {
    if (this.switcherBarChangePending) return;
    this.switcherBarChangePending = true;
    setTimeout(() => {
      this.switcherBarChangePending = false;
      this.config.onSwitcherBarHeightChanged?.();
    }, 0);
  }

  /** Add a window (or replace one with the same windowId, keeping its slot). */
  registerWindow(window: ShellWindow): void {
    const existing = this.windows.findIndex((w) => w.windowId === window.windowId);
    if (existing >= 0) {
      this.windows[existing] = window;
      if (existing === this.selectedIndex) this.noteWindowVisible(window.windowId);
    } else {
      this.windows.push(window);
      if (this.windows.length - 1 === this.selectedIndex) this.noteWindowVisible(window.windowId);
    }
    this.config.onWindowsChanged?.();
  }

  /** Move a window to the front of the most-recently-visible order. */
  private noteWindowVisible(windowId: string): void {
    this.mruWindowIds = this.mruWindowIds.filter((id) => id !== windowId);
    this.mruWindowIds.unshift(windowId);
  }

  /** Index of the most recently visible window still in the registry, or -1. */
  private mostRecentWindowIndex(): number {
    for (const id of this.mruWindowIds) {
      const index = this.windows.findIndex((w) => w.windowId === id);
      if (index >= 0) return index;
    }
    return -1;
  }

  removeWindow(windowId: string): void {
    const index = this.windows.findIndex((w) => w.windowId === windowId);
    if (index < 0) return;
    // Closing the window under a selected status bar item (from the system
    // menu) takes the selection with it.
    if (this.selectedStatus?.host.windowId === windowId) this.selectedStatus = null;
    const wasSelected = index === this.selectedIndex;
    this.windows.splice(index, 1);
    this.attention.delete(windowId);
    this.mruWindowIds = this.mruWindowIds.filter((id) => id !== windowId);
    if (wasSelected) {
      // Return to the most recently visible remaining window.
      const mruIndex = this.mostRecentWindowIndex();
      this.selectedIndex =
        mruIndex >= 0 ? mruIndex : Math.min(index, Math.max(0, this.windows.length - 1));
    } else if (this.selectedIndex > index) {
      this.selectedIndex--;
    }
    if (this.focus === "window" && (wasSelected || !this.windows.length)) {
      this.focus = "sidebar";
    }
    if (wasSelected) {
      // Hand the foreground to whatever is now selected.
      const next = this.windows[this.selectedIndex];
      if (next) {
        this.noteWindowVisible(next.windowId);
        next.setForeground?.(true);
        next.requestRender();
      }
    }
    this.config.onWindowsChanged?.();
    this.config.requestShellRender();
  }

  /** Close a window by id, if it is closeable (menu actions route here). */
  closeWindow(windowId: string): void {
    const window = this.windows.find((w) => w.windowId === windowId);
    if (!window || !window.closeable) return;
    try {
      window.close?.();
    } catch (error) {
      console.warn(`window ${window.windowId} close failed`, error);
    }
    this.removeWindow(window.windowId);
  }

  /** Close the foreground window via the shell (the System column's Close window). */
  closeForegroundWindow(): void {
    const window = this.foregroundWindow();
    if (window) this.closeWindow(window.windowId);
  }

  getWindows(): readonly ShellWindow[] {
    return this.windows;
  }

  setWindowAttention(windowId: string, attention: boolean): void {
    if (Boolean(this.attention.get(windowId)) === attention) return;
    this.attention.set(windowId, attention);
    this.config.requestShellRender();
  }

  setBatteryLevels(levels: Partial<ShellChromeState["battery"]>): void {
    const next = { ...this.battery, ...levels };
    const keys = Object.keys(next) as (keyof ShellChromeState["battery"])[];
    if (keys.every((key) => next[key] === this.battery[key])) return;
    this.battery = next;
    for (const listener of Array.from(this.batteryListeners)) listener();
  }

  /** Called after any battery level or charging state changes. Returns an unsubscribe function. */
  onBatteryLevelsChanged(listener: () => void): () => void {
    this.batteryListeners.add(listener);
    return () => {
      this.batteryListeners.delete(listener);
    };
  }

  /**
   * Set or clear an app's top-bar tray icon (a small grayscale image, drawn
   * between the notification icons and the battery indicators). Small and
   * infrequently updated by design; not a framebuffer. With `widget`, the
   * switcher's selection can move onto it. A widget that goes, or stops
   * being one, while the selection is on it leaves the selection on its
   * window, as an ordinary window.
   */
  setTrayIcon(ownerId: string, icon: GrayImage | null, widget?: TrayWidget): void {
    if (icon) {
      this.trayIcons.set(ownerId, { icon, widget });
    } else if (!this.trayIcons.delete(ownerId)) {
      return;
    }
    if ((!icon || !widget) && sameStatusItem(this.selectedStatus?.item, { kind: "widget", key: ownerId })) {
      this.endStatusSelection(true);
    }
    this.config.requestShellRender();
  }

  isScreenOn(): boolean {
    return this.screenOn;
  }

  /** Current G2, R1, and Wear OS watch battery levels (top bar, Glanceboard, assistant). */
  getBatteryLevels(): ShellChromeState["battery"] {
    return this.battery;
  }

  /**
   * The foreground app, or null when only the launcher is showing. The launcher
   * is a pinned window but counts as "no app" for the assistant's context.
   */
  getForegroundApp(): { appId: string; title: string } | null {
    const window = this.foregroundWindow();
    if (!window || window.appId === "launcher") return null;
    return { appId: window.appId, title: window.title };
  }

  noteUserActivity(nowMs = Date.now()): void {
    this.lastInputAtMs = nowMs;
  }

  private get focus(): FocusKind {
    return this.focusKind;
  }

  private set focus(focus: FocusKind) {
    // Stereo's home always comes up on the glance.
    if (focus !== this.focusKind) this.homeWheel = null;
    this.focusKind = focus;
  }

  /** Supply the weather Stereo's glance shows; `requestShellRender` follows when it changes. */
  setGlanceWeather(read: () => GlanceWeather | null): void {
    this.glanceWeather = read;
    if (this.screenOn && stereoInterface()) this.config.requestShellRender();
  }

  /** Where input currently goes: the sidebar strip or the foreground window. */
  getFocus(): FocusKind {
    return this.focus;
  }

  /** True while a shell overlay (menu, dialog, voice input) is above the chrome. */
  hasOverlay(): boolean {
    return !this.stack.isAtBase();
  }

  /** The window whose sidebar icon is at screen (x, y), for mirror touches. */
  windowAtSidebarPoint(x: number, y: number): ShellWindow | null {
    if (stereoInterface()) {
      if (!this.homeWheel) return null;
      const picked = this.chrome.wheelIndexAt(x, y);
      return picked === null ? null : this.homeWindows()[picked] ?? null;
    }
    const windows = this.switcherWindows();
    const index = this.chrome.windowIndexAt(x, y, windows.length);
    return index === null ? null : windows[index] ?? null;
  }

  /**
   * A touch from the phone's mirror on a selectable status bar item's icon
   * (a notification's or an app widget's): select it and go into its
   * window, as a touch on a window's icon focuses that window. False when
   * there is no such icon at (x, y).
   */
  focusStatusItemAt(x: number, y: number): boolean {
    const items = this.selectableStatusItems();
    const touched = this.chrome.statusItemAt(x, y);
    const index = items.findIndex((item) => sameStatusItem(item, touched));
    if (index < 0) return false;
    this.selectStatusItem(items[index]!, index);
    const selected = this.selectedStatus;
    const host = selected && sameStatusItem(selected.item, touched) ? selected.host : null;
    if (!host) return false;
    const alreadyFocused = this.isFocusTarget(host);
    this.focus = "window";
    if (!alreadyFocused) host.onFocus?.(this.lastInput);
    host.requestRender();
    this.syncInputFocus();
    return true;
  }

  /** Whether input focus currently targets this window (regardless of screen state). */
  private isFocusTarget(window: ShellWindow | undefined): boolean {
    return !!window && this.focus === "window" && this.foregroundWindow() === window;
  }

  /**
   * The window ordinary input reaches right now: the foreground window with
   * focus in-window, the screen on, and no shell overlay (notification
   * modal, voice dialog, alert) above it.
   */
  private inputTargetWindow(): ShellWindow | undefined {
    if (!this.screenOn || this.focus !== "window" || !this.stack.isAtBase() || this.activeVoiceLayer) {
      return undefined;
    }
    return this.foregroundWindow();
  }

  /**
   * Tell windows when they gain or lose input focus (ShellWindow.setInputFocus).
   * Called from every shell render request and the input/wake/sleep paths,
   * which between them follow every focus-affecting state change; it diffs
   * against the last notification, so calling it often is cheap.
   */
  private syncInputFocus(): void {
    const target = this.inputTargetWindow();
    const targetId = target?.windowId ?? null;
    if (targetId === this.inputFocusedWindowId) return;
    const previous = this.windows.find((w) => w.windowId === this.inputFocusedWindowId);
    this.inputFocusedWindowId = targetId;
    previous?.setInputFocus?.(false);
    target?.setInputFocus?.(true);
  }

  /** Only an ordinary wake by the wearer picks up instructions left on the lens. */
  wakeForWearer(focus: FocusKind, nowMs = Date.now()): boolean {
    if (!this.wake(focus, nowMs)) return false;
    const saved = this.savedInstructions;
    if (saved && this.stack.isAtBase() && !this.surfaceBlocked()) {
      this.savedInstructions = null;
      if (nowMs < saved.expires) {
        this.showAgentSurface(saved.spec, saved.source);
        this.agentSurfaceLayer?.resumePage(saved.page);
      }
    }
    return true;
  }

  /** Turn the screen on (if off) and set focus. Returns whether it was off. */
  wake(focus: FocusKind, nowMs = Date.now()): boolean {
    this.lastInputAtMs = nowMs;
    this.sleepWhenIdle = false;
    this.briefGlance = false;
    const gaining = focus === "window" ? this.foregroundWindow() : undefined;
    const alreadyFocused = this.isFocusTarget(gaining);
    this.focus = focus;
    if (gaining && !alreadyFocused) gaining.onFocus?.(this.lastInput);
    if (this.screenOn) {
      this.syncInputFocus();
      return false;
    }
    this.screenOn = true;
    this.homeWheel = null;
    this.config.onScreenStateChanged(true);
    for (const window of this.windows) {
      window.setScreenOn?.(true);
    }
    // Refresh the foreground window; the compositor restored its retained
    // frame, but its content may be stale (e.g. a running stopwatch).
    this.foregroundWindow()?.requestRender();
    this.syncInputFocus();
    return true;
  }

  /**
   * Turn the screen off, closing any shell overlays. Sidebar selection is
   * kept, except that one on a status bar item goes back to its window.
   */
  sleep(nowMs = Date.now()): void {
    if (!this.screenOn) return;
    const layer = this.agentSurfaceLayer;
    const showing = layer && !this.unattendedCard && this.stack.topMatches((top) => top === layer) ? layer.showing() : null;
    if (showing?.spec.kind === "answer" && showing.spec.parts.some((part) => part.type === "instructions")) {
      this.savedInstructions = { spec: showing.spec, source: showing.source, page: showing.page, expires: nowMs + INSTRUCTION_RESUME_MS };
    }
    this.returnFromStatusItem();
    this.cancelContextMenuFallback();
    this.shellPressHeld = false;
    this.screenOn = false;
    this.resetHeldVoice();
    this.cancelPendingVoice?.();
    this.pendingAgentSurfaces = [];
    this.heldNotifications.clear();
    this.resultNotices.clear();
    this.queuedSpeech = null;
    this.stack.clearToBase();
    this.sleepWhenIdle = false;
    for (const window of this.windows) {
      window.setScreenOn?.(false);
    }
    this.syncInputFocus();
    this.config.onScreenStateChanged(false);
  }

  /** Foreground and focus a window by id (e.g. a wake path opening content in it). */
  focusWindow(windowId: string): void {
    const index = this.windows.findIndex((w) => w.windowId === windowId);
    if (index < 0) return;
    this.sleepWhenIdle = false;
    const target = this.windows[index];
    const alreadyFocused = this.isFocusTarget(target);
    this.setSelectedIndex(index);
    // Asked for by id, a status bar item's window stays, whether or not it
    // was opened for the selection.
    this.endStatusSelection(target === this.selectedStatus?.host);
    this.focus = "window";
    if (!alreadyFocused) target?.onFocus?.(this.lastInput);
    this.syncInputFocus();
  }

  /** Idle timeout: sleep if the configured timeout elapsed. Returns whether it slept. */
  applyScreenTimeout(nowMs = Date.now()): boolean {
    // An app's own voice capture ends without telling the shell.
    this.showHeldNotifications();
    if (!this.screenOn) return false;
    const screenTimeoutMs = this.config.getScreenTimeoutMs();
    const timeoutMs = this.glancingBriefly() ? Math.min(BRIEF_GLANCE_MS, screenTimeoutMs ?? BRIEF_GLANCE_MS) : screenTimeoutMs;
    if (timeoutMs === null) return false;
    // An open voice dialog suspends the timeout: a long dictation or refine
    // has no button presses, but the screen must stay on for it. Sliding
    // lastInputAtMs forward also restarts the full timeout when it closes.
    // The keyboard dialog likewise: typing happens on the phone, not the
    // ring. An in-flight assistant turn suspends it for the same reason (a
    // tool loop can run for a while with no input); once the turn ends and
    // the Done/Follow-up menu is showing, the normal idle timeout resumes.
    // A foreground window that is playing video holds it off the same way.
    const foreground = stereoInterface() && this.focus === "sidebar" ? null : this.foregroundWindow();
    if (this.activeVoiceLayer?.keepsScreenOn || this.activeKeyboardLayer || this.assistantSession?.isTurnActive() ||
        foreground?.isVoiceCapturing?.() || foreground?.keepsScreenOn?.()) {
      this.lastInputAtMs = nowMs;
      return false;
    }
    if (this.unattendedCard) return false;
    // Let a visible popup finish its countdown without extending the idle deadline.
    if (this.timedPopup && this.stack.topMatches((layer) => layer === this.timedPopup)) return false;
    if (nowMs - this.lastInputAtMs < timeoutMs) return false;
    this.sleep(nowMs);
    return true;
  }

  /**
   * Show a new notification in a shell modal over the app viewport, or queue
   * it behind the one already open (see NotificationModalQueue). If
   * notifications woke the screen, closing the last modal goes back to sleep
   * (matching the old sleep-popup behavior).
   */
  openNotificationModal(notificationKey: string, wokeScreen: boolean): void {
    if (!this.screenOn || !this.canShowNotifications()) return;
    // Apps' own notifications (glucose alerts, say) never wait.
    if (this.wearerEngaged() && !this.appNotifications.has(notificationKey) && !this.resultNotices.get(notificationKey)?.goesOn) {
      this.heldNotifications.add(notificationKey);
      return;
    }
    this.notificationModals.post(notificationKey, wokeScreen, this.appNotifications.has(notificationKey));
    this.config.requestShellRender();
  }

  private inputDialogOpen(): boolean {
    return !!(this.activeVoiceLayer || this.activeKeyboardLayer || this.voiceDialogPending);
  }

  /** Whether the wearer is speaking, typing, reading a reply or deciding on an approval, which a phone notification should not cover. */
  private wearerEngaged(): boolean {
    return !!(this.inputDialogOpen() || this.assistantLayer || this.agentSurfaceLayer || this.activityLayer ||
      this.foregroundWindow()?.isVoiceCapturing?.());
  }

  private glancingBriefly(): boolean {
    return this.briefGlance && this.focus === "sidebar" && this.stack.isAtBase();
  }

  /** The head went down again: a glance it brought up is over. Returns whether the screen went off. */
  headDown(): boolean {
    if (!this.screenOn || !this.glancingBriefly()) return false;
    this.sleep();
    return true;
  }

  /** Turn a screen off again that only came on for something now closed (see sleepWhenIdle). */
  private sleepIfIdle(): void {
    if (!this.sleepWhenIdle || !this.screenOn || this.inputDialogOpen() || !this.stack.isAtBase()) return;
    this.sleep();
    this.config.requestShellRender();
  }

  /** Show the notifications held back while the wearer was busy, once they no longer are. */
  private flushHeldNotifications(): void {
    if (!this.heldNotifications.size && !this.sleepWhenIdle) return;
    // Sending what was said closes one overlay and opens the next: wait that out.
    setTimeout(() => {
      this.showHeldNotifications();
      this.sleepIfIdle();
    }, HELD_NOTIFICATION_DELAY_MS);
  }

  private showHeldNotifications(): void {
    if (!this.screenOn || !this.heldNotifications.size) return;
    const engaged = this.wearerEngaged();
    for (const key of Array.from(this.heldNotifications)) {
      const card = this.resultNotices.get(key)?.card;
      const task = card?.taskId ? this.getBackgroundTasks().get(card.taskId) : null;
      // What was asked about the card in view is what the wearer waits for.
      if (engaged && !(task && this.cardFrom(task.hermesSessionId))) continue;
      this.heldNotifications.delete(key);
      if (!this.isNotificationAvailable(key)) continue;
      if (!card) {
        this.openNotificationModal(key, false);
        continue;
      }
      this.resultNotices.delete(key);
      // How a result shows depends on what is in view now, if it wasn't read meanwhile.
      if (!task || task.unread) this.showHermesResult(card);
    }
  }

  /**
   * A notification went away on the phone: cancelled by its source (e.g. a
   * placeholder replaced moments later by the real notification under another
   * key), or dismissed. A popup queued for it is dropped, and one showing it
   * closes so the next one opens, as if the user had closed it -- unless it
   * is asking to confirm turning off its source, which outlives the
   * notification it dismissed.
   */
  notificationRemoved(notificationKey: string): void {
    this.heldNotifications.delete(notificationKey);
    const popup = this.notificationModals.withdrawn(notificationKey);
    if (popup && !popup.content?.outlivesNotification()) {
      this.closeNotificationModal(popup, notificationKey);
    }
  }

  /**
   * Show an app's own notification the way new Android notifications are
   * shown: in the notification modal, waking the screen for it if it was off.
   */
  postAppNotification(notification: AppNotification): void {
    if (!this.canShowNotifications()) return;
    this.appNotifications.set(notification.key, notification);
    const wokeScreen = this.screenOn ? false : this.wake("sidebar");
    this.openNotificationModal(notification.key, wokeScreen);
  }

  private isNotificationAvailable(notificationKey: string): boolean {
    if (!this.canShowNotifications()) return false;
    if (this.appNotifications.has(notificationKey) || this.resultNotices.has(notificationKey)) return true;
    const notification = readActiveNotifications(ALL_NOTIFICATIONS).find((item) => item.key === notificationKey);
    return !!notification && shouldPopUpNewNotification(notification.packageName);
  }

  private pushNotificationModal(notificationKey: string): NotificationPopup {
    const appNotification = this.appNotifications.get(notificationKey);
    const result = this.resultNotices.get(notificationKey);
    const close = () => this.closeNotificationModal(popup, notificationKey);
    const content = appNotification || result?.result
      ? null
      : new SingleNotificationLayer(notificationKey, { origin: "new-notification-modal", onClose: close });
    // A phone notification's popup closes once left untouched for the
    // "Display new notifications" time, as if closed by hand: the notification
    // stays on the phone and in the status bar. An app's own notification
    // (e.g. a Nightscout alert) is nowhere else to be found, so it stays up.
    const timeout = new NotificationPopupTimeout(
      appNotification ? null
        : result?.result ? answerShownMs(result.result.text)
        : result ? RESULT_NOTICE_MS : newNotificationDisplayTimeoutMs(newNotificationDisplaySetting.get()),
      () => {
        // Something over the popup (a voice dialog) is in use; count that
        // as interaction rather than closing underneath it.
        if (this.stack.topMatches((layer) => layer === popup.modal)) close();
        else timeout.restart();
      },
    );
    // Not through close(), which could put a screen it woke back to sleep.
    const openResult = () => {
      if (!result) return;
      // Those waiting behind it wait on: the next would come up over what this opens.
      for (const key of this.notificationModals.takeQueued()) this.heldNotifications.add(key);
      this.resultNotices.delete(notificationKey);
      this.stack.remove(popup.modal);
      result.open();
      this.flushHeldNotifications();
    };
    const resultLayer = result?.result ? new TaskResultLayer(result.result, {
      onOpen: openResult,
      onDone: () => {
        if (result.taskId) this.getBackgroundTasks().markRead(result.taskId);
        close();
      },
    }) : null;
    const popup: NotificationPopup = {
      content,
      modal: new NotificationPopupLayer({
        // An app's own notification opens in full: its layer is all there is of it.
        summary: () => {
          if (appNotification) return null;
          if (result) return result.result ? null : result;
          const notification = readActiveNotifications(ALL_NOTIFICATIONS).find((item) => item.key === notificationKey);
          return notification ? notificationSummary(notification) : null;
        },
        waiting: () => this.notificationModals.queuedKeys().length,
        full: resultLayer ?? new ShellModalLayer(appNotification ? appNotification.createLayer(close) : content!, this.config.actions),
        onDismissAll: () => {
          this.notificationModals.dismissedAll(popup);
          this.resultNotices.clear();
          this.stack.remove(popup.modal);
          this.config.requestShellRender();
        },
        onOpen: result ? openResult : undefined,
        onInput: () => timeout.restart(),
        onRemoved: () => {
          timeout.stop();
          if (this.timedPopup === popup.modal) this.timedPopup = null;
          if (this.resultInView?.modal === popup.modal) this.resultInView = null;
          // A line only says that there is an answer.
          const thread = result?.result ? this.taskThread(result.taskId) : null;
          if (thread) this.recentAnswer.left(thread);
          this.appNotifications.delete(notificationKey);
          this.notificationModals.removed(popup, this.screenOn);
          this.flushPendingAgentSurface();
        },
      }),
    };
    this.stack.push(popup.modal);
    if (result) this.resultInView = { modal: popup.modal, taskId: result.taskId, close };
    timeout.restart();
    if (timeout.isRunning()) this.timedPopup = popup.modal;
    return popup;
  }

  private closeNotificationModal(popup: NotificationPopup, notificationKey: string): void {
    this.appNotifications.delete(notificationKey);
    this.resultNotices.delete(notificationKey);
    // The queue first: it opens the next notification or puts the screen back
    // to sleep, and then ignores the removal below. remove() rather than a
    // pop, so a menu opened over the modal doesn't leave it stuck.
    this.notificationModals.closed(popup);
    this.stack.remove(popup.modal);
    this.config.requestShellRender();
  }

  /** Called by a window when the user backs out of its root (double-tap). */
  yieldFocusToSidebar(): void {
    if (this.focus === "sidebar") return;
    this.focus = "sidebar";
    // Repaint the window so its selection highlight dims to the unfocused
    // style this frame.
    this.foregroundWindow()?.requestRender();
    this.config.requestShellRender();
  }

  /**
   * Paint the shell surface: transparent chrome, or all-transparent when
   * asleep. The scene also carries the whole display's stereo depth (none
   * under a Full Screen or immersive window).
   */
  paintScene(): Uint8Array {
    if (!this.screenOn) return encodeShellScene([]);
    const planes = this.stack.paintUndimmed();
    const scene = spanCurrent("encode-scene", () => encodeShellScene(planes, uiDepth(this.foregroundWindow()?.appId)));
    this.overlayUnseen = false;
    return scene;
  }

  /**
   * The scene could not be painted or sent, so the lens still shows the last
   * one. Whatever overlay is open must not act on taps meant for that: until
   * a scene gets through, only a double tap, the way back, reaches it.
   */
  sceneFailed(): void {
    this.overlayUnseen = !this.stack.isAtBase();
  }

  paintSurface(): Plane[] {
    if (!this.screenOn) {
      return singlePlane(new GrayImage(screenWidth(), screenHeight(), 0));
    }
    return this.stack.paint();
  }

  /**
   * The brightness factor a shell overlay (a context menu) currently applies
   * to what lies beneath the shell surface, i.e. the window surfaces: 1 when
   * nothing dims them. Read after paintSurface; the controller forwards it to
   * the compositor, which cannot see the shell's layer stack.
   */
  underlayDim(): number {
    const dim = this.stack.baseDim();
    return this.screenOn && dim !== false ? dim : 1;
  }

  async receiveInput(event: InputEvent, frameId = 0): Promise<ShellInputOutcome> {
    if (!acceptInput(event)) return { shell: false, window: false };
    try {
      return await this.routeInput(event, frameId);
    } finally {
      // Whatever the input did (opened an overlay, moved focus, slept the
      // screen), windows learn about the resulting input-focus change.
      this.syncInputFocus();
    }
  }

  private async routeInput(event: InputEvent, frameId: number): Promise<ShellInputOutcome> {
    // Touch-down supplements gestures. It must not wake the screen, operate
    // menus, or cancel the hold-to-escape timer. Apps can opt into it later.
    if (event.type === "ring-press") {
      const window = this.foregroundWindow();
      if (this.screenOn && this.focus === "window" && this.stack.isAtBase() && window) {
        await window.handleInput(event, frameId);
        return { shell: false, window: true };
      }
      return { shell: false, window: false };
    }
    const previous = this.lastInput;
    this.lastInput = event;
    this.attendCard();
    // A visible window may paint a source-dependent indicator (see
    // lastInputEvent); when the source class flips (watch <-> ring/arms),
    // repaint it so the indicator follows the device now in use.
    if (this.screenOn && previous && isWatchInput(previous) !== isWatchInput(event)) {
      this.foregroundWindow()?.requestRender();
    }
    // The stock lifecycle has already interpreted the physical double tap as
    // "wake". Keep that directionality if delivery is delayed or duplicated.
    if (event.type === "display-wake") {
      this.lastInputAtMs = Date.now();
      return { shell: this.applyDisplayWake(event), window: false };
    }

    // The wakeword is handled before the screen-off short-circuit so its
    // configured action can work from a dark screen. With the CFW the stock
    // Even AI app never launches, so the firmware does not power the display
    // for us either -- actions that need it wake the screen themselves.
    if (event.type === "wakeword") {
      if (this.foregroundWindow()?.isVoiceCapturing?.()) return { shell: true, window: false };
      const action = wakeWordActionSetting.get();
      if (action === "off") {
        return { shell: false, window: false };
      }

      this.lastInputAtMs = Date.now();
      this.sleepWhenIdle = false;
      const wokeScreen = !this.screenOn && this.wake("sidebar");
      if (action === "voice-input" && !this.activeVoiceLayer && !this.activeKeyboardLayer) {
        if (this.assistantLayer && !this.threadInView()) {
          // The assistant overlay is up; a wakeword continues that conversation.
          this.startAssistantFollowUp(true);
        } else {
          // Wakeword always targets the assistant first.
          this.openVoiceDialog({ handsFree: true, defaultTarget: "assistant", sleepOnSilence: wokeScreen });
        }
      }
      return { shell: wokeScreen || action === "voice-input", window: false };
    }

    this.lastInputAtMs = Date.now();

    if (!this.screenOn) {
      if (event.type === "click" && stereoInterface()) return { shell: this.wakeToGlance(), window: false };
      const gesture = wakeGestureForInput(event.type);
      return { shell: gesture !== null && this.wakeByGesture(gesture), window: false };
    }

    this.briefGlance = false;
    // Input with nothing open over the app: the wearer is using the screen now.
    if (this.stack.isAtBase()) this.sleepWhenIdle = false;

    // A new press: whatever happened to the one the shell last took for
    // itself, the release that follows this one is not it.
    if (event.type === "long-press" || event.type === "short-then-long-press") {
      this.shellPressHeld = false;
    }

    if (event.type === "short-then-long-press") {
      return this.routeContextMenuGesture(event, frameId);
    }
    if (event.type === "long-press") {
      return this.routeLongPress(event, frameId);
    }
    if (event.type === "long-press-release") {
      const recording = this.foregroundWindow();
      if (!this.shellPressHeld && recording?.isVoiceCapturing?.()) {
        // It ends the app's own recording, whatever has opened above it since.
        await recording.handleInput(event, frameId);
        return { shell: false, window: true };
      }
      this.activeVoiceLayer?.pressReleased();
      if (this.shellPressHeld) {
        // A press the shell took (it woke the screen, or started voice
        // input): the window never saw it go down.
        this.shellPressHeld = false;
        this.shellPressReleasedEarly = true;
        return { shell: true, window: false };
      }
      if (this.activeVoiceLayer || !this.stack.isAtBase() || this.focus !== "window") {
        return { shell: true, window: false };
      }
      const window = this.foregroundWindow();
      if (!window) {
        return { shell: true, window: false };
      }
      await window.handleInput(event, frameId);
      return { shell: false, window: true };
    }

    if (!this.stack.isAtBase()) {
      if (this.overlayUnseen && event.type !== "double-click") this.config.requestShellRender();
      else await this.stack.handleInput(event);
      return { shell: true, window: false };
    }

    if (this.focus === "sidebar") {
      // Synchronous, so the frame can be current for the spans it records.
      return runWithFrame(frameId, () => this.handleSidebarInput(event));
    }

    const window = this.foregroundWindow();
    if (window) {
      // The window owns frameId from here (render or explicit finish).
      const delivered = isDirectionalInput(event) && !window.acceptsDirectional ? directionalFallback(event) : event;
      await window.handleInput(delivered, frameId);
      return { shell: false, window: true };
    }
    return { shell: false, window: false };
  }

  /**
   * The context-menu gesture (tap-then-hold, or a long press Settings >
   * Gestures sends here): hand it to the foreground window, which opens its
   * context menu, or moves between that menu's columns when it is already
   * open. From the app switcher the window takes focus first. A window gets
   * CONTEXT_MENU_FALLBACK_MS to answer before the shell draws the System
   * entries itself. Under the voice dialog or another shell overlay (that
   * shell-drawn menu among them: it has the one column) the gesture does
   * nothing.
   */
  private async routeContextMenuGesture(event: InputEvent, frameId: number): Promise<ShellInputOutcome> {
    if (this.activeVoiceLayer || !this.stack.isAtBase()) {
      return { shell: true, window: false };
    }
    // On Stereo's running apps the gesture is for the one picked.
    const picked = this.homeWheel ? this.homeWindows()[this.homeIndex()] : undefined;
    if (picked) this.focusWindow(picked.windowId);
    const window = this.foregroundWindow();
    if (!window) {
      return { shell: true, window: false };
    }
    this.focusForegroundWindow(window);
    if (!window.contextMenuOpen?.()) this.startContextMenuFallback(window.windowId);
    // The window owns frameId from here (render or explicit finish).
    await window.handleInput(event, frameId);
    return { shell: true, window: true };
  }

  /**
   * A long press with the screen on. Over the window's open context menu it
   * is the menu's (it moves between the columns), and a window that claims
   * long-press for a move of its own gets it; from the app switcher either
   * focuses the window first. Otherwise it does what Settings > Gestures
   * says: voice input, or the context menu (also where the host has no
   * microphone). Its later release is consumed while a shell overlay is up,
   * so one the shell acted on cannot leak into the app.
   */
  private async routeLongPress(event: Extract<InputEvent, { type: "long-press" }>, frameId: number): Promise<ShellInputOutcome> {
    if (this.activeVoiceLayer || !this.stack.isAtBase()) {
      // Hold to continue only when the voice dialog itself has input focus.
      if (this.stack.topMatches((top) => top === this.activeVoiceLayer)) {
        this.shellPressHeld = true;
        await this.stack.handleInput(event);
      } else if (this.overlayUnseen) {
        // Nothing the wearer can see to speak about.
      } else if (this.agentSurfaceLayer?.editsOnHold() && this.stack.topMatches((top) => top === this.agentSurfaceLayer)) {
        await this.stack.handleInput(event);
      } else if (this.threadInView()) {
        this.startLongPressVoiceInput("assistant");
      }
      return { shell: true, window: false };
    }
    const window = this.foregroundWindow();
    if (!window) {
      return { shell: true, window: false };
    }
    // On Stereo's home no window shows, so a hold there is never one's own.
    const onHome = stereoInterface() && this.focus === "sidebar";
    if (!onHome && (window.contextMenuOpen?.() || window.claimsLongPress?.())) {
      this.focusForegroundWindow(window);
      // The window owns frameId from here (render or explicit finish).
      await window.handleInput(event, frameId);
      return { shell: true, window: true };
    }
    if (longPressActionSetting.get() === "context-menu" || this.config.voiceInputEnabled === false) {
      return this.routeContextMenuGesture({ ...event, type: "short-then-long-press" }, frameId);
    }
    this.startLongPressVoiceInput();
    return { shell: true, window: false };
  }

  /** Move input focus from the app switcher into the foreground window, for a gesture aimed at it. */
  private focusForegroundWindow(window: ShellWindow): void {
    if (this.focus !== "sidebar") return;
    this.focus = "window";
    window.onFocus?.(this.lastInput);
  }

  /**
   * Where a wake that is no gesture of the user's own lands (a head tilt, a
   * key on a paired keyboard): where the first wake gesture set to the app
   * switcher or the last app does (Settings > Gestures).
   */
  userWakeFocus(): FocusKind {
    return this.wakeFocusFor(regularUiDestination(wakeGestures()));
  }

  /** Where a wake to `destination` puts focus: the last app only while there is one. */
  private wakeFocusFor(destination: WakeDestination): FocusKind {
    return destination === "last-app" && this.foregroundWindow() ? "window" : "sidebar";
  }

  /**
   * A wake gesture arrived with the screen off: do what Settings > Wake
   * gestures gives it. Returns whether the screen came on. The Glanceboard
   * is not the shell's to show: the controller hands the gesture to the
   * glance host before the shell sees it, so one that still gets here (the
   * Glanceboard is turned off) does nothing, or in Stereo brings up its glance.
   */
  private wakeByGesture(gesture: WakeGesture): boolean {
    const destination = wakeGestureDestination(gesture);
    if (destination === "glanceboard") return stereoInterface() && this.wakeForWearer("sidebar");
    this.shellPressHeld = wakeGestureIsHeld(gesture);
    this.shellPressReleasedEarly = false;
    if (destination === "voice") {
      // As the wakeword does: the dialog opens over the switcher, aimed at
      // the assistant.
      this.wake("sidebar");
      this.openHeldPressVoiceDialog(wakeListenUntil(gesture), "assistant");
    } else {
      this.wakeForWearer(this.wakeFocusFor(destination));
    }
    return true;
  }

  /** Stereo's glance for a moment, as a tap or a head tilt brings it up. */
  private wakeToGlance(): boolean {
    const woke = this.wakeForWearer("sidebar");
    this.briefGlance = this.stack.isAtBase();
    return woke;
  }

  /**
   * The stock display lifecycle woke (see the display-wake input event):
   * turn the screen on if it is off, and return whether it was. A physical
   * double tap is the Double-tap wake gesture; anything else is a plain wake
   * of the regular UI. So is a double tap set to a Glanceboard that did not
   * show: the glasses' display is already awake and waiting for a page.
   */
  applyDisplayWake(event: InputEvent): boolean {
    if (this.screenOn) return false;
    if (event.type === "display-wake" && event.doubleTap && this.wakeByGesture("double-tap")) return true;
    if (stereoInterface()) return this.wakeToGlance();
    return this.wakeForWearer(this.userWakeFocus());
  }

  /**
   * A long press set to voice input (Settings > Gestures): open the voice
   * dialog, listening until what the long press's Listen until says. The
   * transcript is aimed at the app in front when focus is in its window, and
   * at the assistant from the app switcher. Over an answer it is a follow-up
   * to that, whatever the long press is set to.
   */
  private startLongPressVoiceInput(target = this.focus === "window" ? this.windowVoiceTarget() : "assistant"): void {
    if (this.voiceDialogPending || this.activeKeyboardLayer) return;
    this.shellPressHeld = true;
    this.shellPressReleasedEarly = false;
    this.openHeldPressVoiceDialog(longPressListenUntilSetting.get(), target);
  }

  /**
   * Open the voice dialog for a gesture set to voice input (a wake gesture,
   * or a long press with the screen on), listening until what its Listen
   * until setting says. Until release needs the press still down when the
   * mic starts: if it was let go while the dialog was opening (a
   * microphone-permission prompt, typically), the dialog listens until a tap
   * instead.
   */
  private openHeldPressVoiceDialog(listenUntil: ListenUntil, defaultTarget: VoiceDialogOptions["defaultTarget"]): void {
    this.openVoiceDialog(() => {
      const untilRelease = listenUntil === "release" && !this.shellPressReleasedEarly;
      return {
        defaultTarget,
        handsFree: listenUntil === "silence",
        finishOnClick: listenUntil !== "silence",
        heldPress: untilRelease,
        releaseEndsCapture: untilRelease,
      };
    });
  }

  foregroundWindow(): ShellWindow | undefined {
    return this.windows[this.selectedIndex] ?? this.windows[0];
  }

  /**
   * Screen rect actually occupied by content, for cropping screenshots: the
   * foreground window's band (full height for a max-height window, the
   * vertical-position-dependent 288px band otherwise) plus the switcher: a
   * side strip's icon columns (minus the outer dead strip the one-column
   * variant leaves), or the row under it, and the window frame's sides. A
   * popup switcher lies within the band.
   */
  screenshotCropRect(): { x: number; y: number; width: number; height: number } {
    const appId = this.foregroundWindow()?.appId;
    const heightMode = this.foregroundWindow()?.heightMode ?? "min";
    const viewport = appViewportRect(heightMode, appId);
    let left = viewport.x, right = viewport.x + viewport.width;
    if (sidebarWidth(appId) > 0) {
      const strip = sidebarContentSpan(this.windows.length);
      left = Math.min(left, strip.left);
      right = Math.max(right, strip.right);
    }
    if (windowFramed(appId)) {
      left -= 1;
      right += 1;
    }
    const y = windowTop(heightMode, appId);
    const bottom = y + windowBandHeight(heightMode, appId) + switcherRowHeight(appId);
    return { x: left, y, width: right - left, height: bottom - y };
  }

  /**
   * Compact description of where input is currently going, for the frame
   * timing export: "which app was drawing" is usually the first thing you need
   * to interpret an input-to-display latency, and it is not recoverable from
   * the input event itself.
   */
  describeInputTarget(): string {
    const foreground = this.foregroundWindow()?.windowId ?? "none";
    if (!this.screenOn) return `fg=${foreground} target=screen-off`;
    if (this.activeVoiceLayer) return `fg=${foreground} target=voice`;
    if (this.activeKeyboardLayer?.shownOnGlasses) return `fg=${foreground} target=keyboard`;
    if (!this.stack.isAtBase()) return `fg=${foreground} target=shell-overlay`;
    return `fg=${foreground} target=${this.focus}`;
  }

  /**
   * The most recent input event received, from any source. Windows whose
   * appearance depends on the input device in use (e.g. the launcher's
   * defocused selection preview) can read it at paint time; the shell
   * repaints the foreground window whenever the source class changes, so
   * such paints stay current even while the window is not focused.
   */
  lastInputEvent(): InputEvent | null {
    return this.lastInput;
  }

  /** Whether the most recent input came from the watch (see lastInputEvent). */
  lastInputWasWatch(): boolean {
    return this.lastInput !== null && isWatchInput(this.lastInput);
  }

  /** Whether a window is the current input target (foreground + focus in-window). */
  isWindowFocused(windowId: string): boolean {
    return this.screenOn && this.focus === "window" && this.foregroundWindow()?.windowId === windowId;
  }

  /**
   * Whether a window's content is on screen: it's the foreground window and the
   * screen is on. Focus-independent — the app viewport stays visible while the
   * sidebar is focused (the sidebar is just the left strip).
   */
  isWindowVisible(windowId: string): boolean {
    return this.screenOn && this.foregroundWindow()?.windowId === windowId;
  }

  private handleSidebarInput(event: InputEvent): ShellInputOutcome {
    if (stereoInterface()) return this.handleHomeInput(event);
    const type = isDirectionalInput(event) ? SWITCHER_SWIPES[switcherPosition()][event.type] : event.type;
    switch (type) {
      case "double-click":
        // A double-tap at the root (the app switcher selected) turns the
        // display off — from the ring and the watch scheme alike; watch-scheme
        // gestures wake it again (or a ring double-tap does).
        this.sleep();
        return { shell: true, window: false };
      case "scroll-up":
        this.moveSelection(-1);
        return { shell: true, window: false };
      case "scroll-down":
        this.moveSelection(1);
        return { shell: true, window: false };
      case "click":
        if (this.windows.length) {
          this.focus = "window";
          this.foregroundWindow()?.onFocus?.(this.lastInput);
          // Repaint the window now so its selection highlight reflects focus
          // this frame, not one frame late.
          this.foregroundWindow()?.requestRender();
        }
        return { shell: true, window: false };
      default:
        return { shell: false, window: false };
    }
  }

  private launcherWindow(): ShellWindow | undefined {
    return this.windows.find((window) => window.appId === LAUNCHER_APP_ID);
  }

  /** The windows on Stereo's wheel of running apps, those closed since it came up left out. */
  private homeWindows(): ShellWindow[] {
    return (this.homeWheel?.windowIds ?? [])
      .map((id) => this.windows.find((window) => window.windowId === id))
      .filter((window): window is ShellWindow => !!window);
  }

  /** Which of them is picked; it stays in range as they close. */
  private homeIndex(): number {
    return Math.max(0, Math.min(this.homeWheel?.index ?? 0, this.homeWindows().length - 1));
  }

  /**
   * Input to Stereo's home. On the glance a scroll brings up the running apps
   * and a tap the app drawer, or what Hermes has waiting for the wearer; on the running apps a scroll moves between them
   * and a tap opens the one picked. A double tap goes back from them to the
   * glance, and from the glance to a dark lens.
   */
  private handleHomeInput(event: InputEvent): ShellInputOutcome {
    const { type } = isDirectionalInput(event) ? directionalFallback(event) : event;
    const handled = { shell: true, window: false };
    switch (type) {
      case "scroll-up":
      case "scroll-down":
        this.moveHomeSelection(type === "scroll-up" ? -1 : 1);
        return handled;
      case "click": {
        const task = this.homeWheel ? null : this.taskLine();
        if (task && task.state !== "working") {
          this.openTask(task.taskId);
          return handled;
        }
        const target = this.homeWheel ? this.homeWindows()[this.homeIndex()] : this.launcherWindow() ?? this.foregroundWindow();
        if (target) {
          this.focusWindow(target.windowId);
          target.requestRender();
        }
        return handled;
      }
      case "double-click":
        if (this.homeWheel) this.homeWheel = null;
        else this.sleep();
        return handled;
      default:
        return { shell: false, window: false };
    }
  }

  /**
   * Scroll among the running apps. The first scroll only brings them up, on
   * the app that was last in front; the rest follow from the latest used to
   * the earliest, and then the app drawer.
   */
  private moveHomeSelection(steps: -1 | 1): void {
    const wheel = this.homeWheel;
    if (!wheel) {
      const launcher = this.launcherWindow();
      const recent = this.mruWindowIds.filter((id) => id !== launcher?.windowId);
      const rest = this.windows.map((window) => window.windowId).filter((id) => id !== launcher?.windowId && !recent.includes(id));
      this.homeWheel = { windowIds: [...recent, ...rest, ...(launcher ? [launcher.windowId] : [])], index: 0 };
      return;
    }
    const next = wheelIndex(this.homeIndex(), steps, this.homeWindows().length);
    if (next === null) return;
    wheel.index = next;
    this.chrome.turnWheel(steps);
  }

  private taskLine(): TaskLine | null {
    return taskLine(this.getBackgroundTasks().list(), Date.now());
  }

  /** Whether windows' icons are in view, so that one that moves is worth a repaint. */
  showsWindowIcons(): boolean {
    return this.screenOn && (!stereoInterface() || this.stereoHome()?.view === "running");
  }

  private stereoHome(): StereoHome | null {
    if (!stereoInterface() || this.focus !== "sidebar") return null;
    // The glance would only flash up between "Hey Even" and the voice view.
    if (this.voiceDialogPending) return { view: "clear" };
    if (!this.homeWheel) return { view: "glance", weather: this.glanceWeather(), task: this.taskLine() };
    return { view: "running", windows: this.homeWindows().map((window) => this.chromeWindow(window)), index: this.homeIndex() };
  }

  /**
   * Step the switcher's selection through the windows and then, with a
   * bottom switcher, on through the status bar's selectable items whose
   * icons are showing (notifications, then app widgets), wrapping round at
   * either end.
   */
  private moveSelection(delta: number): void {
    const windows = this.switcherWindows();
    const items = this.selectableStatusItems();
    const count = windows.length + items.length;
    if (!count) return;
    let current = this.selectedIndex;
    const selected = this.selectedStatus;
    if (selected) {
      // Once its item has gone, the selection stands between the
      // neighbours it left.
      const at = items.findIndex((item) => sameStatusItem(item, selected.item));
      current = windows.length + (at >= 0 ? at : Math.min(selected.index, items.length) - (delta > 0 ? 1 : 0));
    }
    const next = (((current + delta) % count) + count) % count;
    if (next < windows.length) {
      this.selectSwitcherWindow(windows[next]!);
    } else {
      this.selectStatusItem(items[next - windows.length]!, next - windows.length);
    }
  }

  /**
   * Windows with an icon in the switcher: all of them, except a window
   * opened just to show a selected status bar item.
   */
  private switcherWindows(): ShellWindow[] {
    const hidden = this.selectedStatus?.transient ? this.selectedStatus.host : null;
    return hidden ? this.windows.filter((window) => window !== hidden) : this.windows;
  }

  /**
   * The status bar items the switcher's selection can move onto, in order:
   * with a bottom switcher (the selection reaches them past the last
   * window), those whose icons are showing that have a window to show,
   * which notifications have where the host gives the Notifications window,
   * and app widgets always do.
   */
  private selectableStatusItems(): StatusItem[] {
    if (switcherPosition() !== "bottom") return [];
    return this.chrome.statusItems().filter((item) => item.kind === "notification"
      ? !!this.config.openNotificationsWindow
      : !!this.trayIcons.get(item.key)?.widget);
  }

  /** Move the switcher's selection onto a window, off a status bar item if it was on one. */
  private selectSwitcherWindow(window: ShellWindow): void {
    // Foreground first, so a status bar item's window closing with its
    // selection can't hand the foreground elsewhere first.
    this.setSelectedIndex(this.windows.indexOf(window));
    this.endStatusSelection(window === this.selectedStatus?.host);
  }

  /**
   * Move the switcher's selection onto a status bar item: its window
   * (opened in the background first, if need be) comes to the foreground,
   * a notification's showing its detail view. The window the selection was
   * on before is left as endStatusSelection leaves it, unless it is this
   * one too.
   */
  private selectStatusItem(item: StatusItem, index: number): void {
    const previous = this.selectedStatus;
    if (previous && sameStatusItem(previous.item, item)) {
      previous.index = index;
      return;
    }
    const returnWindowId = previous ? previous.returnWindowId : (this.foregroundWindow()?.windowId ?? null);
    const opened = this.openStatusItemWindow(item);
    const hostIndex = opened ? this.windows.indexOf(opened.window) : -1;
    if (!opened || hostIndex < 0) return;
    const host = opened.window;
    const sameHost = previous?.host === host;
    if (sameHost && previous.detail) previous.detail.stack.popThrough(previous.detail.layer);
    const detail = item.kind === "notification" && opened.stack
      ? { stack: opened.stack, layer: this.notificationDetailLayer(item.key) } : null;
    if (detail) detail.stack.push(detail.layer);
    this.selectedStatus = {
      item, index, host, detail, returnWindowId,
      transient: sameHost ? previous.transient : opened.opened,
    };
    if (hostIndex === this.selectedIndex) {
      host.requestRender();
    } else {
      this.setSelectedIndex(hostIndex);
    }
    if (previous && !sameHost) this.releaseStatusWindow(previous, false);
  }

  /**
   * The window a status bar item shows in, opened in the background unless
   * it is open already (`opened` says this call opened it), and for a
   * notification, the stack its detail view goes on.
   */
  private openStatusItemWindow(item: StatusItem): { window: ShellWindow; opened: boolean; stack?: LayerStack } | null {
    if (item.kind === "widget") return this.trayIcons.get(item.key)?.widget?.openWindow() ?? null;
    const opened = this.config.openNotificationsWindow?.();
    return opened ? { window: opened.window.window, opened: opened.opened, stack: opened.window.stack } : null;
  }

  /**
   * Take the switcher's selection off its status bar item, leaving its
   * window as releaseStatusWindow does.
   */
  private endStatusSelection(keepWindow = false): void {
    const selected = this.selectedStatus;
    if (!selected) return;
    this.selectedStatus = null;
    this.releaseStatusWindow(selected, keepWindow);
  }

  /**
   * A status bar item's window, once the selection has left the item: it
   * drops a notification's detail view (and anything opened over it), and
   * closes if it was opened for the selection, unless `keepWindow` (it is
   * the window being selected instead).
   */
  private releaseStatusWindow(selection: StatusSelection, keepWindow: boolean): void {
    if (selection.detail) selection.detail.stack.popThrough(selection.detail.layer);
    if (selection.transient && !keepWindow) {
      this.closeWindow(selection.host.windowId);
      return;
    }
    selection.host.requestRender();
    // A window opened for the selection is now one with an icon of its own.
    if (selection.transient) this.config.onWindowsChanged?.();
  }

  /** End a status bar item selection by going back to the window selected before it. */
  private returnFromStatusItem(): void {
    const selected = this.selectedStatus;
    if (!selected) return;
    const back = this.windows.find((window) => window.windowId === selected.returnWindowId);
    if (back) this.setSelectedIndex(this.windows.indexOf(back));
    this.endStatusSelection(back === selected.host);
  }

  private notificationDetailLayer(key: string): SingleNotificationLayer {
    const layer: SingleNotificationLayer = new SingleNotificationLayer(key, {
      origin: "notification-tray",
      onClose: (_ctx, gone) => this.notificationDetailClosed(layer, gone),
    });
    return layer;
  }

  /**
   * A selected notification's detail view asked to close. Back (or a
   * double-tap) hands focus back to the switcher, its selection still on
   * the notification. Once the notification is gone (dismissed, or removed
   * by an action), the selection also moves on to the status bar item that
   * took its place, or back to the windows when there are none left; that
   * waits for the current paint to finish, since a vanished notification
   * closes its view from inside its paint.
   */
  private notificationDetailClosed(layer: SingleNotificationLayer, gone: boolean): void {
    if (!gone) {
      if (this.selectedStatus?.detail?.layer === layer) this.yieldFocusToSidebar();
      return;
    }
    setTimeout(() => {
      const selected = this.selectedStatus;
      if (selected?.detail?.layer !== layer) return;
      this.focus = "sidebar";
      const items = this.selectableStatusItems().filter((item) => !sameStatusItem(item, selected.item));
      const windows = this.switcherWindows();
      if (items.length) {
        const index = Math.min(selected.index, items.length - 1);
        this.selectStatusItem(items[index]!, index);
      } else if (windows.length) {
        this.selectSwitcherWindow(windows[windows.length - 1]!);
      }
      this.config.requestShellRender();
    }, 0);
  }

  /** Change selection; the selected window is the foreground window. */
  private setSelectedIndex(index: number): void {
    if (index === this.selectedIndex) return;
    const previous = this.windows[this.selectedIndex];
    this.selectedIndex = index;
    const next = this.windows[index];
    if (next) this.noteWindowVisible(next.windowId);
    // Bringing a window forward has taken 50-110 ms of an input's handling at
    // times; the spans say which of its steps did (no-ops without a frame).
    spanCurrent("window-background", () => previous?.setForeground?.(false));
    spanCurrent("window-foreground", () => next?.setForeground?.(true));
    spanCurrent("window-request-render", () => next?.requestRender());
    spanCurrent("windows-changed", () => this.config.onWindowsChanged?.());
  }

  // True while a voice-dialog open waits on prepareVoiceCapture (e.g. the
  // preview-mode permission prompt); a second tap must not queue another open.
  private voiceDialogPending = false;
  private cancelPendingVoice?: () => void;
  private heldVoiceInput = false;
  private heldVoiceReleased = false;

  private resetHeldVoice(): void {
    this.heldVoiceInput = this.heldVoiceReleased = false;
  }

  /**
   * Open the voice dialog once the capture is ready for it. `options` may be
   * a function, read at that point: what applies can change while a
   * microphone-permission prompt is up.
   */
  private openVoiceDialog(options: VoiceDialogOptions | (() => VoiceDialogOptions)): void {
    if (this.config.voiceInputEnabled === false || this.voiceDialogPending) return;
    const own = typeof options === "function" ? undefined : options.sendTargets;
    const thread = own ? null : this.voiceThread();
    const targets = own ?? this.buildVoiceSendTargets(thread);
    this.voiceDialogPending = true;
    const cancel = () => {
      this.voiceDialogPending = false;
      this.cancelPendingVoice = undefined;
      if (typeof options !== "function") options.onCancelled?.();
    };
    this.cancelPendingVoice = cancel;
    void (async () => {
      let ready = true;
      try {
        ready = (await this.config.prepareVoiceCapture?.()) ?? true;
      } catch {
        ready = false;
      }
      if (this.cancelPendingVoice !== cancel) return;
      this.cancelPendingVoice = undefined;
      this.voiceDialogPending = false;
      // Re-checked after the await: another path may have opened a dialog
      // (or torn down the base state) while a permission prompt was up.
      const resolved = typeof options === "function" ? options() : options;
      if (!ready || !this.screenOn || this.activeVoiceLayer || this.activeKeyboardLayer || resolved.stillValid?.() === false) {
        this.resetHeldVoice();
        resolved.onCancelled?.();
        this.flushPendingAgentSurface();
        return;
      }
      this.openVoiceDialogNow({ ...resolved, sendTargets: resolved.sendTargets ?? targets, thread });
      this.config.requestShellRender();
    })();
  }

  /** Only windows accepting text are dictation targets. Resolve before mic preparation. */
  private windowVoiceTarget(): VoiceDialogOptions["defaultTarget"] {
    return this.foregroundWindow()?.receiveTextInput ? "app" : "assistant";
  }

  private openVoiceDialogNow(options: VoiceDialogOptions): void {
    const targets = options.sendTargets ?? this.buildVoiceSendTargets(options.thread ?? null);
    let defaultIndex = targets.findIndex((target) => target.id === options.defaultTarget);
    if (defaultIndex < 0) defaultIndex = 0;
    // Keep review for edits and dictation, even if the intended window
    // disappeared during microphone preparation.
    const autoSend =
      options.defaultTarget === "assistant" &&
      targets[defaultIndex]?.id === "assistant" &&
      assistantSkipConfirmationSetting.get();

    const layer = new VoiceInputLayer({
      actions: this.config.actions,
      onClosed: (sentTo) => {
        if (sentTo !== "app") options.onCancelled?.();
        if (this.activeVoiceLayer === layer) {
          this.activeVoiceLayer = null;
          this.resetHeldVoice();
          voiceActivity.setActive(false);
          this.editingDraft = null;
          // The idle countdown restarts in full once voice input ends.
          this.noteUserActivity();
          this.flushPendingAgentSurface();
        }
      },
      dismiss: () => {
        // Wherever it sits: an alert may have opened over it.
        this.stack.remove(layer);
      },
      onSilence: () => {
        if (options.sleepOnSilence && this.stack.isAtBase()) this.sleep();
      },
      sendTargets: targets,
      defaultTargetIndex: defaultIndex,
      finishOnClick: options.finishOnClick ?? false,
      handsFree: options.handsFree ?? false,
      heldPress: options.heldPress ?? false,
      releaseEndsCapture: options.releaseEndsCapture,
      autoSend,
      ...(options.thread && targets[defaultIndex]?.id === "assistant"
        ? { about: options.thread.about, onNewQuestion: () => this.buildVoiceSendTargets(null) } : {}),
    });
    this.activeVoiceLayer = layer;
    this.editingDraft = options.editingDraft ?? null;
    voiceActivity.setActive(true);
    this.stack.push(layer);
    layer.startCapture();
    if (this.heldVoiceReleased) {
      this.heldVoiceReleased = false;
      layer.endCapture();
    }
  }

  /**
   * The send destinations offered by the voice dialog: the assistant (when an
   * API key is configured) and/or typing into the foreground window (when it
   * accepts text). Order fixes the menu row order. With a `thread` the words
   * go on in it, unless they are sent as a new question.
   */
  private buildVoiceSendTargets(thread: AnswerThread | null): VoiceSendTarget[] {
    const origin = this.foregroundWindow();
    const context = origin?.textInputContext;
    const targets: VoiceSendTarget[] = [];
    if (this.isAssistantAvailable()) {
      targets.push(thread
        ? { id: "assistant", label: "Send follow-up", onSend: (text) => this.followUp(thread, text) }
        : { id: "assistant", label: "Send to Assistant", onSend: (text) => this.ask(text) });
      if (thread) targets.push({ id: "new-question", label: "New question", onSend: (text) => this.ask(text) });
    }
    if (origin?.receiveTextInput) {
      targets.push({
        id: "app",
        label: "Type Into App",
        unavailable: () => !this.windows.includes(origin) ? "Window closed"
          : !origin.receiveTextInput || origin.textInputContext !== context ? "Input changed" : undefined,
        onSend: (text) => origin.receiveTextInput?.(text),
      });
    }
    // Nowhere to type and no assistant: "open music" and the like still work,
    // and anything else says what to set up.
    if (targets.length === 0) {
      targets.push({
        id: "assistant",
        label: "Send",
        onSend: (text) => this.sendToAssistant(text),
      });
    }
    return targets;
  }

  /** Deliver a text string to the foreground window (e.g. finalized voice input). */
  sendTextToForegroundWindow(text: string, options?: { submit?: boolean }): void {
    this.foregroundWindow()?.receiveTextInput?.(text, options);
  }

  /**
   * Offer a hardware-keyboard key to the window that has input focus. True
   * when that window takes keys (ShellWindow.handleKeyEvent) and got this
   * one; false when the key is the caller's to interpret: the screen is off,
   * the sidebar or a shell overlay has focus, or the window has no use for
   * keys. Typing counts as activity for the screen timeout.
   */
  receiveKeyEvent(event: KeyEvent): boolean {
    const window = this.inputTargetWindow();
    if (!window?.handleKeyEvent) return false;
    if (event.phase === "down") this.lastInputAtMs = Date.now();
    window.handleKeyEvent(event);
    return true;
  }

  /**
   * Open the voice dialog aimed at the foreground window. Called when the
   * user picks Voice input from the context menu (or an app asks via a
   * start-voice-input message). The menu click already ended the press, so
   * the dialog finishes on click instead of long-press-release. Returns
   * false when the dialog can't open now (voice input disabled, screen off,
   * another dialog or overlay up); true means it is opening, though a
   * microphone-permission prompt can still stop it.
   */
  startVoiceInput(onCancelled = this.foregroundWindow()?.onVoiceInputCancelled): boolean {
    if (this.config.voiceInputEnabled === false || this.voiceDialogPending ||
        !this.screenOn || this.activeVoiceLayer || this.activeKeyboardLayer || !this.stack.isAtBase()) {
      onCancelled?.();
      return false;
    }
    // Prefer dictation when this window accepts it.
    this.focus = "window";
    this.openVoiceDialog({ finishOnClick: true, defaultTarget: this.windowVoiceTarget(), onCancelled });
    this.config.requestShellRender();
    return true;
  }

  /** Start voice capture from the ring's camera tap, aimed at the open app. */
  startHeldVoiceInput(): boolean {
    if (this.heldVoiceInput) return true;
    if (this.config.voiceInputEnabled === false || this.voiceDialogPending ||
        this.activeVoiceLayer || this.activeKeyboardLayer ||
        (!this.stack.isAtBase() && !this.assistantLayer && !this.threadInView())) return false;
    this.heldVoiceInput = true;
    this.heldVoiceReleased = false;
    if (!this.screenOn) this.wake(this.userWakeFocus());
    if (this.assistantLayer) {
      this.startAssistantFollowUp(false);
      if (!this.activeVoiceLayer) this.resetHeldVoice();
    } else if (this.threadInView()) {
      this.openVoiceDialog({ defaultTarget: "assistant" });
    } else {
      this.openVoiceDialog({ defaultTarget: this.windowVoiceTarget() });
    }
    this.config.requestShellRender();
    return true;
  }

  stopHeldVoiceInput(): void {
    if (!this.heldVoiceInput) return;
    this.heldVoiceInput = false;
    this.heldVoiceReleased = this.voiceDialogPending;
    this.activeVoiceLayer?.endCapture();
    this.config.requestShellRender();
  }

  toggleHeldVoiceInput(): boolean {
    if (this.heldVoiceInput) {
      this.stopHeldVoiceInput();
      return true;
    }
    return this.startHeldVoiceInput();
  }

  /**
   * Open the keyboard dialog: the voice dialog's typed twin, driven by the
   * phone's keyboard button (beside the mic button, whose wakeword this
   * mirrors: it wakes a dark screen too). Over the assistant overlay the text
   * continues that conversation; otherwise it goes to the usual destinations
   * with Send to Assistant highlighted. Returns the session the phone types
   * into (the already-open one if there is one), or null while a voice
   * dialog is up. The phone can keep the dialog off the glasses (see
   * KeyboardInputVisibility); that choice persists across dialogs. Given
   * `only`, a new dialog offers that one destination instead.
   */
  startKeyboardInput(only?: VoiceSendTarget): KeyboardInputSession | null {
    if (this.activeKeyboardLayer) return this.activeKeyboardLayer;
    if (this.activeVoiceLayer || this.foregroundWindow()?.isVoiceCapturing?.()) return null;
    const storedVisibility = getStringSetting(KEYBOARD_INPUT_VISIBILITY_KEY, "both");
    const visibility: KeyboardInputVisibility =
      storedVisibility === "phone" || storedVisibility === "glasses" ? storedVisibility : "both";
    if (visibility !== "phone" && !this.screenOn) this.wake("sidebar");
    const assistantLayer = this.assistantLayer;
    const assistantSession = this.assistantSession;
    let targets: VoiceSendTarget[];
    let defaultIndex = 0;
    if (assistantLayer && assistantSession) {
      targets = [
        {
          id: "assistant",
          label: "Send",
          // Phone-only, the overlay can close while the dialog is open; the
          // text then starts a fresh overlay on the same conversation.
          onSend: (text) => {
            if (this.assistantLayer === assistantLayer && !assistantSession.isTurnActive()) {
              this.continueReply(assistantSession, assistantLayer, text);
            } else {
              this.say(text);
            }
          },
        },
      ];
    } else {
      targets = this.buildVoiceSendTargets(this.voiceThread());
      defaultIndex = Math.max(0, targets.findIndex((target) => target.id === "assistant"));
    }
    if (only) {
      targets = [only];
      defaultIndex = 0;
    }
    const layer = new KeyboardInputLayer({
      actions: this.config.actions,
      onClosed: () => {
        if (this.activeKeyboardLayer === layer) {
          this.activeKeyboardLayer = null;
          this.config.onKeyboardInputChanged?.(null);
          // The idle countdown restarts in full once keyboard input ends.
          this.noteUserActivity();
          this.flushPendingAgentSurface();
        }
      },
      dismiss: () => {
        // Wherever it sits: a menu opened over the dialog stays open.
        this.stack.remove(layer);
        // A send or discard from the phone side arrives outside the input
        // path, so nothing else asks for the repaint.
        this.config.requestShellRender();
      },
      setShownOnGlasses: (shown) => {
        if (shown) {
          if (!this.screenOn) this.wake("sidebar");
          this.stack.push(layer);
        } else {
          this.stack.remove(layer);
        }
        this.config.requestShellRender();
      },
      visibility,
      onVisibilityChanged: (value) => setStringSetting(KEYBOARD_INPUT_VISIBILITY_KEY, value),
      history: this.keyboardInputHistory,
      sendTargets: targets,
      defaultTargetIndex: defaultIndex,
    });
    this.activeKeyboardLayer = layer;
    if (layer.shownOnGlasses) this.stack.push(layer);
    this.config.onKeyboardInputChanged?.(layer);
    this.config.requestShellRender();
    return layer;
  }

  /**
   * Open the keyboard dialog with one destination: the notification's reply
   * action. The watch keyboard and the phone type into it as usual. False
   * while another keyboard or voice dialog is up.
   */
  startNotificationReply(request: NotificationReplyRequest): boolean {
    if (this.activeKeyboardLayer) return false;
    return this.startKeyboardInput({
      id: "notification-reply",
      label: request.label,
      onSend: (text) => {
        const sent = replyToNotification(request.notificationKey, request.actionIndex, text);
        this.showAlert(sent ? "Reply sent" : "Reply failed: the notification is gone or its app refused it");
      },
    }) !== null;
  }

  isAssistantAvailable(): boolean {
    const current = this.getAssistantConversations().current();
    return this.resolveAssistantConfiguration(current.model, current.reasoning) !== null;
  }

  /** What to set up when isAssistantAvailable() is false. */
  assistantSetupHint(): string {
    if (assistantBackendSetting.get() === "external") return "Configure the agent bridge host and token in Settings.";
    const model = this.getAssistantConversations().current().model;
    if (model === "hermes") return "Set the Hermes URL in Settings > Assistant.";
    if (model === "openai-compatible") return "Set the compatible API URL and model ID in Settings > Assistant.";
    return global.isIOS ? "Configure an assistant model in Settings." : "Set an API key or download the on-phone model in Settings.";
  }

  /** Observe assistant turns (see AssistantActivityEvent). */
  onAssistantActivity(listener: (event: AssistantActivityEvent) => void): () => void {
    this.assistantActivityListeners.add(listener);
    return () => {
      this.assistantActivityListeners.delete(listener);
    };
  }

  /** Observe showAlert popups (mirrored to the watch). */
  onAlertShown(listener: (text: string) => void): () => void {
    this.alertListeners.add(listener);
    return () => {
      this.alertListeners.delete(listener);
    };
  }

  private emitAssistantActivity(event: AssistantActivityEvent): void {
    for (const listener of Array.from(this.assistantActivityListeners)) {
      try {
        listener(event);
      } catch (error) {
        console.warn("assistant activity listener failed", error);
      }
    }
  }

  /**
   * Dismiss the assistant overlay (cancelling any in-flight turn), as Done
   * would. Returns whether an overlay was actually open to close.
   */
  closeAssistant(): boolean {
    if (this.assistantSession?.isTurnActive()) this.replyThread = null;
    this.assistantSession?.cancel();
    return this.closeAssistantLayer();
  }

  private ensureAssistantSession(): AssistantSession | null {
    return this.getAssistantConversations().ensureSession();
  }

  private resolveAssistantConfiguration(
    model: AssistantModel = this.conversations?.current().model ?? assistantModelSetting.get(),
    reasoning: ReasoningLevel = this.conversations?.current().reasoning ?? "default",
  ): AssistantBackendConfig | null {
    if (assistantBackendSetting.get() === "external") {
      const host = assistantBridgeHostSetting.get().trim();
      const token = assistantBridgeTokenSetting.get();
      if (!host || !token) return null;
      const port = parseInt(assistantBridgePortSetting.get(), 10) || 8790;
      return { kind: "external", bridge: { host, port, token } };
    }
    const llm = resolveAssistantModel(model, {
      anthropic: anthropicApiKeySetting.get(),
      openai: openAiApiKeySetting.get(),
      hermesUrl: assistantHermesUrlSetting.get(),
      hermesKey: assistantHermesKeySetting.get(),
      openAiCompatibleUrl: assistantOpenAiCompatibleUrlSetting.get(),
      openAiCompatibleKey: assistantOpenAiCompatibleKeySetting.get(),
      openAiCompatibleModel: assistantOpenAiCompatibleModelSetting.get(),
      veniceWebSearch: veniceWebSearchSetting.get(),
    });
    if (!llm) return null;
    if (reasoning !== "default" && llm.effort) llm.effort = reasoning;
    const hermesDelegation = resolveHermesDelegation(
      llm,
      assistantHermesDelegationSetting.get(),
      assistantHermesUrlSetting.get(),
      assistantHermesKeySetting.get(),
    );
    const confirmConsequential = assistantConfirmDelegationSetting.get();
    const fastPathEnabled = assistantFastPathSetting.get();
    const fastPath = fastPathEnabled ? { enabled: true, host: this.buildFastPathHost() } : undefined;
    return {
      kind: "direct",
      llm,
      ...(hermesDelegation ? { hermesDelegation: { ...hermesDelegation, confirmConsequential } } : {}),
      ...(fastPath ? { fastPath } : {}),
    };
  }

  private buildFastPathHost(): FastPathHost {
    return {
      getBrightness: () => {
        const raw = brightnessSetting.get();
        if (raw === "auto") return "auto";
        const parsed = Number(raw);
        return Number.isFinite(parsed) ? parsed : "auto";
      },
      setBrightness: (value) => {
        if (value === "auto") {
          brightnessSetting.set("auto");
          return { ok: true, label: "Auto" };
        }
        const snapped = snapBrightnessPercent(value);
        brightnessSetting.set(snapped);
        const applied = Number(snapped);
        const detail = Math.abs(applied - value) >= 2 ? `nearest supported step to ${value}%` : undefined;
        return { ok: true, label: `${applied}%`, ...(detail ? { detail } : {}) };
      },
      previousTrack: this.fastPathHostExtras.previousTrack,
      apps: this.fastPathHostExtras.apps,
      openActivity: () => {
        this.openActivity();
        return { ok: true, content: this.summarizeActivityText() };
      },
      summarizeActivity: () => this.summarizeActivityText(),
      cancelRunningTask: () => {
        const store = this.getBackgroundTasks();
        const active = store.list().filter((task) => task.status === "running" || task.status === "awaiting_confirmation");
        if (active.length === 0) return { ok: true, content: "No background tasks are running." };
        if (active.length === 1) {
          const target = active[0]!;
          this.cancelBackgroundTask(target.id);
          return { ok: true, content: `Cancelled "${target.summary}".` };
        }
        this.openActivity();
        return { ok: true, content: `${active.length} tasks are active. Pick one in Activity to cancel.` };
      },
    };
  }

  private summarizeActivityText(): string {
    const store = this.getBackgroundTasks();
    const pending = store.pendingApprovalCount();
    const running = store.runningCount();
    const unread = store.unreadCount();
    const total = store.list().length;
    if (total === 0) return "No background tasks yet.";
    const parts: string[] = [];
    if (pending > 0) parts.push(`${pending} awaiting approval`);
    if (running > 0) parts.push(`${running} running`);
    if (unread > 0 && pending === 0) parts.push(`${unread} finished unread`);
    if (!parts.length) parts.push(`${total} recent task${total === 1 ? "" : "s"}`);
    return `Activity: ${parts.join(", ")}.`;
  }

  /** Readable top-bar badge shown while Hermes tasks are awaiting approval, running, or unread. */
  private syncActivityTrayIcon(): void {
    const store = this.backgroundTasks;
    if (!store || !store.hasAttention()) {
      this.setTrayIcon(ACTIVITY_TRAY_ID, null);
      return;
    }
    const approvals = store.pendingApprovalCount?.() ?? store.pendingConfirmationCount();
    const running = store.runningCount();
    const unread = store.unreadCount();
    this.setTrayIcon(ACTIVITY_TRAY_ID, renderActivityTrayBadge({ approvals, running, unread }));
  }

  /** Open the glasses Activity overlay to inspect/cancel/retry/resume background tasks. */
  openActivity(focusTaskId?: string): void {
    if (!this.screenOn) this.wake("sidebar");
    const store = this.getBackgroundTasks();
    if (!focusTaskId) {
      const active = store.list().filter((task) => task.status === "running" || needsApproval(task));
      if (active.length === 1) focusTaskId = active[0]!.id;
    }
    if (this.activityLayer) {
      this.activityLayer.focus(focusTaskId);
      this.stack.bringToFront(this.activityLayer);
      this.config.requestShellRender();
      return;
    }
    const layer = new ActivityLayer(this.config.actions, store, {
      onResolveConfirmation: (taskId, decision) => {
        this.resolvePendingDelegation(taskId, decision, true);
      },
      onCancelTask: (taskId) => {
        this.cancelBackgroundTask(taskId);
      },
      onRetryTask: (taskId) => {
        this.retryBackgroundTask(taskId, true);
      },
      onFollowUpTask: (taskId) => {
        this.followUpBackgroundTask(taskId, undefined, true);
      },
      onOpenSurface: (taskId) => {
        this.openBackgroundTaskSurface(taskId);
      },
      onClose: () => {
        this.stack.remove(layer);
        this.noteUserActivity();
        this.config.requestShellRender();
      },
      onRemoved: () => {
        const thread = this.taskThread(layer.openTask()?.id);
        if (thread) this.recentAnswer.left(thread);
        if (this.activityLayer === layer) this.activityLayer = null;
        this.flushHeldNotifications();
      },
    }, focusTaskId);
    this.activityLayer = layer;
    this.stack.push(layer);
    this.config.requestShellRender();
  }

  /** Register a consequential Hermes delegation/tap in the durable task store before dispatch. */
  private registerPendingConfirmation(options: {
    task: string;
    summary?: string;
    preview?: string;
    background: boolean;
    reason: string;
    sessionId: string;
    conversationId: string;
    source: BackgroundTaskSource;
  }): { taskId: string; surface: AgentSurfaceSpec } {
    const store = this.getBackgroundTasks();
    const record = store.createTask({
      task: options.task,
      summary: options.summary,
      preview: options.preview,
      status: "awaiting_confirmation",
      source: options.source,
      conversationId: options.conversationId,
      hermesSessionId: options.sessionId,
      background: options.background,
      confirmationReason: options.reason,
    });
    return { taskId: record.id, surface: this.confirmSurface(record) };
  }

  /** Confirm, background, or cancel an awaiting_confirmation task (from glasses tap or phone UI). */
  resolvePendingDelegation(taskId: string, decision: ConfirmationDecision, showOverlay = true): boolean {
    const store = this.getBackgroundTasks();
    const task = store.get(taskId);
    if (!task || task.status !== "awaiting_confirmation") return false;
    if (decision === "confirm" && !this.freeForAnswer()) {
      store.reportDispatchError(taskId, "The assistant is still working on the previous request");
      return false;
    }
    if (decision === "cancel") return this.cancelBackgroundTask(taskId);
    if (!this.dispatchApprovedHermesTask(taskId, decision === "background", showOverlay)) return false;
    this.dismissAgentSurface(DELEGATION_CONFIRM_SURFACE_PREFIX + taskId);
    const askedFrom = this.confirmedFrom.get(taskId);
    this.confirmedFrom.delete(taskId);
    if (askedFrom) this.dismissAgentSurface(askedFrom);
    return true;
  }

  private dispatchApprovedHermesTask(taskId: string, background: boolean, showOverlay: boolean): boolean {
    const store = this.getBackgroundTasks();
    const task = store.get(taskId);
    if (!task) return false;
    const convs = this.getAssistantConversations();
    const targetRecord = task.conversationId ? convs.findById(task.conversationId) : convs.current();
    const refuse = (message: string) => {
      store.reportDispatchError(taskId, message);
      if (showOverlay) this.showAlert(message);
      return false;
    };
    if (!targetRecord) return refuse("Conversation unavailable.");
    const busy = "The assistant is still working on the previous request";
    if (!background && targetRecord !== convs.current() && !convs.select(targetRecord.id)) return refuse(busy);
    const session = convs.ensureSession(targetRecord);
    if (!session) return refuse(this.assistantSetupHint());
    if (!background && session.isTurnActive()) return refuse(busy);
    const error = session.hermesDispatchError(this.buildAssistantContext(), task.hermesSessionId);
    if (error) return refuse(error);
    const useOverlay = showOverlay && !background && !this.chatVisible();
    let layer: AssistantLayer | null = null;
    if (useOverlay) {
      if (!this.screenOn) this.wake("sidebar");
      layer = this.ensureAssistantLayer();
    }
    const dispatched = this.runHermesTaskTurn(session, layer, {
      task: task.task,
      background,
      sessionId: task.hermesSessionId || undefined,
      taskId: task.id,
      source: task.source,
      requireSession: true,
    });
    this.config.requestShellRender();
    return dispatched;
  }

  /** Cancel a running or awaiting_confirmation background task. */
  cancelBackgroundTask(taskId: string): boolean {
    this.dismissAgentSurface(`${DELEGATION_CONFIRM_SURFACE_PREFIX}${taskId}`);
    const store = this.getBackgroundTasks();
    const task = store.get(taskId);
    const pending = task?.status === "awaiting_confirmation";
    if (!store.cancelTask(taskId)) return false;
    this.confirmedFrom.delete(taskId);
    // What was to follow it goes with it.
    this.waitingFollowUps = this.waitingFollowUps.filter(({ sessionId }) => sessionId !== task?.hermesSessionId);
    if (pending && task.conversationId) {
      this.getAssistantConversations().findById(task.conversationId)?.session?.recordAssistantNote("Cancelled before sending to Hermes.");
    }
    return true;
  }

  /** Retry a failed, interrupted, or cancelled background task on its bound Hermes session. */
  retryBackgroundTask(taskId: string, showOverlay = true): boolean {
    const store = this.getBackgroundTasks();
    const task = store.get(taskId);
    if (!task || !["failed", "interrupted", "cancelled"].includes(task.status)) return false;
    const reason = task.confirmationReason ?? classifyHermesDelegation(task.task).reason;
    if (reason && assistantConfirmDelegationSetting.get()) {
      const warning = "Check whether the original request went through before retrying.";
      if (!store.requestRetryConfirmation(taskId, warning)) return false;
      if (showOverlay) {
        this.showAgentSurface(this.confirmSurface(task), "confirmation");
      }
      return true;
    }
    store.markRead(taskId);
    return this.dispatchApprovedHermesTask(taskId, task.background, showOverlay);
  }

  /** Re-open the AgentSurfaceSpec produced by a completed background task, bound to its Hermes session. */
  openBackgroundTaskSurface(taskId: string, unattended = false): boolean {
    const store = this.getBackgroundTasks();
    const task = store.get(taskId);
    if (!task?.surface) return false;
    if (this.assistantSession?.isTurnActive()) {
      this.showAlert("Finish or background the current reply first.");
      return false;
    }
    if (!this.resumeConversation(task.conversationId)) return false;
    const source: AgentSurfaceSource = task.hermesSessionId
      ? { kind: "hermes", sessionId: task.hermesSessionId }
      : "hermes";
    const shown = this.showAgentSurface(task.surface, source, unattended);
    return shown.ok;
  }

  /**
   * Resume a task's conversation & Hermes session. With `text`, sends immediately
   * (used by phone continue-on-phone UI); without `text`, opens voice follow-up
   * on the glasses bound to that task's Hermes session.
   */
  followUpBackgroundTask(taskId: string, text?: string, showOverlay = true, onFailure?: (message: string) => void): boolean {
    const store = this.getBackgroundTasks();
    const task = store.get(taskId);
    if (!task) return false;
    const convs = this.getAssistantConversations();
    if (task.conversationId && task.conversationId !== convs.current().id && !convs.select(task.conversationId)) return false;
    if (!isApprovalCardSurface(task.surface)) store.markRead(taskId);
    const route: AssistantRoute = task.hermesSessionId
      ? { kind: "hermes", sessionId: task.hermesSessionId }
      : "hermes";
    if (text && text.trim()) {
      return this.sendToAssistant(text.trim(), showOverlay, route, false, onFailure);
    }
    if (!this.screenOn) this.wake("sidebar");
    if (this.activeVoiceLayer || this.activeKeyboardLayer || this.voiceDialogPending || this.config.voiceInputEnabled === false) return false;
    this.openVoiceDialog({
      defaultTarget: "assistant",
      stillValid: () => store.get(taskId) === task && (!task.conversationId || convs.current().id === task.conversationId),
      sendTargets: [
        { id: "assistant", label: "Send to Hermes", onSend: (spoken) => this.sendToAssistant(spoken, true, route) },
      ],
      finishOnClick: true,
    });
    return true;
  }

  private buildAssistantContext(): AssistantContext {
    const foreground = this.getForegroundApp();
    return {
      foregroundApp: foreground?.appId ?? null,
      foregroundTitle: foreground?.title ?? null,
      screenOn: this.screenOn,
      localTime: formatDateTime(new Date(), timeFormatSetting.get() === "12h"),
      headsetBattery: this.battery.headset,
    };
  }

  /** Go back to a conversation; one that is gone leaves the current one. False while the current one is busy. */
  private resumeConversation(id: string): boolean {
    const convs = this.getAssistantConversations();
    return !id || id === convs.current().id || !convs.findById(id) || convs.select(id);
  }

  /** What words spoken now are taken to be about: the answer in view, or else the one that just was. */
  private voiceThread(): AnswerThread | null {
    return this.threadInView() ?? this.recentAnswer.current();
  }

  /** The thread of the answer that is what the wearer sees, if it is one. */
  private threadInView(): AnswerThread | null {
    const inView = (layer: Layer | null | undefined) => !!layer && this.stack.topMatches((top) => top === layer);
    if (inView(this.assistantLayer)) return this.replyThread;
    if (inView(this.agentSurfaceLayer)) return this.surfaceThread(this.agentSurfaceLayer!);
    if (inView(this.resultInView?.modal)) return this.taskThread(this.resultInView!.taskId);
    if (inView(this.activityLayer)) return this.taskThread(this.activityLayer!.openTask()?.id);
    return null;
  }

  private surfaceThread(layer: AgentSurfaceLayer): AnswerThread | null {
    const showing = layer.showing();
    // What Faceclaw itself asks to confirm is no answer.
    if (!showing || showing.source === "confirmation") return null;
    return {
      about: aboutCard(showing.spec.title),
      conversationId: this.surfaceConversations.get(showing.spec) ?? "",
      route: showing.source,
      step: showing.step,
    };
  }

  private taskThread(taskId: string | undefined): AnswerThread | null {
    const task = taskId ? this.getBackgroundTasks().get(taskId) : null;
    if (!task?.hermesSessionId || (task.status !== "completed" && task.status !== "failed")) return null;
    return {
      about: task.surface ? aboutCard(task.surface.title) : aboutRequest(task.task),
      conversationId: task.conversationId,
      route: { kind: "hermes", sessionId: task.hermesSessionId },
    };
  }

  /** The thread a turn's reply belongs to. A conversation held with Hermes itself is one Hermes session. */
  private turnThread(session: AssistantSession, request: string, route: AssistantRoute): AnswerThread {
    const conversation = this.getAssistantConversations().current();
    const sessionId = conversation.model === "hermes" && assistantBackendSetting.get() !== "external" ? session.history?.().hermesSessionId : undefined;
    return {
      about: aboutRequest(request),
      conversationId: conversation.id,
      route: typeof route !== "object" && sessionId ? { kind: "hermes", sessionId } : route,
    };
  }

  /** A request that is no question at all ("open music", a timer) belongs to no thread. */
  private isLocalCommand(text: string): boolean {
    return assistantFastPathSetting.get() && matchLocalFastPath(text) !== null;
  }

  /** Close the notice the wearer spoke over: a card can't open while one is up. */
  private closeResultInView(): void {
    const result = this.resultInView;
    if (!result) return;
    if (result.taskId) this.getBackgroundTasks().markRead(result.taskId);
    // Not through its close(), which could put a screen it woke back to sleep.
    for (const key of this.notificationModals.takeQueued()) this.heldNotifications.add(key);
    this.stack.remove(result.modal);
  }

  /** Send a question that has nothing to do with the last answer: it starts a thread of its own. */
  private ask(text: string): void {
    this.closeResultInView();
    const convs = this.getAssistantConversations();
    if (!convs.current().session?.isTurnActive() && !this.chatVisible() && !this.isLocalCommand(text)) {
      convs.startFresh();
      this.recentAnswer.forget();
    }
    this.say(text);
  }

  /** Send a follow-up to the thread its answer came from, or keep it until that thread is free. */
  private followUp(thread: AnswerThread, text: string): void {
    text = text.trim();
    if (!text) return;
    this.closeResultInView();
    const convs = this.getAssistantConversations();
    if (convs.current().session?.isTurnActive()) {
      this.say(thread.step && !STOP_REQUEST_RE.test(text) ? formatStepQuestion(thread.step, text) : text, thread.route);
      return;
    }
    if (this.isLocalCommand(text)) {
      this.sendToAssistant(text);
      return;
    }
    if (!this.resumeConversation(thread.conversationId)) return;
    if (thread.step) text = formatStepQuestion(thread.step, text);
    const sessionId = typeof thread.route === "object" ? thread.route.sessionId : "";
    if (sessionId && isHermesSessionBusy(sessionId)) {
      this.waitingFollowUps.push({ thread, sessionId, text });
      this.subscribeToWaitingFollowUps();
      this.showAlert(QUEUED_MESSAGE, "Assistant");
      return;
    }
    // Said to Hermes itself, it needs no more confirming than the question did.
    this.sendToAssistant(text, true, thread.route, convs.current().model === "hermes", undefined, true);
  }

  /** Follow-ups run in the background once their thread is free, so that they don't cover the answer it just gave. */
  private subscribeToWaitingFollowUps(): void {
    if (this.waitingFollowUpsSubscribed) return;
    this.waitingFollowUpsSubscribed = true;
    this.getBackgroundTasks().onChanged(() => {
      if (!this.waitingFollowUps.length) return;
      // Let what freed the thread be shown first.
      setTimeout(() => this.sendWaitingFollowUps(), 0);
    });
  }

  private sendWaitingFollowUps(): void {
    const convs = this.getAssistantConversations();
    const free = this.waitingFollowUps.filter(({ sessionId }) => !isHermesSessionBusy(sessionId));
    if (!free.length) return;
    this.waitingFollowUps = this.waitingFollowUps.filter((waiting) => !free.includes(waiting));
    const bySession = new Map<string, { thread: AnswerThread; texts: string[] }>();
    for (const { thread, sessionId, text } of free) {
      const group = bySession.get(sessionId) ?? { thread, texts: [] };
      group.texts.push(text);
      bySession.set(sessionId, group);
    }
    for (const [sessionId, { thread, texts }] of bySession) {
      const session = convs.ensureSession(convs.findById(thread.conversationId) ?? convs.current());
      session?.dispatchHermesTask({ task: texts.join("\n"), background: true, sessionId, source: "hermes-interaction", requireSession: true },
        this.buildAssistantContext(), {
          onTextDelta: () => {},
          onToolActivity: () => {},
          onTurnDone: () => {},
          onError: (message) => this.showAlert(message, "Assistant"),
        });
    }
    this.config.requestShellRender();
  }

  /** Send what continues the reply in the assistant overlay. */
  private continueReply(session: AssistantSession, layer: AssistantLayer, text: string): void {
    const thread = this.replyThread;
    if (thread && thread.route !== "assistant") this.followUp(thread, text);
    else this.runAssistantTurn(session, layer, text);
  }

  /**
   * Send what the wearer said or typed. While the assistant is still working
   * on the last request it waits its turn, and "stop" stops that request.
   */
  private say(text: string, route: AssistantRoute = "assistant"): void {
    text = text.trim();
    if (!text) return;
    const session = this.getAssistantConversations().current().session;
    if (!session?.isTurnActive()) {
      this.sendToAssistant(text);
      return;
    }
    if (STOP_REQUEST_RE.test(text)) {
      this.queuedSpeech = null;
      if (this.assistantLayer) {
        this.assistantLayer.cancelTurn();
      } else {
        session.cancel();
        this.showAlert("Cancelled", "Assistant");
      }
      return;
    }
    // Several said in a row go together, in order.
    const conversationId = this.getAssistantConversations().current().id;
    this.queuedSpeech = { conversationId, text: this.queuedSpeech ? `${this.queuedSpeech.text}\n${text}` : text, route };
    this.subscribeToQueuedSpeech();
    this.showAlert(QUEUED_MESSAGE, "Assistant");
  }

  private subscribeToQueuedSpeech(): void {
    if (this.queuedSpeechSubscribed) return;
    this.queuedSpeechSubscribed = true;
    const conversations = this.getAssistantConversations();
    conversations.onChanged(() => {
      if (this.queuedSpeech && conversations.current().id !== this.queuedSpeech.conversationId) {
        this.queuedSpeech = null;
        this.showAlert("Conversation changed. Queued request not sent.", "Assistant");
        return;
      }
      if (!this.queuedSpeech || this.assistantSession?.isTurnActive()) return;
      // At the least, let the finished turn's own callbacks run first.
      setTimeout(() => {
        const queued = this.queuedSpeech;
        if (!queued || this.assistantSession?.isTurnActive()) return;
        this.queuedSpeech = null;
        if (conversations.current().id === queued.conversationId) this.sendToAssistant(queued.text, true, queued.route, queued.route !== "assistant", undefined, true);
        else this.showAlert("Conversation changed. Queued request not sent.", "Assistant");
      }, this.assistantLayer ? QUEUED_SPEECH_DELAY_MS : 0);
    });
  }

  /** Run a request that needs no model ("open music", a timer) without an assistant set up. False when it isn't one. */
  private runLocalCommand(text: string): boolean {
    const match = assistantFastPathSetting.get() ? matchLocalFastPath(text) : null;
    if (!match) return false;
    void runLocalFastPath(match, toolRegistry, this.buildFastPathHost()).then((outcome) => {
      if (!outcome.handled) {
        this.showAlert(this.assistantSetupHint());
        return;
      }
      const { domain, ok, reply } = outcome.result;
      // What it opened is on screen and speaks for itself.
      if (!ok || (domain !== "app" && domain !== "activity")) this.showAlert(reply, "Assistant");
    });
    return true;
  }

  /**
   * Start (or continue) an assistant conversation from a finalized utterance.
   * Opens the assistant overlay if it isn't already up; a follow-up reuses the
   * existing session and overlay.
   */
  sendToAssistant(
    text: string,
    showOverlay = true,
    route: AssistantRoute = "assistant",
    skipConfirmation = false,
    onFailure?: (message: string) => void,
    allowRetry = !skipConfirmation,
  ): boolean {
    const refuse = (message: string) => {
      if (onFailure) onFailure(message);
      else this.showAlert(message);
      return false;
    };
    text = text.trim();
    if (!text) return false;
    const session = this.ensureAssistantSession();
    if (!session) {
      if (route === "assistant" && this.runLocalCommand(text)) return true;
      return refuse(this.assistantSetupHint());
    }
    if (session.isTurnActive()) {
      return refuse("The assistant is still working on the previous request");
    }
    if (route !== "assistant") {
      const error = session.hermesDispatchError(this.buildAssistantContext(), typeof route === "object" ? route.sessionId : undefined);
      if (error) return refuse(error);
    }
    if (!skipConfirmation && route !== "assistant" && assistantConfirmDelegationSetting.get()) {
      const classification = classifyHermesDelegation(withoutStepContext(text));
      if (classification.consequential) {
        const pending = this.registerPendingConfirmation({
          task: text, background: false, reason: classification.reason ?? "Review request",
          sessionId: typeof route === "object" ? route.sessionId : session.history().hermesSessionId ?? "",
          conversationId: this.getAssistantConversations().current().id,
          source: "hermes-interaction",
        });
        if (showOverlay || this.chatVisible()) {
          this.showAgentSurface(pending.surface, "confirmation");
        }
        return true;
      }
    }
    if (showOverlay && !this.screenOn) this.wake("sidebar");
    if (!showOverlay || this.chatVisible()) {
      this.runAssistantTurn(session, null, text, route);
      return true;
    }
    const layer = this.ensureAssistantLayer();
    this.runAssistantTurn(session, layer, text, route, allowRetry);
    this.config.requestShellRender();
    return true;
  }

  private chatVisible(): boolean {
    return this.screenOn && this.stack.isAtBase() && this.foregroundWindow()?.appId === "ai-chat" &&
      (!stereoInterface() || this.focus === "window");
  }

  private ensureAssistantLayer(): AssistantLayer {
    let layer = this.assistantLayer;
    if (layer && !this.stack.topMatches((top) => top === layer)) {
      // Lift an existing overlay above any surface so Thinking/cancel stays visible.
      this.stack.bringToFront(layer);
    }
    if (!layer) {
      const created = new AssistantLayer(this.config.actions, {
        onFollowUp: () => this.startAssistantFollowUp(),
        onCancel: () => {
          this.replyThread = null;
          this.assistantSession?.cancel();
        },
        // The Hermes run carries on (and reports through Activity + an ambient card),
        // so the overlay has nothing more to show.
        onBackground: () => {
          if (!this.assistantSession?.detachToBackground()) return;
          // Its answer is still to come, and is what the next question may be about.
          this.replyThread = null;
          this.closeAssistantLayer();
          // Back on the glance with nothing to do there: it goes dark as any glance does.
          if (this.onGlance()) this.briefGlance = true;
        },
        onClose: () => this.closeAssistantLayer(),
        onRemoved: () => {
          // Removed by any path (Done, or the screen sleeping mid-conversation):
          // drop the overlay reference; keep shared history. What Hermes was
          // doing goes on in the background, and any other turn stops.
          // Closed mid-turn, what was waiting for that turn goes with it.
          if (this.assistantSession?.isTurnActive()) this.queuedSpeech = null;
          else if (this.replyThread) this.recentAnswer.left(this.replyThread);
          this.replyThread = null;
          if (!this.assistantSession?.detachToBackground?.()) this.assistantSession?.cancel();
          if (this.assistantLayer === created) this.assistantLayer = null;
          this.flushHeldNotifications();
          this.emitAssistantActivity({ phase: "closed", text: "" });
        },
      });
      layer = created;
      this.assistantLayer = created;
      this.stack.push(created);
    }
    return layer;
  }

  private buildQuickActions(meta: AssistantTurnMeta | null, retry?: { text: string; route: AssistantRoute; taskId?: string }): AssistantQuickAction[] {
    const actions: AssistantQuickAction[] = [];
    if (retry) {
      actions.push({
        id: "retry",
        label: "Retry",
        onSelect: () => {
          if (!retry.taskId) {
            this.sendToAssistant(retry.text, true, retry.route);
            return;
          }
          this.closeAssistantLayer();
          this.retryBackgroundTask(retry.taskId, true);
        },
      });
    }
    for (const hint of meta?.quickActions ?? []) {
      if (hint.kind === "open-activity") {
        actions.push({
          id: hint.id,
          label: hint.label,
          onSelect: () => {
            this.closeAssistantLayer();
            this.openActivity();
          },
        });
      } else {
        actions.push({
          id: hint.id,
          label: hint.label,
          onSelect: () => this.sendToAssistant(hint.utterance, true),
        });
      }
    }
    const attention = this.backgroundTasks?.hasAttention() ?? false;
    if ((meta?.backgrounded || attention) && !actions.some((action) => action.id === "open-activity")) {
      const count = this.backgroundTasks?.attentionCount() ?? 0;
      actions.unshift({
        id: "open-activity",
        label: count > 0 ? `Activity (${count})` : "Activity",
        onSelect: () => {
          this.closeAssistantLayer();
          this.openActivity();
        },
      });
    }
    return actions;
  }

  private createTurnCallbacks(
    layer: AssistantLayer | null,
    retryTarget?: { text: string; route: AssistantRoute; taskId?: string },
  ): AssistantTurnCallbacks {
    let replySoFar = "";
    const surfaceSeqBefore = this.surfaceApplySeq;
    let surface: { spec: AgentSurfaceSpec; sessionId?: string } | null = null;
    let lastMeta: AssistantTurnMeta | null = null;
    return {
      onTextDelta: (delta, textSoFar) => {
        replySoFar = textSoFar;
        layer?.onTextDelta(delta, textSoFar);
        this.emitAssistantActivity({ phase: "streaming", text: textSoFar });
      },
      onToolActivity: (label) => layer?.onToolActivity(label),
      onBackgroundAvailable: () => layer?.setCanBackground(true),
      onSurface: (drawn, sessionId) => { surface = { spec: drawn, sessionId }; },
      onTurnMeta: (meta) => {
        lastMeta = { ...lastMeta, ...meta };
        if (meta.hermesSessionId && this.replyThread) this.replyThread.route = { kind: "hermes", sessionId: meta.hermesSessionId };
        layer?.setTurnMeta?.(lastMeta);
      },
      onTurnDone: () => {
        layer?.setQuickActions?.(this.buildQuickActions(lastMeta));
        layer?.onTurnDone();
        this.emitAssistantActivity({ phase: "done", text: replySoFar });
        const toolDrewSurface = this.surfaceApplySeq !== surfaceSeqBefore;
        const openedActivity = lastMeta?.domain === "activity" && !!this.activityLayer;
        // The app is on screen: a reply saying so would only cover it.
        const openedApp = lastMeta?.domain === "app";
        if (!surface && !toolDrewSurface && !openedActivity && !openedApp) return;
        // Always remove the assistant overlay (never popThrough, which would
        // destroy an open AgentSurfaceLayer sitting above it).
        if (layer && layer === this.assistantLayer) this.removeAssistantLayerOnly();
        if (surface) {
          this.keepApproval(surface.spec, replySoFar, surface.sessionId);
          const isLocalConfirm = !!lastMeta?.awaitingConfirmationTaskId &&
            surface.spec.id === DELEGATION_CONFIRM_SURFACE_PREFIX + lastMeta.awaitingConfirmationTaskId;
          const source: AgentSurfaceSource = isLocalConfirm
            ? "confirmation"
            : surface.sessionId
              ? { kind: "hermes", sessionId: surface.sessionId }
              : "hermes";
          this.showAgentSurface(surface.spec, source);
        }
      },
      onError: (message) => {
        layer?.setQuickActions?.(this.buildQuickActions(lastMeta, retryTarget));
        layer?.onError(message);
        this.emitAssistantActivity({ phase: "error", text: message });
      },
    };
  }

  /**
   * An approval card a reply drew is kept with the tasks until it is answered,
   * so that closing it or the lens going dark doesn't lose it.
   */
  private keepApproval(surface: AgentSurfaceSpec, reply: string, sessionId?: string): void {
    const store = this.getBackgroundTasks();
    if (!sessionId || !isApprovalCardSurface(surface) || store.list().some((task) => task.surface === surface)) return;
    const task = store.createTask({
      task: surface.title, status: "running", source: "hermes-interaction", background: false,
      conversationId: this.getAssistantConversations().current().id, hermesSessionId: sessionId,
    });
    store.markCompleted(task.id, reply || surface.title, surface, sessionId);
  }

  /**
   * Run one turn of `session`, streaming into `layer` when the overlay is up.
   * The "hermes" route sends the text straight to Hermes (a tap on a surface
   * Hermes drew). When a turn draws a surface, the assistant overlay removes
   * itself cleanly without disturbing the surface stack.
   */
  private runAssistantTurn(session: AssistantSession, layer: AssistantLayer | null, text: string,
      route: AssistantRoute = "assistant", allowRetry = true): void {
    if (session.isTurnActive()) return;
    if (layer) this.replyThread = this.turnThread(session, text, route);
    layer?.startTurn(requestInWords(text));
    this.emitAssistantActivity({ phase: "thinking", text: "" });
    const callbacks = this.createTurnCallbacks(layer, allowRetry ? { text, route } : undefined);
    if (route === "hermes") {
      session.sendHermesInteraction(text, this.buildAssistantContext(), callbacks);
    } else if (typeof route === "object" && route.kind === "hermes") {
      session.sendHermesInteraction(text, this.buildAssistantContext(), callbacks, route.sessionId);
    } else {
      session.sendUtterance(text, this.buildAssistantContext(), callbacks);
    }
  }

  private runHermesTaskTurn(
    session: AssistantSession,
    layer: AssistantLayer | null,
    options: {
      task: string;
      background: boolean;
      sessionId?: string;
      taskId?: string;
      source?: BackgroundTaskSource;
      requireSession?: boolean;
    },
  ): boolean {
    const route: AssistantRoute = options.sessionId ? { kind: "hermes", sessionId: options.sessionId } : "hermes";
    if (layer) this.replyThread = this.turnThread(session, options.task, route);
    layer?.startTurn(requestInWords(options.task));
    this.emitAssistantActivity({ phase: "thinking", text: "" });
    const callbacks = this.createTurnCallbacks(layer, { text: options.task, route, taskId: options.taskId });
    return session.dispatchHermesTask(options, this.buildAssistantContext(), callbacks);
  }

  /**
   * Show an agent surface (ui.show_surface, or a Hermes reply's block),
   * applying its op to whatever surfaces are open. `source` says who drew
   * it, and so where the user's taps on it go. `unattended`: it comes up by
   * itself, so its task isn't read yet (see leaveUnattended).
   */
  showAgentSurface(
    surface: AgentSurfaceSpec,
    source: AgentSurfaceSource = "assistant",
    unattended = false,
  ): { ok: boolean; error?: string } {
    const deadline = approvalDeadline(surface, Date.now());
    if (deadline !== null && Date.now() >= deadline) return { ok: false, error: "Draft expired." };
    // Validate strict patch before waking or touching the layer stack.
    if (surface.op === "patch" && source === "assistant") {
      const targetId = surface.id ?? DEFAULT_SURFACE_ID;
      if (!this.agentSurfaceLayer?.hasSurface(targetId)) {
        return { ok: false, error: `No open surface with id "${targetId}" to patch.` };
      }
    }
    if (!this.surfaceConversations.has(surface)) this.surfaceConversations.set(surface, this.getAssistantConversations().current().id);
    // A reply must not steal input from a capture dialog or notification.
    if (this.surfaceBlocked()) {
      this.pendingAgentSurfaces.push({ surface, source });
      return { ok: true };
    }
    if (!this.screenOn) this.wake("sidebar");
    // If an assistant overlay is sitting underneath/open when ui.show_surface
    // draws a surface, remove only the overlay once done (or keep surface on top).
    let layer = this.agentSurfaceLayer;
    if (layer && !this.stack.topMatches((top) => top === layer)) {
      // Bring the open surfaces over whatever opened above them, keeping their state.
      this.stack.bringToFront(layer);
    }
    if (!layer) {
      const created = new AgentSurfaceLayer(this.config.actions, {
        onInteract: (event, from) => this.onAgentSurfaceInteraction(event, from),
        onExpired: (meta, from) => this.onAgentSurfaceExpired(meta, from),
        canAnswer: () => this.freeForAnswer(),
        onRetire: (spec) => this.backgroundTasks?.retireApproval(spec),
        onVoiceEdit: this.config.voiceInputEnabled === false ? undefined : (meta, from) => this.onAgentSurfaceVoiceEdit(meta, from),
        onClose: () => {
          this.stack.remove(created);
          this.noteUserActivity();
          this.config.requestShellRender();
        },
        isWorking: (from) => typeof from === "object" && isHermesSessionBusy(from.sessionId),
        onRemoved: () => {
          if (this.agentSurfaceLayer === created) this.agentSurfaceLayer = null;
          this.dropUnattended();
          const thread = this.surfaceThread(created);
          if (thread) this.recentAnswer.left(thread);
          this.flushHeldNotifications();
        },
      });
      layer = created;
      this.agentSurfaceLayer = created;
      this.stack.push(created);
    }
    if (surface.kind === "answer" && !unattended) this.savedInstructions = null;
    layer.apply(surface, source);
    if (!unattended) this.backgroundTasks?.markSurfaceRead(surface);
    ++this.surfaceApplySeq;
    this.config.requestShellRender();
    return { ok: true };
  }

  /** Whether an answer to a card can go out now: a Hermes task still in the foreground makes way for it. */
  private freeForAnswer(): boolean {
    const session = this.assistantSession;
    if (!session?.isTurnActive() || session.detachToBackground()) return true;
    this.showAlert("The assistant is still working on the previous request");
    return false;
  }

  private surfaceBlocked(): boolean {
    return !!(this.activeVoiceLayer || this.activeKeyboardLayer || this.voiceDialogPending || this.notificationModals.isShowing());
  }

  private flushPendingAgentSurface(): void {
    this.flushHeldNotifications();
    if (this.surfaceBlocked()) return;
    for (const { surface, source } of this.pendingAgentSurfaces.splice(0)) this.showAgentSurface(surface, source);
  }

  /** Close the agent surfaces with this id, or all of them. False when none matched. */
  dismissAgentSurface(id?: string): boolean {
    const waiting = this.pendingAgentSurfaces;
    this.pendingAgentSurfaces = id ? waiting.filter(({ surface }) => id !== (surface.id ?? DEFAULT_SURFACE_ID)) : [];
    const deferred = this.pendingAgentSurfaces.length < waiting.length;
    return !!this.agentSurfaceLayer?.dismiss(id) || deferred;
  }

  agentSurfaceState(): AgentSurfaceState {
    return this.agentSurfaceLayer?.state() ?? { count: 0, top: null };
  }

  /** Report a tap on a surface to the agent that drew it: Hermes directly, else the assistant. */
  private onAgentSurfaceInteraction(event: AgentSurfaceInteraction, source: AgentSurfaceSource): boolean | void {
    this.noteUserActivity();
    // Intercept local review/confirm/cancel card taps before any LLM/Hermes dispatch.
    if (source === "confirmation") {
      const parsed = event.kind === "action" && parseDelegationConfirmActionId(event.actionId);
      if (parsed && event.surfaceId === DELEGATION_CONFIRM_SURFACE_PREFIX + parsed.taskId) {
        return this.resolvePendingDelegation(parsed.taskId, parsed.decision, true);
      }
      return;
    }
    const isHermesSource = source === "hermes" || (typeof source === "object" && source.kind === "hermes");
    const alreadyApprovedDraft = event.kind === "action" && event.approvedDraft === true;
    if (isHermesSource && assistantConfirmDelegationSetting.get() && !alreadyApprovedDraft) {
      const classification = classifySurfaceTapInteraction(event);
      if (classification.consequential) {
        const conv = this.getAssistantConversations().current();
        const sessionId = typeof source === "object"
          ? source.sessionId
          : conv.session?.history?.().hermesSessionId ?? conv.history?.hermesSessionId ?? "";
        const spec = this.agentSurfaceLayer?.surface?.(event.surfaceId);
        const summary = event.kind === "checklist" ? event.title : `${event.label}: ${event.title}`;
        const pending = this.registerPendingConfirmation({
          task: formatSurfaceInteraction(event),
          summary,
          preview: [summary, ...(spec?.kind === "card" ? spec.lines : [])].join(" · "),
          background: false,
          reason: classification.reason ?? "Consequential tap action",
          sessionId,
          conversationId: conv.id ?? "",
          source: "hermes-interaction",
        });
        this.confirmedFrom.set(pending.taskId, event.surfaceId);
        this.showAgentSurface(pending.surface, "confirmation");
        return;
      }
    }
    const route: AssistantRoute = typeof source === "object"
      ? source
      : source === "hermes" ? "hermes" : "assistant";
    const drawn = this.agentSurfaceLayer?.surface?.(event.surfaceId);
    this.resumeConversation((drawn && this.surfaceConversations.get(drawn)) ?? "");
    // Already reviewed via classifySurfaceTapInteraction or armed approval card; don't re-gate.
    if (!this.sendToAssistant(formatSurfaceInteraction(event), true, route, true)) return false;
    if (alreadyApprovedDraft || (event.kind === "action" && /^(?:cancel|dismiss)$/i.test(event.label.trim()))) {
      // Single-use approval card was just acted on: dismiss it so the progress overlay or AI Chat is visible.
      this.dismissAgentSurface(event.surfaceId);
    }
  }

  /** Auto-cancel an expired approval card (never auto-sends). */
  private onAgentSurfaceExpired(
    meta: AgentSurfaceDraftMeta,
    source: AgentSurfaceSource,
  ): void {
    if (this.activeVoiceLayer && this.editingDraft?.surfaceId === meta.surfaceId && this.editingDraft.draftId === meta.draftId) {
      this.stack.remove(this.activeVoiceLayer);
    }
    if (source === "confirmation" && meta.surfaceId.startsWith(DELEGATION_CONFIRM_SURFACE_PREFIX)) {
      const taskId = meta.surfaceId.slice(DELEGATION_CONFIRM_SURFACE_PREFIX.length);
      this.cancelBackgroundTask(taskId);
    }
    this.showAlert("Draft expired — cancelled");
  }

  /** Long-press on a voice-editable approval card: capture a spoken revision. */
  private onAgentSurfaceVoiceEdit(
    meta: AgentSurfaceDraftMeta,
    source: AgentSurfaceSource,
  ): void {
    if (this.activeVoiceLayer || this.activeKeyboardLayer) return;
    this.noteUserActivity();
    const isLocalConfirm = source === "confirmation" && meta.surfaceId.startsWith(DELEGATION_CONFIRM_SURFACE_PREFIX);
    const taskId = isLocalConfirm ? meta.surfaceId.slice(DELEGATION_CONFIRM_SURFACE_PREFIX.length) : "";
    const layer = this.agentSurfaceLayer;
    const current = () => layer === this.agentSurfaceLayer && layer?.isCurrentDraft(meta);
    this.openVoiceDialog({
      defaultTarget: "assistant",
      editingDraft: meta,
      // The hold opens the editor. Its release must not cut off the microphone.
      releaseEndsCapture: false,
      stillValid: () => current() && this.stack.topMatches((top) => top === layer),
      sendTargets: [
        {
          id: "edit-draft",
          label: "Apply edit",
          onSend: (spoken) => {
            const edit = spoken.trim();
            if (!edit || !current()) return;
            if (isLocalConfirm) {
              const store = this.getBackgroundTasks();
              const task = store.get(taskId);
              if (!task || task.status !== "awaiting_confirmation") return;
              const revised = `${task.task} (Edit: ${edit})`;
              const preview = task.preview && `${task.preview} (Edit: ${edit})`;
              if (!store.updatePendingTask(taskId, revised, preview)) return;
              this.dismissAgentSurface(meta.surfaceId);
              this.showAgentSurface(this.confirmSurface(task), "confirmation");
              return;
            }
            const route: AssistantRoute = typeof source === "object"
              ? source
              : source === "hermes" ? "hermes" : "assistant";
            this.sendToAssistant(formatSurfaceEdit(meta.title, meta.draftId, edit), true, route, true);
          },
        },
      ],
      finishOnClick: true,
    });
  }

  /**
   * Record another utterance in the current assistant conversation. handsFree
   * (from a wakeword over the overlay) starts the mic immediately; otherwise
   * (the Follow-up menu button) a click ends the utterance.
   */
  private startAssistantFollowUp(handsFree = false): void {
    const layer = this.assistantLayer;
    const session = this.assistantSession;
    if (!layer || !session || this.activeVoiceLayer || this.activeKeyboardLayer) return;
    const voice = new VoiceInputLayer({
      actions: this.config.actions,
      onClosed: () => {
        if (this.activeVoiceLayer === voice) {
          this.activeVoiceLayer = null;
          this.resetHeldVoice();
          voiceActivity.setActive(false);
          this.noteUserActivity();
          this.flushPendingAgentSurface();
        }
      },
      dismiss: () => {
        this.stack.remove(voice);
      },
      sendTargets: [
        {
          id: "assistant",
          label: "Send",
          onSend: (text) => {
            if (session.isTurnActive()) this.say(text);
            else this.continueReply(session, layer, text);
          },
        },
      ],
      finishOnClick: !handsFree,
      handsFree,
      autoSend: assistantSkipConfirmationSetting.get(),
    });
    this.activeVoiceLayer = voice;
    voiceActivity.setActive(true);
    this.stack.push(voice);
    voice.startCapture();
    this.config.requestShellRender();
  }

  /** Remove only the assistant overlay, leaving any AgentSurfaceLayer above it intact. */
  private removeAssistantLayerOnly(): boolean {
    const layer = this.assistantLayer;
    const removed = layer ? this.stack.remove(layer) : false;
    this.noteUserActivity();
    this.config.requestShellRender();
    return removed;
  }

  private closeAssistantLayer(): boolean {
    // Popping fires the layer's onRemoved, which cancels the turn and clears
    // this.assistantLayer. popThrough also closes anything stacked above the
    // overlay (a follow-up voice dialog, an alert), EXCEPT an open
    // agent surface, Activity or notification, which own their own dismissal.
    const layer = this.assistantLayer;
    if (!layer) return false;
    const closed = this.agentSurfaceLayer || this.activityLayer || this.notificationModals.isShowing()
      ? this.stack.remove(layer)
      : this.stack.popThrough(layer);
    this.noteUserActivity();
    this.config.requestShellRender();
    return closed;
  }

  /** Show a brief notice on the lenses; `source` says who it is from. */
  showAlert(text: string, source = "Faceclaw"): void {
    if (!this.screenOn && this.wake("sidebar")) this.sleepWhenIdle = true;
    for (const listener of Array.from(this.alertListeners)) {
      try {
        listener(text);
      } catch (error) {
        console.warn("alert listener failed", error);
      }
    }
    // A newer alert takes the last one's place: stacked, they would hide one
    // another all the same, and each is a surface the glasses have to hold.
    if (this.alertLayer) this.stack.remove(this.alertLayer);
    const layer = this.alertLayer = new ShellAlertLayer(text, source, () => {
      this.stack.remove(layer);
      if (this.alertLayer === layer) this.alertLayer = null;
      this.config.requestShellRender();
      this.sleepIfIdle();
    });
    this.stack.push(layer);
    this.config.requestShellRender();
  }

  private startContextMenuFallback(windowId: string): void {
    this.cancelContextMenuFallback();
    const timer = setTimeout(() => {
      this.contextMenuFallback = null;
      this.openFallbackSystemMenu(windowId);
    }, CONTEXT_MENU_FALLBACK_MS);
    this.contextMenuFallback = { windowId, timer };
  }

  private cancelContextMenuFallback(): void {
    if (!this.contextMenuFallback) return;
    clearTimeout(this.contextMenuFallback.timer);
    this.contextMenuFallback = null;
  }

  /**
   * A window's context menu opened: its answer to the context-menu gesture,
   * so the shell need not step in (see CONTEXT_MENU_FALLBACK_MS).
   */
  noteContextMenuOpened(windowId: string): void {
    if (this.contextMenuFallback?.windowId === windowId) this.cancelContextMenuFallback();
  }

  /**
   * The System column's entries for a window's context menu (see
   * system-menu.ts): what a window on this thread hands its
   * ContextMenuLayer. App workers list their own (WindowMenu).
   */
  systemMenuEntries(windowId: string): SystemMenuEntry[] {
    const window = this.windows.find((w) => w.windowId === windowId);
    return systemMenuEntries({
      closeable: window?.closeable ?? false,
      voiceInput: this.config.voiceInputEnabled !== false,
    });
  }

  /**
   * Perform the System entry picked from a window's context menu, which the
   * window has closed. Ignored unless that window is still the foreground
   * one with nothing of the shell's over it: a worker's pick crosses a
   * thread boundary, and things may have moved on.
   */
  runSystemMenuAction(windowId: string, action: SystemMenuAction): void {
    if (!this.screenOn || this.foregroundWindow()?.windowId !== windowId) return;
    if (this.activeVoiceLayer || !this.stack.isAtBase()) return;
    this.performSystemMenuAction(action);
    this.config.requestShellRender();
  }

  /** What each System entry does, for the foreground window. */
  private performSystemMenuAction(action: SystemMenuAction): void {
    switch (action) {
      case "close-window":
        // Removing the focused window hands focus to the app switcher.
        this.closeForegroundWindow();
        return;
      case "focus-switcher":
        // Defocus the app without closing it: the reliable way out of an app
        // that consumes double-click.
        this.yieldFocusToSidebar();
        return;
      case "voice-input":
        this.startVoiceInput();
        return;
      case "activity":
        this.openActivity();
        return;
      case "brightness":
        this.stack.push(new BrightnessPickerLayer(() => {}));
        return;
      case "debug":
        this.openToolDebugDialog();
        return;
    }
  }

  /**
   * The System entries in a menu of the shell's own, for a window that did
   * not answer the context-menu gesture in time: shell-owned and
   * shell-drawn, so an unresponsive app can always be closed. Skipped if
   * that window is no longer in front, or something else has opened since.
   */
  private openFallbackSystemMenu(windowId: string): void {
    if (!this.screenOn || this.activeVoiceLayer || !this.stack.isAtBase()) return;
    const foreground = this.foregroundWindow();
    if (!foreground || foreground.windowId !== windowId || foreground.contextMenuOpen?.()) return;
    const entries = this.systemMenuEntries(windowId);
    const layer = new ShellOverlayMenuLayer(entries.map((entry) => ({
      label: entry.label,
      onSelect: (ctx) => {
        ctx.stack.pop();
        this.performSystemMenuAction(entry.action);
        this.config.requestShellRender();
      },
    })));
    layer.selectItem(initialSystemMenuIndex(entries));
    this.stack.push(layer);
    // Should the window open its own menu after all, it closes it again on
    // this, so the two never stack.
    void foreground.handleInput(makeInputEvent({ type: "system-menu-opened" }), 0);
    this.config.requestShellRender();
  }

  /**
   * System > Debug: list the assistant tools registered for the foreground
   * window's app (live or gated). System-wide "always" tools are constant
   * and omitted.
   */
  private openToolDebugDialog(): void {
    const foreground = this.foregroundWindow();
    const appId = foreground?.appId ?? null;
    const entries = appId
      ? toolRegistry
          .listToolsForDebug()
          .filter(
            (entry) =>
              entry.spec.name.startsWith(`app.${appId}.`) || entry.windowId === foreground!.windowId,
          )
      : [];
    this.stack.push(new ToolDebugMenuLayer(appId, entries, () => {}));
    this.config.requestShellRender();
  }

  private chromeState(): ShellChromeState {
    return {
      windows: this.switcherWindows().map((window) => this.chromeWindow(window)),
      selectedIndex: this.selectedStatus ? -1 : this.selectedIndex,
      selectedStatusItem: this.selectedStatus?.item ?? null,
      focus: this.focus,
      foregroundHeightMode: this.foregroundWindow()?.heightMode ?? "min",
      foregroundAppId: this.foregroundWindow()?.appId,
      battery: this.battery,
      trayIcons: Array.from(this.trayIcons.keys())
        .sort()
        .map((ownerId) => ({ ownerId, icon: this.trayIcons.get(ownerId)!.icon })),
      home: this.stereoHome(),
    };
  }

  private chromeWindow(window: ShellWindow): ShellChromeWindow {
    return {
      windowId: window.windowId,
      title: window.title,
      attention: Boolean(this.attention.get(window.windowId)),
      drawIcon: window.drawIcon,
    };
  }
}

export const shell = new Shell();

const DEFAULT_BRIGHTNESS_LEVELS: readonly BrightnessSetting[] = ["2", "10", "20", "30", "40", "50", "60", "70", "80", "90", "100"];
const NUMERIC_BRIGHTNESS_LEVELS = (Array.isArray(BRIGHTNESS_VALUES) ? BRIGHTNESS_VALUES : DEFAULT_BRIGHTNESS_LEVELS)
  .filter((v): v is Exclude<BrightnessSetting, "auto"> => v !== "auto")
  .map((v) => ({ setting: v, value: Number(v) }));

function snapBrightnessPercent(target: number): Exclude<BrightnessSetting, "auto"> {
  let best = NUMERIC_BRIGHTNESS_LEVELS[0]!;
  let bestDiff = Math.abs(target - best.value);
  for (let i = 1; i < NUMERIC_BRIGHTNESS_LEVELS.length; i++) {
    const candidate = NUMERIC_BRIGHTNESS_LEVELS[i]!;
    const diff = Math.abs(target - candidate.value);
    if (diff < bestDiff) {
      best = candidate;
      bestDiff = diff;
    }
  }
  return best.setting;
}

export function rawInputEventToInputEvent(event: RawInputEvent): InputEvent {
  return { ...makeInputEvent(rawInputEventToPayload(event)),
    ...(event.ringInput ? { ringInput: { ...event.ringInput } } : {}) };
}

function rawInputEventToPayload(event: RawInputEvent): InputEventPayload {
  if (event.kind === "sys-event") {
    if (event.eventType === OsEventTypeList.RING_PRESS_EVENT &&
        (event.eventSource === EventSourceType.TOUCH_EVENT_FORM_DUMMY_NULL ||
         event.eventSource === EventSourceType.TOUCH_EVENT_FROM_RING)) {
      // The firmware emits this dedicated ID only for full raw source 4.
      // Its stock sender leaves the source unspecified for extension 14.
      return { type: "ring-press", source: "ring" };
    } else if (event.eventType === OsEventTypeList.RING_PRESS_EVENT &&
               event.eventSource === EventSourceType.TOUCH_EVENT_FROM_WATCH) {
      // Synthetic: the watch pad's (or the phone's watch pad's) touch-down.
      return { type: "ring-press", source: "watch" };
    } else if (event.eventType === OsEventTypeList.CLICK_EVENT) {
      return {
        type: "click",
        source: eventSourceToString(event.eventSource),
      };
    } else if (event.eventType === OsEventTypeList.DOUBLE_CLICK_EVENT) {
      return {
        type: "double-click",
        source: eventSourceToString(event.eventSource),
      };
    } else if (event.eventType === OsEventTypeList.SCROLL_BOTTOM_EVENT) {
      return scrollEvent("scroll-down", event.eventSource);
    } else if (event.eventType === OsEventTypeList.SCROLL_TOP_EVENT) {
      return scrollEvent("scroll-up", event.eventSource);
    } else if (event.eventType === OsEventTypeList.RING_LONG_PRESS_EVENT) {
      // CFW-forwarded long-press (replaces the firmware's force-quit dialog).
      // The CFW supplies the physical source for ring and temple presses.
      return { type: "long-press", source: eventSourceToString(event.eventSource) };
    } else if (event.eventType === OsEventTypeList.RING_LONG_PRESS_RELEASE_EVENT) {
      return { type: "long-press-release", source: eventSourceToString(event.eventSource) };
    } else if (event.eventType === OsEventTypeList.SHORT_THEN_LONG_PRESS_EVENT) {
      return { type: "short-then-long-press", source: eventSourceToString(event.eventSource) };
    }
  } else if (event.kind === "watch-gesture") {
    // Synthetic, from the Wear OS remote (app/g2/wear-remote.ts); the glasses
    // firmware never produces these.
    if (event.eventType === WatchGestureType.SWIPE_LEFT) {
      return { type: "swipe-left", source: "watch" };
    } else if (event.eventType === WatchGestureType.SWIPE_RIGHT) {
      return { type: "swipe-right", source: "watch" };
    } else if (event.eventType === WatchGestureType.SWIPE_UP) {
      return { type: "swipe-up", source: "watch" };
    } else if (event.eventType === WatchGestureType.SWIPE_DOWN) {
      return { type: "swipe-down", source: "watch" };
    }
  } else if (event.kind === "even-ai") {
    // sid 0x07 EvenAIDataPackage; eventType carries eEvenAIStatus. Only the
    // wakeword interests us -- ENTER means the user manually opened the stock
    // assistant, and EXIT is it tearing down.
    if (event.eventType === EvenAIStatus.EVEN_AI_WAKE_UP) {
      return { type: "wakeword" };
    }
  } else if (event.kind === "display-wake") {
    // Outside an EvenHub page the firmware consumes the physical double tap
    // itself and reports only that the stock display lifecycle woke.
    return event.eventType === OsEventTypeList.DOUBLE_CLICK_EVENT ? { type: "display-wake", doubleTap: true } : { type: "display-wake" };
  } else if (event.kind === "text-click") {
    if (event.eventType === OsEventTypeList.SCROLL_BOTTOM_EVENT) {
      return scrollEvent("scroll-down", event.eventSource);
    } else if (event.eventType === OsEventTypeList.SCROLL_TOP_EVENT) {
      return scrollEvent("scroll-up", event.eventSource);
    }
  }
  return {
    type: "unknown",
    kind: event.kind,
    eventSource: event.eventSource,
    eventType: event.eventType,
  };
}

/** Preserve explicit sources; stock scroll notifications usually omit them. */
function scrollEvent(type: "scroll-up" | "scroll-down", eventSource: number): InputEventPayload {
  return eventSource === EventSourceType.TOUCH_EVENT_FROM_WATCH ||
    eventSource === EventSourceType.TOUCH_EVENT_FROM_RING ||
    eventSource === EventSourceType.TOUCH_EVENT_FROM_GLASSES_L ||
    eventSource === EventSourceType.TOUCH_EVENT_FROM_GLASSES_R
    ? { type, source: eventSourceToString(eventSource) } : { type };
}

function eventSourceToString(eventSource: number): InputSource {
  if (eventSource === EventSourceType.TOUCH_EVENT_FROM_RING) {
    return "ring";
  } else if (eventSource === EventSourceType.TOUCH_EVENT_FROM_GLASSES_L) {
    return "left-arm";
  } else if (eventSource === EventSourceType.TOUCH_EVENT_FROM_GLASSES_R) {
    return "right-arm";
  } else if (eventSource === EventSourceType.TOUCH_EVENT_FROM_WATCH) {
    return "watch";
  }
  return "ring";
}

export function inputEventToString(event: InputEvent): string {
  switch (event.type) {
    case "ring-press":
      return `Press from ${event.source}`;
    case "click":
      return `Click from ${event.source}`;
    case "double-click":
      return `Double click from ${event.source}`;
    case "scroll-up":
      return `Scroll up`;
    case "scroll-down":
      return `Scroll down`;
    case "long-press":
      return `Long press from ${event.source}`;
    case "long-press-release":
      return `Long press release from ${event.source}`;
    case "short-then-long-press":
      return `Short then long press from ${event.source}`;
    case "swipe-left":
      return `Swipe left from ${event.source}`;
    case "swipe-right":
      return `Swipe right from ${event.source}`;
    case "swipe-up":
      return `Swipe up from ${event.source}`;
    case "swipe-down":
      return `Swipe down from ${event.source}`;
    case "display-wake":
      return `Display wake`;
    case "wakeword":
      return `Wakeword`;
    case "system-menu-opened":
      return `System menu opened`;
    default:
    case "unknown":
      return `Unknown event: ${event.kind} ${event.eventSource} ${event.eventType}`;
  }
}

/** Readable top-bar badge layout for assistant/Hermes background activity. */
const ACTIVITY_BADGE_HEIGHT = 16;
const ACTIVITY_BADGE_PAD_X = 4;
const ACTIVITY_BADGE_DOT_SIZE = 4;
const ACTIVITY_BADGE_DOT_GAP = 4;
const ACTIVITY_BADGE_RADIUS = 3;
const ACTIVITY_BADGE_FALLBACK_SIZE = 11;
const ACTIVITY_BADGE_APPROVE_VALUE = 255;
const ACTIVITY_BADGE_RUNNING_VALUE = 225;
const ACTIVITY_BADGE_READY_VALUE = 190;
const ACTIVITY_BADGE_BORDER_VALUE = 180;

/**
 * Render a compact, readable top-bar badge for Hermes background work:
 * - `! APPROVE` (framed, bright) when a confirmation or approval card waits
 * - dot + `HERMES` when one or more background tasks are actively running
 * - `HERMES READY` when unread completed results wait in Activity
 */
export function renderActivityTrayBadge(counts: {
  approvals: number;
  running: number;
  unread: number;
}): GrayImage {
  const font = typeof getDefaultSmallFont === "function" ? getDefaultSmallFont() : null;
  if (font && typeof font.measureText === "function") {
    let label: string;
    let value: number;
    let showDot = false;
    let framed = false;
    if (counts.approvals > 0) {
      label = counts.approvals > 1 ? `! ${counts.approvals} APPROVE` : "! APPROVE";
      value = ACTIVITY_BADGE_APPROVE_VALUE;
      framed = true;
    } else if (counts.running > 0) {
      label = counts.running > 1 ? `HERMES ${counts.running}` : "HERMES";
      value = ACTIVITY_BADGE_RUNNING_VALUE;
      showDot = true;
    } else {
      label = counts.unread > 1 ? `HERMES (${counts.unread})` : "HERMES READY";
      value = ACTIVITY_BADGE_READY_VALUE;
    }
    const textWidth = Math.ceil(font.measureText(label));
    const dotRoom = showDot ? ACTIVITY_BADGE_DOT_SIZE + ACTIVITY_BADGE_DOT_GAP : 0;
    const width = Math.max(ACTIVITY_BADGE_FALLBACK_SIZE, textWidth + dotRoom + (framed ? ACTIVITY_BADGE_PAD_X * 2 : 2));
    const icon = new GrayImage(width, ACTIVITY_BADGE_HEIGHT, 0);
    if (typeof icon.drawText === "function") {
      if (framed && typeof icon.drawRoundedRect === "function") {
        icon.drawRoundedRect(0, 0, width, ACTIVITY_BADGE_HEIGHT, ACTIVITY_BADGE_BORDER_VALUE, ACTIVITY_BADGE_RADIUS);
      }
      const textX = (framed ? ACTIVITY_BADGE_PAD_X : 1) + dotRoom;
      const textY = Math.max(0, Math.floor((ACTIVITY_BADGE_HEIGHT - font.lineHeight) / 2));
      if (showDot && typeof icon.fillRect === "function") {
        const dotY = Math.floor((ACTIVITY_BADGE_HEIGHT - ACTIVITY_BADGE_DOT_SIZE) / 2);
        icon.fillRect(1, dotY, ACTIVITY_BADGE_DOT_SIZE, ACTIVITY_BADGE_DOT_SIZE, value);
      }
      icon.drawText(font, textX, textY, label, value);
      return icon;
    }
  }
  const icon = new GrayImage(ACTIVITY_BADGE_FALLBACK_SIZE, ACTIVITY_BADGE_FALLBACK_SIZE);
  if (typeof icon.fillRect === "function") {
    const bright = counts.approvals > 0 ? ACTIVITY_BADGE_APPROVE_VALUE : 210;
    const dim = counts.running > 0 ? 150 : 100;
    icon.fillRect(5, 1, 1, 9, dim);
    icon.fillRect(1, 5, 9, 1, dim);
    icon.fillRect(3, 3, 5, 5, bright);
    if (counts.approvals > 0) {
      icon.fillRect(5, 3, 1, 3, 0);
      icon.fillRect(5, 7, 1, 1, 0);
    }
  }
  return icon;
}
