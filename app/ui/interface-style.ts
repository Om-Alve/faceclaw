/**
 * How the shell looks and is moved through (Settings > Customization >
 * Interface).
 *
 * Stereo: nothing is lit but what is being read, so no borders, bars or boxes.
 * Waking shows the time and the weather, and the running apps, the app drawer
 * and the voice view each have the lens to themselves (ui/shell/stereo/).
 * Classic: windows with a status bar and an app switcher beside them.
 *
 * Read straight from the store rather than through the setting object
 * (dashboard-settings.ts interfaceStyleSetting), which needs the menus that
 * themselves need to know.
 */
import { getStringSetting } from "../native/settings-store";

export type InterfaceStyle = "stereo" | "classic";
export const INTERFACE_STYLE_VALUES: readonly InterfaceStyle[] = ["stereo", "classic"];
export const INTERFACE_STYLE_KEY = "display.interface";
export const DEFAULT_INTERFACE_STYLE: InterfaceStyle = "stereo";

export function stereoInterface(): boolean {
  return getStringSetting(INTERFACE_STYLE_KEY, DEFAULT_INTERFACE_STYLE) !== "classic";
}
