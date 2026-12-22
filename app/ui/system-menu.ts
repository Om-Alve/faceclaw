/**
 * The context menu's System column: the entries every window shares. A
 * window draws them beside its own entries (window-menu.ts ContextMenuLayer)
 * and hands the one picked back to the shell, which performs it
 * (shell.ts runSystemMenuAction); the shell also lists them in the menu it
 * draws itself for a window that does not answer the context-menu gesture.
 *
 * A leaf module, imported by app workers: it reads the settings it needs
 * straight from the settings store instead of importing dashboard-settings.ts.
 */
import { getStringSetting } from "../native/settings-store";
import { stereoInterface } from "./interface-style";

/** The System column's title. */
export const SYSTEM_MENU_TITLE = "System";

export type SystemMenuAction = "close-window" | "focus-switcher" | "voice-input" | "activity" | "brightness" | "debug";

export type SystemMenuEntry = { action: SystemMenuAction; label: string };

/**
 * Settings-store key and automatic value of Display > Brightness. Keep in
 * sync with brightnessSetting in dashboard-settings.ts.
 */
const BRIGHTNESS_SETTING_KEY = "display.brightness";
const BRIGHTNESS_AUTO = "auto";

/** Keep in sync with BACKGROUND_TASKS_STORAGE_KEY in assistant/background-tasks.ts. */
const BACKGROUND_TASKS_KEY = "assistant.backgroundTasks";

const LABELS: Record<SystemMenuAction, string> = {
  "close-window": "Close window",
  "focus-switcher": "Focus app switcher",
  "voice-input": "Voice input",
  activity: "Activity",
  brightness: "Brightness",
  debug: "Debug",
};

/** Stereo's glance is what a window leaves for, where Classic has its switcher. */
const STEREO_FOCUS_SWITCHER_LABEL = "Home";

function actionLabel(action: SystemMenuAction): string {
  return action === "focus-switcher" && stereoInterface() ? STEREO_FOCUS_SWITCHER_LABEL : LABELS[action];
}

function activityAttentionCount(): number {
  const raw = getStringSetting(BACKGROUND_TASKS_KEY, "");
  if (!raw) return 0;
  try {
    const parsed = JSON.parse(raw) as { tasks?: Array<{ status?: string; unread?: boolean }> };
    if (!Array.isArray(parsed.tasks)) return 0;
    return parsed.tasks.filter(
      (task) => task.status === "running" || task.status === "awaiting_confirmation" || task.unread === true,
    ).length;
  } catch {
    return 0;
  }
}

/**
 * The entries for a window, in menu order. Close window only for a window
 * that can be closed; Voice input only where the host has a microphone
 * (default: it has); Activity only while background tasks are running,
 * awaiting confirmation, or unread; Brightness only while a fixed level is
 * set, which is what its picker changes.
 */
export function systemMenuEntries(window: { closeable: boolean; voiceInput?: boolean }): SystemMenuEntry[] {
  const actions: SystemMenuAction[] = [];
  if (window.closeable) actions.push("close-window");
  actions.push("focus-switcher");
  if (window.voiceInput !== false) actions.push("voice-input");
  const attention = activityAttentionCount();
  if (attention > 0) actions.unshift("activity");
  if (getStringSetting(BRIGHTNESS_SETTING_KEY, BRIGHTNESS_AUTO) !== BRIGHTNESS_AUTO) actions.push("brightness");
  actions.push("debug");
  return actions.map((action) => ({
    action,
    label: action === "activity" && attention > 0 ? `${actionLabel(action)} (${attention})` : actionLabel(action),
  }));
}

/**
 * The entry the System column opens on: Focus app switcher, so that a
 * reflexive tap never lands on Close window above it.
 */
export function initialSystemMenuIndex(entries: readonly SystemMenuEntry[]): number {
  return Math.max(0, entries.findIndex((entry) => entry.action === "focus-switcher"));
}
