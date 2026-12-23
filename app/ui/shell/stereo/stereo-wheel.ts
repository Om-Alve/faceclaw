/**
 * Stereo's list: a wheel of icons on the left, one of them large, and its name
 * at eye level on the right. The app drawer, a folder in it and the running
 * apps are all this one view.
 */
import { DrawExpression as E, ExprOp } from "../../../graphics/draw-expression";
import { DrawOp, type DisplayList, type ListCall, type ListClip } from "../../../graphics/display-list";
import { encodeReplayDraws } from "../../../graphics/glyph-wire";
import { GrayImage } from "../../../graphics/image";
import { menuAnimationDurationMs, nextAnimationToken } from "../../menu-animation-pref";
import { type ScreenRect } from "../geometry";
import { framePx, frameX, type StereoFrame } from "./stereo-frame";
import { drawLine, STEREO_SECONDARY, STEREO_TEXT } from "./stereo-text";

export type WheelItem = {
  title: string;
  /** A word or two on what the title leaves out; most items have none. */
  subtitle?: string;
  /** The icon at a size, as an image that is never drawn on again. */
  icon: (size: number) => GrayImage | null;
};

/** Items each side of the selected one. */
const REACH = 2;
/** With this many items the wheel goes round, so no gap shows at either end. */
const MIN_CIRCULAR_ITEMS = 2 * REACH + 1;

// Design pixels on the 640x480 lens (see stereo-frame.ts).
const WHEEL_X = 127;
/** How far right each step from the selected item sits: the wheel's curve. */
const WHEEL_BOW = 24;
const SELECTED_ICON = 89;
const OTHER_ICON = 37;
/** From the selected item to its neighbour, and on from there. */
const FIRST_STEP = 101;
const STEP = 64;
const TITLE_X = 441;
const TITLE_BASELINE = 9;
const TITLE_SIZE = 48;
const TITLE_WIDTH = 342;
const SUBTITLE_BASELINE = 59;
const SUBTITLE_SIZE = 24;
/** Rows the title and subtitle take above and below the centre. */
const TEXT_ABOVE = 46;
const TEXT_BELOW = 74;

/** Brightness of the neighbours, first out from the selected item. */
const NEIGHBOUR_BRIGHTNESS = [0.65, 0.49];

/** A step of the wheel, at Normal menu animation speed: three of the glasses' repaints. */
const WHEEL_STEP_MS = 135;

export type WheelRegions = { wheel: ScreenRect; text: ScreenRect };

/** Where the wheel and its text are drawn, for a caller with a surface to give each. */
export function wheelRegions(frame: StereoFrame): WheelRegions {
  const half = Math.ceil(framePx(frame, SELECTED_ICON) / 2);
  const reach = framePx(frame, FIRST_STEP + (REACH - 1) * STEP + OTHER_ICON / 2) + 1;
  const left = frameX(frame, WHEEL_X) - half;
  const right = Math.max(left + 2 * half, frameX(frame, WHEEL_X) + framePx(frame, REACH * WHEEL_BOW + OTHER_ICON / 2)) + 1;
  const top = Math.max(0, frame.centerY - reach), bottom = Math.min(frame.height, frame.centerY + reach);
  const textHalf = Math.min(framePx(frame, TITLE_WIDTH / 2), frame.width - frameX(frame, TITLE_X));
  const textTop = Math.max(0, frame.centerY - framePx(frame, TEXT_ABOVE));
  return {
    wheel: { x: left, y: top, width: right - left, height: bottom - top },
    text: { x: frameX(frame, TITLE_X) - textHalf, y: textTop, width: 2 * textHalf,
      height: Math.min(frame.height, frame.centerY + framePx(frame, TEXT_BELOW)) - textTop },
  };
}

/** The centre of the item `steps` (maybe a fraction) below the selected one. */
function itemCenter(frame: StereoFrame, steps: number): { x: number; y: number } {
  const away = Math.abs(steps);
  const distance = away < 1 ? away * FIRST_STEP : FIRST_STEP + (away - 1) * STEP;
  return {
    x: frameX(frame, WHEEL_X) + Math.round(framePx(frame, WHEEL_BOW) * away),
    y: frame.centerY + Math.sign(steps) * framePx(frame, distance),
  };
}

const dimmedIcons = new WeakMap<GrayImage, Map<number, GrayImage>>();
/** An icon at a brightness, as an image kept as long as the icon is, so the glasses keep it too. */
export function dimmedIcon(icon: GrayImage, brightness: number): GrayImage {
  if (brightness >= 1) return icon;
  let shades = dimmedIcons.get(icon);
  if (!shades) dimmedIcons.set(icon, (shades = new Map()));
  let dimmed = shades.get(brightness);
  if (!dimmed) shades.set(brightness, (dimmed = icon.dimmed(brightness)));
  return dimmed;
}

/** `steps` items on from `index`; null past the end of a list too short to go round. */
export function wheelIndex(index: number, steps: number, count: number): number | null {
  const next = index + steps;
  if (count >= MIN_CIRCULAR_ITEMS) return ((next % count) + count) % count;
  return next >= 0 && next < count ? next : null;
}

type Placed = { icon: GrayImage; steps: number };
type Motion = { from: number; startedAt: number; token: number; durationMs: number };

export class StereoWheel {
  private motion: Motion | null = null;

  /** The selection moved by `steps`: the next paint turns the wheel by as much. */
  turn(steps: number): void {
    const durationMs = menuAnimationDurationMs(WHEEL_STEP_MS);
    if (durationMs <= 0 || Math.abs(steps) !== 1) {
      this.motion = null;
      return;
    }
    // A turn that interrupts another starts from where that one had got to.
    this.motion = { from: steps + this.remaining(), startedAt: Date.now(), token: nextAnimationToken(), durationMs };
  }

  /** Steps the wheel still has to turn. */
  private remaining(): number {
    const motion = this.motion;
    if (!motion) return 0;
    const t = Math.max(0, Math.min(1, (Date.now() - motion.startedAt) / motion.durationMs));
    // As ExprOp.EASE_OUT_CUBIC.
    return motion.from * (1 - t) ** 3;
  }

  paint(image: GrayImage, frame: StereoFrame, items: readonly WheelItem[], index: number): void {
    const selected = items[index];
    if (!selected) return;
    const x = frameX(frame, TITLE_X), width = wheelRegions(frame).text.width;
    drawLine(image, selected.title, x, frame.centerY + framePx(frame, TITLE_BASELINE), framePx(frame, TITLE_SIZE), width, STEREO_TEXT);
    if (selected.subtitle) {
      drawLine(image, selected.subtitle, x, frame.centerY + framePx(frame, SUBTITLE_BASELINE), framePx(frame, SUBTITLE_SIZE), width, STEREO_SECONDARY);
    }
    const placed: Placed[] = [];
    for (let steps = -REACH; steps <= REACH; steps++) {
      const at = wheelIndex(index, steps, items.length);
      if (at === null) continue;
      const icon = items[at]!.icon(framePx(frame, steps ? OTHER_ICON : SELECTED_ICON));
      if (!icon) continue;
      placed.push({ icon: steps ? dimmedIcon(icon, NEIGHBOUR_BRIGHTNESS[Math.abs(steps) - 1]!) : icon, steps });
    }
    for (const { icon, steps } of placed) {
      const center = itemCenter(frame, steps);
      image.drawImage(icon, Math.round(center.x - icon.width / 2), Math.round(center.y - icon.height / 2));
    }
    if (this.motion && Date.now() - this.motion.startedAt < this.motion.durationMs) this.paintTurn(image, frame, placed, this.motion);
    else this.motion = null;
  }

  /** Over the wheel at rest, already painted: its icons sliding there from where the last step left them. */
  private paintTurn(image: GrayImage, frame: StereoFrame, placed: readonly Placed[], motion: Motion): void {
    const region = wheelRegions(frame).wheel;
    const clip: ListClip = { x: 0, y: 0, width: region.width, height: region.height };
    const progress = E.progress(motion.durationMs).ease(ExprOp.EASE_OUT_CUBIC);
    const slide = (from: number, to: number) => from === to ? to : progress.lerp(E.f32(from), E.f32(to)).toInt();
    const calls: ListCall[] = [{ op: DrawOp.CLEAR, color: 0, clip }];
    for (const { icon, steps } of placed) {
      const source = new GrayImage(icon.width, icon.height, 0);
      source.drawImage(icon, 0, 0);
      const draws = encodeReplayDraws(source.draws);
      if (!draws) return;
      const from = itemCenter(frame, steps + motion.from), to = itemCenter(frame, steps);
      const left = Math.round(icon.width / 2) + region.x, top = Math.round(icon.height / 2) + region.y;
      calls.push({ op: DrawOp.DRAWS, x: slide(from.x - left, to.x - left), y: slide(from.y - top, to.y - top),
        records: draws.records, count: draws.count, source, clip });
    }
    const list: DisplayList = { resources: [], calls, timeline: { token: motion.token, startedAt: motion.startedAt } };
    image.drawDisplayList(list, region.x, region.y, region.width, region.height);
  }

  /** The item a touch on the phone's mirror is on: one in the wheel, or the selected one for its name. */
  hitTest(frame: StereoFrame, x: number, y: number, count: number, index: number): number | null {
    const { wheel, text } = wheelRegions(frame);
    if (inside(text, x, y)) return index;
    if (!inside(wheel, x, y)) return null;
    let best: { index: number; distance: number } | null = null;
    for (let steps = -REACH; steps <= REACH; steps++) {
      const at = wheelIndex(index, steps, count);
      if (at === null) continue;
      const distance = Math.abs(itemCenter(frame, steps).y - y) - framePx(frame, steps ? OTHER_ICON : SELECTED_ICON) / 2;
      if (!best || distance < best.distance) best = { index: at, distance };
    }
    return best?.index ?? null;
  }
}

function inside(rect: ScreenRect, x: number, y: number): boolean {
  return x >= rect.x && y >= rect.y && x < rect.x + rect.width && y < rect.y + rect.height;
}
