import { getStringSetting, setStringSetting } from "../../native/settings-store";
import { addLaunch, LAUNCH_HISTORY_STORAGE_KEY, likelyApps, parseLaunchHistory } from "./launch-history";

/** Note that the wearer opened an app: by the grid, by voice or from the watch, not by a restore. */
export function recordAppLaunch(appId: string): void {
  const history = parseLaunchHistory(getStringSetting(LAUNCH_HISTORY_STORAGE_KEY, ""));
  setStringSetting(LAUNCH_HISTORY_STORAGE_KEY, JSON.stringify(addLaunch(history, appId, Date.now())));
}

export function currentLikelyApps(available: readonly string[], count: number): string[] {
  return likelyApps(parseLaunchHistory(getStringSetting(LAUNCH_HISTORY_STORAGE_KEY, "")), available, count, Date.now());
}
