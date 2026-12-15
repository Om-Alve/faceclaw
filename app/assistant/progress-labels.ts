/**
 * Friendly display labels for assistant progress and tool activity on the
 * glasses HUD and phone Activity views.
 */

const KNOWN_TOOL_LABELS: Record<string, string> = {
  Hermes: "Asking Hermes...",
  "Drawing UI...": "Drawing UI...",
  "nav.start_navigation": "Starting navigation...",
  "nav.stop_navigation": "Stopping navigation...",
  "nav.route_status": "Checking route...",
  "timer.set": "Setting timer...",
  "timer.list": "Checking timers...",
  "timer.cancel": "Cancelling timer...",
  "timer.pause": "Updating timer...",
  "timer.add_time": "Updating timer...",
  "timer.dismiss": "Dismissing...",
  "stopwatch.control": "Updating stopwatch...",
  "alarm.set": "Setting alarm...",
  "alarm.list": "Checking alarms...",
  "alarm.enable": "Updating alarm...",
  "alarm.delete": "Deleting alarm...",
  "alarm.snooze": "Snoozing alarm...",
  "media.now_playing": "Checking media...",
  "media.play_pause": "Toggling playback...",
  "media.next": "Skipping track...",
  "media.spotify_play": "Playing on Spotify...",
  "calendar.list_events": "Checking calendar...",
  "notifications.list": "Checking notifications...",
  "notifications.dismiss": "Dismissing notification...",
  "glasses.get_state": "Checking glasses...",
  "glasses.show_alert": "Showing alert...",
  "apps.launch": "Opening app...",
  "apps.list_windows": "Checking windows...",
  "apps.focus_window": "Switching window...",
  "apps.close_window": "Closing window...",
  "ui.show_surface": "Drawing UI...",
  "ui.dismiss_surface": "Closing UI...",
  "ui.surface_state": "Checking UI...",
};

/** Turn a raw tool or stage label into concise glasses-friendly progress copy. */
export function formatToolActivityLabel(raw: string): string {
  const trimmed = raw.trim();
  if (!trimmed) return "Working...";
  if (Object.prototype.hasOwnProperty.call(KNOWN_TOOL_LABELS, trimmed)) return KNOWN_TOOL_LABELS[trimmed]!;
  // Fast-path or already-friendly prose labels pass straight through.
  if (trimmed.includes(" ") || trimmed.endsWith("...")) return trimmed;
  // Convert dotted/underscored tool identifiers like "app.weather.forecast" -> "Running forecast..."
  const tail = trimmed.split(".").pop() ?? trimmed;
  const words = tail.replace(/[_-]+/g, " ").trim();
  return words ? `Running ${words}...` : "Working...";
}

/** Format an elapsed duration in milliseconds for the header badge. */
export function formatElapsedBadge(elapsedMs: number, isFastPath = false): string {
  if (isFastPath) {
    return elapsedMs < 1000 ? `Fast · ${Math.max(1, Math.round(elapsedMs))}ms` : `Fast · ${(elapsedMs / 1000).toFixed(1)}s`;
  }
  const secs = Math.floor(elapsedMs / 1000);
  if (secs < 2) return "";
  if (secs < 60) return `${secs}s`;
  const mins = Math.floor(secs / 60);
  const rem = secs % 60;
  return `${mins}m ${rem}s`;
}
