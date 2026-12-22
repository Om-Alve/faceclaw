/**
 * The app drawer in Stereo (dashboard-settings.ts InterfaceStyle): the apps on
 * a wheel, one at a time. The apps likeliest to be wanted now come first, then
 * the folders and the rest by name. A folder opens as a wheel of its own.
 */
import { renderIcon, type IconName } from "../../graphics/icons";
import { GrayImage } from "../../graphics/image";
import { directionalFallback, isDirectionalInput, type InputEvent } from "../../ui/gestures";
import { stereoFrame } from "../../ui/shell/stereo/stereo-frame";
import { StereoWheel, wheelIndex, type WheelItem } from "../../ui/shell/stereo/stereo-wheel";

/** How many of the likeliest apps come before the rest. */
const LIKELY_APPS = 5;
const RUNNING_LABEL = "Running";

export type WheelApp = {
  kind: "app";
  appId: string;
  label: string;
  icon: IconName;
  renderIcon?: (size: number) => GrayImage | null;
};
export type WheelFolder = { kind: "folder"; label: string; name: string };
type WheelEntry = WheelApp | WheelFolder;

export type LauncherWheelHost = {
  /** The apps in no folder and the folders with any apps, by name. */
  entries: () => WheelEntry[];
  /** Every app, in a folder or not. */
  apps: () => WheelApp[];
  folderApps: (name: string) => WheelApp[];
  /** App ids likeliest to be wanted now, likeliest first. */
  likely: (count: number) => string[];
  isRunning: (appId: string) => boolean;
  launch: (appId: string) => Promise<void>;
  leave: () => void;
};

/** What tells an entry apart from the others on its wheel, whatever order they are in. */
function entryKey(entry: WheelEntry): string {
  return entry.kind === "app" ? `app:${entry.appId}` : `folder:${entry.name}`;
}

export class LauncherWheel {
  private readonly wheel = new StereoWheel();
  /** The selected entry, by key so that installing or moving another app doesn't change it; null is the first. */
  private selected: string | null = null;
  /** The folder open, if any. */
  private folder: string | null = null;
  /** The likeliest apps, settled when the drawer is entered so they don't move under the selection. */
  private likely: string[] | null = null;

  constructor(private readonly host: LauncherWheelHost) {}

  /** The drawer came up: it starts from the likeliest app. */
  reset(): void {
    this.selected = null;
    this.folder = null;
    this.likely = null;
  }

  private entries(): WheelEntry[] {
    if (this.folder !== null) {
      const apps = this.host.folderApps(this.folder);
      if (apps.length) return apps;
      // Its last app was moved out or uninstalled.
      this.folder = null;
    }
    this.likely ??= this.host.likely(LIKELY_APPS);
    const byAppId = new Map(this.host.apps().map((app) => [app.appId, app]));
    const first = this.likely.map((appId) => byAppId.get(appId)).filter((app): app is WheelApp => !!app);
    const keys = new Set(first.map(entryKey));
    return [...first, ...this.host.entries().filter((entry) => !keys.has(entryKey(entry)))];
  }

  private index(entries: readonly WheelEntry[]): number {
    return Math.max(0, entries.findIndex((entry) => entryKey(entry) === this.selected));
  }

  /** The app the selection is on, for the context menu. */
  get selectedApp(): WheelApp | null {
    const entries = this.entries();
    const entry = entries[this.index(entries)];
    return entry?.kind === "app" ? entry : null;
  }

  private describe(entry: WheelEntry): WheelItem {
    if (entry.kind === "folder") {
      const count = this.host.folderApps(entry.name).length;
      return { title: entry.label, subtitle: count === 1 ? "1 app" : `${count} apps`, icon: (size) => renderIcon("folder-filled", size) };
    }
    return {
      title: entry.label,
      subtitle: this.host.isRunning(entry.appId) ? RUNNING_LABEL : undefined,
      icon: (size) => entry.renderIcon?.(size) ?? renderIcon(entry.icon, size),
    };
  }

  paint(image: GrayImage): void {
    const entries = this.entries();
    this.wheel.paint(image, stereoFrame(), entries.map((entry) => this.describe(entry)), this.index(entries));
  }

  async handleInput(event: InputEvent): Promise<void> {
    const { type } = isDirectionalInput(event) ? directionalFallback(event) : event;
    switch (type) {
      case "scroll-up":
      case "scroll-down": {
        const steps = type === "scroll-up" ? -1 : 1;
        const entries = this.entries();
        const next = wheelIndex(this.index(entries), steps, entries.length);
        if (next === null) return;
        this.selected = entryKey(entries[next]!);
        this.wheel.turn(steps);
        return;
      }
      case "click": {
        const entries = this.entries();
        const entry = entries[this.index(entries)];
        if (entry) await this.open(entry);
        return;
      }
      case "double-click":
        this.back();
        return;
      default:
        return;
    }
  }

  /** Out of the open folder, onto it among the others; or out of the drawer. */
  private back(): void {
    if (this.folder === null) {
      this.host.leave();
      return;
    }
    this.selected = entryKey({ kind: "folder", label: this.folder, name: this.folder });
    this.folder = null;
    this.wheel.turn(0);
  }

  private async open(entry: WheelEntry): Promise<void> {
    this.wheel.turn(0);
    if (entry.kind === "app") {
      await this.host.launch(entry.appId);
      return;
    }
    this.folder = entry.name;
    this.selected = null;
  }

  /** A touch on the phone's mirror opens what is under it. */
  async hitTest(x: number, y: number): Promise<boolean> {
    const entries = this.entries();
    const at = this.wheel.hitTest(stereoFrame(), x, y, entries.length, this.index(entries));
    const entry = at === null ? undefined : entries[at];
    if (!entry) return false;
    this.selected = entryKey(entry);
    await this.open(entry);
    return true;
  }
}
