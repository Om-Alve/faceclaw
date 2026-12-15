import {
  fetchTwilightStatus,
  TWILIGHT_POLL_INTERVAL_MS,
  type TwilightStatusSnapshot,
} from "../../../assistant/twilight-client";
import { type GrayImage } from "../../../graphics/image";
import { truncateText } from "../../../graphics/textwrap";
import { assistantHermesKeySetting, assistantHermesUrlSetting } from "../../../ui/dashboard-settings";
import { lineStep } from "../../../ui/metrics";
import { shell } from "../../../ui/shell/shell";
import { glanceFont } from "../glance-font";
import { type GlanceCard, type GlanceWidget } from "../widget";

/** Margin kept clear above the bottom edge of the card. */
const BOTTOM_MARGIN = 2;
const HEADER_GAP = 10;

/**
 * Twilight / Hermes status & NOW.md Glanceboard widget: shows live Twilight
 * reachability (with a Tailscale VPN hint when unreachable), pending approval
 * or running Hermes task counts, and open loops from `/now` when served.
 */
export class TwilightWidget implements GlanceWidget {
  private snapshot: TwilightStatusSnapshot | null = null;
  private unsubscribeTasks: (() => void) | null = null;
  private pollTimer: ReturnType<typeof setInterval> | null = null;
  private running = false;

  start(requestRender: () => void): void {
    this.stop();
    this.running = true;
    this.unsubscribeTasks = shell.getBackgroundTasks().onChanged(() => requestRender());
    const refresh = () => {
      const baseUrl = assistantHermesUrlSetting.get();
      const apiKey = assistantHermesKeySetting.get();
      void fetchTwilightStatus({ baseUrl, apiKey }).then((next) => {
        if (!this.running) return;
        this.snapshot = next;
        requestRender();
      });
    };
    refresh();
    if (typeof setInterval === "function") {
      this.pollTimer = setInterval(refresh, TWILIGHT_POLL_INTERVAL_MS);
    }
  }

  stop(): void {
    this.running = false;
    this.unsubscribeTasks?.();
    this.unsubscribeTasks = null;
    if (this.pollTimer !== null && typeof clearInterval === "function") {
      clearInterval(this.pollTimer);
    }
    this.pollTimer = null;
  }

  paint(image: GrayImage, card: GlanceCard): void {
    const pad = card.padding;
    const font = glanceFont.small();
    const step = lineStep(font);
    const textWidth = image.width - 2 * pad;
    let y = pad;

    const store = shell.getBackgroundTasks();
    const tasks = store.list();
    const pendingApprovals = tasks.filter((task) => task.status === "awaiting_confirmation").length;
    const activeRuns = tasks.filter((task) => task.status === "running").length;
    const snapshot = this.snapshot;

    const title = "Twilight";
    image.drawText(font, pad, y, title, 150);
    const badge = this.headerBadge(snapshot, pendingApprovals, activeRuns);
    if (badge.text) {
      const text = truncateText(font, badge.text, Math.max(20, textWidth - font.measureText(title) - HEADER_GAP));
      image.drawText(font, image.width - pad - font.measureText(text), y, text, badge.value);
    }
    y += step;

    const configuredUrl = assistantHermesUrlSetting.get().trim();
    if (!configuredUrl) {
      image.drawText(font, pad, y, truncateText(font, "Set Hermes URL in Settings", textWidth), 120);
      return;
    }

    const rows: Array<{ text: string; value: number }> = [];
    if (snapshot && !snapshot.online) {
      rows.push({
        text: snapshot.tailscaleHint ? "Offline — check Tailscale VPN" : `Offline (${snapshot.error ?? "unreachable"})`,
        value: 200,
      });
    }
    for (const task of tasks) {
      if (task.status === "awaiting_confirmation") {
        rows.push({ text: `! Approve: ${task.summary}`, value: 255 });
      } else if (task.status === "running") {
        rows.push({ text: `● ${task.summary}`, value: 220 });
      }
    }
    if (snapshot?.nextEvent) {
      rows.push({ text: snapshot.nextEvent, value: 235 });
    }
    for (const loop of snapshot?.loops ?? []) {
      rows.push({ text: `· ${loop}`, value: 195 });
    }
    if (!rows.length) {
      const idle = !snapshot ? "Checking…" : "Ready — no open loops";
      image.drawText(font, pad, y, truncateText(font, idle, textWidth), 120);
      return;
    }

    const capacity = Math.max(0, Math.floor((image.height - BOTTOM_MARGIN - y - font.lineHeight) / step) + 1);
    const hidden = rows.length - capacity;
    const shown = hidden > 0 ? rows.slice(0, Math.max(0, capacity - 1)) : rows;
    for (const row of shown) {
      image.drawText(font, pad, y, truncateText(font, row.text, textWidth), row.value);
      y += step;
    }
    if (hidden > 0) {
      image.drawText(font, pad, y, `+${rows.length - shown.length} more`, 110);
    }
  }

  private headerBadge(
    snapshot: TwilightStatusSnapshot | null,
    pendingApprovals: number,
    activeRuns: number,
  ): { text: string; value: number } {
    if (pendingApprovals > 0) return { text: `${pendingApprovals} APPROVAL`, value: 255 };
    if (activeRuns > 0) return { text: `${activeRuns} RUNNING`, value: 220 };
    if (!snapshot || !snapshot.configured) return { text: "", value: 140 };
    return snapshot.online ? { text: "ONLINE", value: 185 } : { text: "OFFLINE", value: 150 };
  }
}
