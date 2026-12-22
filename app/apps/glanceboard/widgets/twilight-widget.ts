import { approvalTitle, needsApproval } from "../../../assistant/background-tasks";
import { stripHudMarkdown } from "../../../assistant/hud-text";
import {
  fetchTwilightStatus,
  TWILIGHT_POLL_INTERVAL_MS,
  type TwilightStatusSnapshot,
} from "../../../assistant/twilight-client";
import { type GrayImage } from "../../../graphics/image";
import { truncateText } from "../../../graphics/textwrap";
import { assistantHermesKeySetting, assistantHermesUrlSetting, onAnySettingChanged } from "../../../ui/dashboard-settings";
import { lineStep } from "../../../ui/metrics";
import { shell } from "../../../ui/shell/shell";
import { glanceFont } from "../glance-font";
import { type GlanceCard, type GlanceWidget } from "../widget";

/** Margin kept clear above the bottom edge of the card. */
const BOTTOM_MARGIN = 2;
const HEADER_GAP = 10;
const APPROVAL_VALUE = 255;
const RUNNING_VALUE = 220;
const FINISHED_VALUE = 190;
const MUTED_VALUE = 120;

/**
 * Twilight / Hermes status & NOW.md Glanceboard widget: shows live Twilight
 * reachability (with a Tailscale VPN hint when unreachable), pending approval
 * or running Hermes task counts, and open loops from `/now` when served.
 */
export class TwilightWidget implements GlanceWidget {
  private snapshot: TwilightStatusSnapshot | null = null;
  private unsubscribeTasks: (() => void) | null = null;
  private pollTimer: ReturnType<typeof setInterval> | null = null;
  private generation = 0;
  private unsubscribeSettings: (() => void) | null = null;

  start(requestRender: () => void): void {
    this.stop();
    this.snapshot = null;
    this.unsubscribeTasks = shell.getBackgroundTasks().onChanged(() => requestRender());
    let baseUrl = assistantHermesUrlSetting.get();
    let apiKey = assistantHermesKeySetting.get();
    const refresh = () => {
      const generation = ++this.generation;
      void fetchTwilightStatus({ baseUrl, apiKey }).then((next) => {
        if (generation !== this.generation) return;
        this.snapshot = next;
        requestRender();
      });
    };
    this.unsubscribeSettings = onAnySettingChanged(() => {
      const url = assistantHermesUrlSetting.get();
      const key = assistantHermesKeySetting.get();
      if (url === baseUrl && key === apiKey) return;
      baseUrl = url;
      apiKey = key;
      this.snapshot = null;
      refresh();
      requestRender();
    });
    refresh();
    if (typeof setInterval === "function") {
      this.pollTimer = setInterval(refresh, TWILIGHT_POLL_INTERVAL_MS);
    }
  }

  stop(): void {
    ++this.generation;
    this.unsubscribeSettings?.();
    this.unsubscribeSettings = null;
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
    const pendingApprovals = store.pendingApprovalCount();
    const activeRuns = store.runningCount();
    const snapshot = this.snapshot;

    const title = "Twilight";
    image.drawText(font, pad, y, title, 150);
    const badge = this.headerBadge(snapshot, pendingApprovals, activeRuns);
    if (badge.text) {
      const room = textWidth - font.measureText(title) - HEADER_GAP;
      if (room >= font.measureText("! ...")) {
        const text = truncateText(font, badge.text, room);
        image.drawText(font, image.width - pad - font.measureText(text), y, text, badge.value);
      }
    }
    y += step;

    const capacity = Math.max(0, Math.floor((image.height - BOTTOM_MARGIN - y - font.lineHeight) / step) + 1);
    if (!capacity) return;
    const rows: Array<{ text: string; value: number }> = [];
    for (const task of tasks.filter(needsApproval)) {
      rows.push({ text: `! Approve: ${approvalTitle(task)}`, value: APPROVAL_VALUE });
    }
    if (snapshot?.configured && !snapshot.online) {
      rows.push({
        text: snapshot.tailscaleHint ? "Offline — check Tailscale VPN" : `Offline (${snapshot.error ?? "unreachable"})`,
        value: 200,
      });
    }
    for (const task of tasks) {
      if (task.status === "running") {
        rows.push({ text: `● ${task.summary}`, value: RUNNING_VALUE });
      }
    }
    if (!activeRuns && !snapshot?.loops.length) {
      for (const task of tasks) {
        if (task.status === "completed" && task.unread && !needsApproval(task)) {
          rows.push({ text: `✓ ${task.summary}`, value: FINISHED_VALUE });
        }
      }
    }
    if (snapshot?.nextEvent) {
      rows.push({ text: snapshot.nextEvent, value: 235 });
    }
    for (const loop of snapshot?.loops ?? []) {
      rows.push({ text: `· ${loop}`, value: 195 });
    }
    if (!rows.length) {
      const idle = !assistantHermesUrlSetting.get().trim() || snapshot?.configured === false
        ? "Set Hermes URL in Settings" : !snapshot ? "Checking…" : "Ready — no open loops";
      image.drawText(font, pad, y, truncateText(font, idle, textWidth), MUTED_VALUE);
      return;
    }

    const showMore = capacity > 1 && rows.length > capacity;
    const shown = rows.slice(0, showMore ? capacity - 1 : capacity);
    for (const row of shown) {
      image.drawText(font, pad, y, truncateText(font, stripHudMarkdown(row.text), textWidth), row.value);
      y += step;
    }
    if (showMore) {
      image.drawText(font, pad, y, `+${rows.length - shown.length} more`, 110);
    }
  }

  private headerBadge(
    snapshot: TwilightStatusSnapshot | null,
    pendingApprovals: number,
    activeRuns: number,
  ): { text: string; value: number } {
    if (pendingApprovals > 0) return { text: `${pendingApprovals} APPROVAL`, value: APPROVAL_VALUE };
    if (activeRuns > 0) return { text: `${activeRuns} RUNNING`, value: RUNNING_VALUE };
    if (!snapshot || !snapshot.configured) return { text: "", value: 140 };
    return snapshot.online ? { text: "ONLINE", value: 185 } : { text: "OFFLINE", value: 150 };
  }
}
