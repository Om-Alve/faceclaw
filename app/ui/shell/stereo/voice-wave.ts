/**
 * The wave the assistant shows itself as while it listens and thinks: a row of
 * thin bars, tallest and brightest in the middle, that lies still in silence
 * and ripples and rises with the voice (the Depth design,
 * design/home-ten/sets/claude.js).
 *
 * Each movement is a picture sent from the phone. Don't have the glasses move
 * the wave by themselves (a display list on elapsed time): they redraw such a
 * list as fast as they can for as long as it runs (CFW_ANIMATION_FRAME_MS in
 * g2flash's patches/zlib_glue.c), and one that ran for as long as the view was
 * up stopped the G2's right lens from answering, which froze this view on the
 * glasses until they were reconnected.
 */
import { GrayImage } from "../../../graphics/image";
import type { Plane } from "../../../graphics/plane";
import { menuAnimationDurationMs } from "../../menu-animation-pref";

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

/** A bar's ripple is |sin(a) cos(b)|: how much a and b turn from one bar to the next, in radians, and how many half turns each makes in a round. */
const RIPPLE_SINE = { turnPerBar: 1.7, halfTurns: 3 };
const RIPPLE_COSINE = { turnPerBar: 0.6, halfTurns: -2 };
/** The share of its ripple a bar always keeps. */
const STEADY_SHARE = 0.25;
/** The share of the ripple there is in silence; the loudest voice brings the rest. */
const REST_LOUDNESS = 0.3;

/** The ripple repeats itself after this many pictures. */
const ROUND_FRAMES = 20;
const FRAME_MS = 90;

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

/** Paint the wave at a frame of its round, on black. */
function paintWave(scale: number, frame: number, loudness: number): GrayImage {
  const barWidth = Math.max(1, Math.round(BAR_WIDTH * scale)), radius = barWidth / 2;
  const reach = pictureReach(scale, loudness), first = -BARS_EACH_SIDE;
  const image = new GrayImage(barLeft(scale, BARS_EACH_SIDE) - barLeft(scale, first) + barWidth, 2 * reach, OPAQUE_BLACK);
  // Both make whole half turns in a round, which at most changes their signs: its end meets its start.
  const turned = Math.PI * frame / ROUND_FRAMES;
  for (let bar = first; bar <= BARS_EACH_SIDE; bar++) {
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

/** The wave at rest at one size, painted on first use and kept, so that it is sent once. */
let still: { scale: number; image: GrayImage } | null = null;

export type VoiceWave = {
  /** The wave at rest. */
  resting: Plane;
  /** The wave risen with the voice, to go over `resting`; none in silence. */
  speaking: Plane[];
};

/** The wave centred on (x, y) as the shell's scene takes it. `level` is the voice's, 0 to 1. */
export function voiceWave(x: number, y: number, scale: number, level: number): VoiceWave {
  if (still?.scale !== scale) still = { scale, image: paintWave(scale, 0, REST_LOUDNESS) };
  const centred = (picture: GrayImage): Plane =>
    ({ image: picture, x: Math.round(x - picture.width / 2), y: y - picture.height / 2 });
  // With animations off the wave does not ripple, and only rises and falls.
  const frame = menuAnimationDurationMs(FRAME_MS) > 0 ? Math.floor(Date.now() / FRAME_MS) % ROUND_FRAMES : 0;
  const speaking = level > 0 ? [centred(paintWave(scale, frame, REST_LOUDNESS + (1 - REST_LOUDNESS) * level))] : [];
  return { resting: centred(still!.image), speaking };
}
