/**
 * The wave the assistant shows itself as while it listens and thinks: a row of
 * thin bars, tallest and brightest in the middle, that ripples quietly by
 * itself and rises with the voice (the Depth design,
 * design/home-ten/sets/claude.js).
 *
 * The wave at rest is a loop of pictures the glasses hold and step through by
 * themselves (a display list), so it ripples without anything being sent.
 * While there is a voice, one picture risen to its level covers the loop.
 *
 * Don't move the bars with an expression each: a list of that many, sent again
 * for every level, stopped the G2 from answering until it was reconnected.
 */
import { DrawExpression as E } from "../../../graphics/draw-expression";
import { DrawOp, type DisplayList } from "../../../graphics/display-list";
import { GrayImage } from "../../../graphics/image";
import type { Plane } from "../../../graphics/plane";
import { menuAnimationDurationMs, nextAnimationToken } from "../../menu-animation-pref";

// Design pixels (stereo-frame.ts).
const BARS_EACH_SIDE = 14;
const BAR_SPACING = 11;
const BAR_WIDTH = 3;
/** How far a bar reaches from the wave's axis at the least, its round end included. */
const LEAST_REACH = 4.5;
/** How much further the middle bar reaches at its highest. */
const RIPPLE_REACH = 22;
/** The bars this far from the middle have 1/e of its ripple. */
const RIPPLE_SPREAD = 7;
/** Half the wave's height at its loudest. */
export const VOICE_WAVE_REACH = LEAST_REACH + RIPPLE_REACH;

/** How much of its brightness the wave loses with each bar from the middle. */
const FADE_PER_BAR = 1 / 20;

/** A bar's ripple is |sin(a) cos(b)|: how much a and b turn from one bar to the next, in radians, and how many half turns each makes in a loop. */
const RIPPLE_SINE = { turnPerBar: 1.7, halfTurns: 3 };
const RIPPLE_COSINE = { turnPerBar: 0.6, halfTurns: -2 };
/** The share of its ripple a bar always keeps. */
const STEADY_SHARE = 0.25;
/** The share of the ripple there is in silence; the loudest voice brings the rest. */
const REST_LOUDNESS = 0.3;

/** The bars this near the middle are in the loop's pictures; at rest those further out move by less than a pixel. */
const LOOP_BARS_EACH_SIDE = 11;
/** As many as fit one image the glasses can hold. */
const LOOP_FRAMES = 20;
/** Two of the glasses' repaints. */
const FRAME_MS = 90;
/** The glasses keep stepping the loop for this long after each update, by when any view with a wave has closed. */
const LOOP_LIMIT_MS = 10 * 60 * 1000;

const WHITE = 255;
/** Opaque black on the shell's surface (geometry.ts SHELL_OPAQUE_BLACK). */
const OPAQUE_BLACK = 1;

/** How much of a pixel `distance` inside an edge is covered, 0 to 1. */
function coverage(distance: number): number {
  return Math.min(1, Math.max(0, distance + 0.5));
}

/** The left edge of a bar, `bar` from the middle one, against the wave's own middle. */
function barLeft(scale: number, bar: number): number {
  return Math.round(bar * BAR_SPACING * scale);
}

/** Half the height of a picture of the wave that has room for a loudness. */
function pictureReach(scale: number, loudness: number): number {
  return Math.ceil((LEAST_REACH + RIPPLE_REACH * loudness) * scale);
}

/** Paint the wave at a frame of the loop, on black: the bars up to `barsEachSide` from the middle. */
function paintWave(scale: number, frame: number, loudness: number, barsEachSide = BARS_EACH_SIDE): GrayImage {
  const barWidth = Math.max(1, Math.round(BAR_WIDTH * scale)), radius = barWidth / 2;
  const reach = pictureReach(scale, loudness), first = -barsEachSide;
  const image = new GrayImage(barLeft(scale, barsEachSide) - barLeft(scale, first) + barWidth, 2 * reach, OPAQUE_BLACK);
  // Both make whole half turns in a loop, which at most changes their signs: the loop's end meets its start.
  const turned = Math.PI * frame / LOOP_FRAMES;
  for (let bar = first; bar <= barsEachSide; bar++) {
    const ripple = Math.abs(Math.sin(RIPPLE_SINE.turnPerBar * bar + RIPPLE_SINE.halfTurns * turned) *
      Math.cos(RIPPLE_COSINE.turnPerBar * bar + RIPPLE_COSINE.halfTurns * turned));
    const share = Math.exp(-((bar / RIPPLE_SPREAD) ** 2)) * (STEADY_SHARE + (1 - STEADY_SHARE) * ripple);
    const barReach = (LEAST_REACH + RIPPLE_REACH * loudness * share) * scale;
    const brightness = WHITE * (1 - Math.abs(bar) * FADE_PER_BAR);
    const left = barLeft(scale, bar) - barLeft(scale, first), top = Math.max(0, Math.floor(reach - barReach) - 1);
    for (let y = top; y < 2 * reach - top; y++) for (let x = 0; x < barWidth; x++) {
      const pastStraight = Math.max(0, Math.abs(y + 0.5 - reach) - (barReach - radius));
      const light = coverage(radius - Math.hypot(x + 0.5 - radius, pastStraight));
      image.pixels[y * image.width + left + x] = Math.max(OPAQUE_BLACK, Math.round(light * brightness));
    }
  }
  return image;
}

/** The loop at rest: its pictures one under the other in an image, and the glasses copying one after another from it. */
function loopList(scale: number): DisplayList {
  const first = paintWave(scale, 0, REST_LOUDNESS, LOOP_BARS_EACH_SIDE);
  const { width, height } = first;
  const sheet = new GrayImage(width, height * LOOP_FRAMES, 0);
  for (let frame = 0; frame < LOOP_FRAMES; frame++) {
    sheet.pixels.set(frame ? paintWave(scale, frame, REST_LOUDNESS, LOOP_BARS_EACH_SIDE).pixels : first.pixels, frame * width * height);
  }
  const i32 = (value: number) => E.i32(value);
  const frame = E.elapsed().add(i32(LOOP_LIMIT_MS).time()).div(i32(FRAME_MS)).mod(i32(LOOP_FRAMES));
  const left = barLeft(scale, -LOOP_BARS_EACH_SIDE) - barLeft(scale, -BARS_EACH_SIDE);
  return { resources: [sheet], timeline: { token: nextAnimationToken(), startedAt: Date.now() },
    calls: [{ op: DrawOp.RECT_COPY, resource: 0, x: 0, y: frame.mul(i32(height)), width, height, dx: left, dy: 0 }] };
}

/** The wave at one size; built on first use and kept, so the glasses are only ever sent its loop once. */
let loop: { scale: number; still: GrayImage; list: DisplayList | null } | null = null;

export type VoiceWave = {
  /** The wave at rest. */
  resting: Plane;
  /** The wave risen with the voice, to go over `resting`; none in silence. */
  speaking: Plane[];
};

/** The wave centred on (x, y) as the shell's scene takes it. `level` is the voice's, 0 to 1. */
export function voiceWave(x: number, y: number, scale: number, level: number): VoiceWave {
  if (loop?.scale !== scale) loop = { scale, still: paintWave(scale, 0, REST_LOUDNESS), list: null };
  const { still } = loop!;
  // With animations off the wave does not ripple, and only the voice moves it.
  const moves = menuAnimationDurationMs(FRAME_MS) > 0;
  const list = moves ? loop!.list ??= loopList(scale) : null;
  const image = new GrayImage(still.width, still.height, 0);
  image.drawImage(still, 0, 0);
  // Under the voice's picture nobody would see it ripple, so the glasses needn't.
  if (list && !(level > 0)) image.drawDisplayList(list, 0, 0, still.width, still.height);
  const centred = (picture: GrayImage): Plane =>
    ({ image: picture, x: Math.round(x - picture.width / 2), y: y - picture.height / 2 });
  // The frame the loop is at, so that it carries on from the voice's last picture.
  const frame = list ? Math.floor(Math.max(0, Date.now() - list.timeline!.startedAt) / FRAME_MS) % LOOP_FRAMES : 0;
  const speaking = level > 0 ? [centred(paintWave(scale, frame, REST_LOUDNESS + (1 - REST_LOUDNESS) * level))] : [];
  return { resting: centred(image), speaking };
}
