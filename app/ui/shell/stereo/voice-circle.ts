/**
 * The circle the assistant shows itself as while it listens and thinks: an
 * eclipse, a dark disc in front of a corona that ripples slowly by itself and
 * swells with the voice (the Lunar design, design/home-ten/sets/inspired.js).
 *
 * The corona at rest is a loop of pictures the glasses hold and step through
 * by themselves (a display list), so it ripples without anything being sent.
 * While there is a voice, one picture swollen to its level covers the loop.
 */
import { DrawExpression as E, type DrawValue } from "../../../graphics/draw-expression";
import { DrawOp, type DisplayList, type ListCall } from "../../../graphics/display-list";
import { GrayImage } from "../../../graphics/image";
import type { Plane } from "../../../graphics/plane";
import { menuAnimationDurationMs, nextAnimationToken } from "../../menu-animation-pref";

// Design pixels (stereo-frame.ts).
/** The dark disc. */
const DISC_RADIUS = 47;
/** What the corona's layers reach out from. */
const CORONA_RADIUS = 50;
/** The corona's layers: how far each can reach past CORONA_RADIUS, and how bright it is. */
const CORONA_LAYERS = [
  { reach: 41, brightness: 0.2 },
  { reach: 26, brightness: 0.4 },
  { reach: 11, brightness: 1 },
] as const;
const FULL_REACH = Math.max(...CORONA_LAYERS.map((layer) => layer.reach));
/** The circle's outer edge, at the top of the loudest voice's highest ripple. */
export const VOICE_CIRCLE_RADIUS = CORONA_RADIUS + FULL_REACH;

/** The share of its reach a layer keeps everywhere, whatever the ripple. */
const STEADY_SHARE = 0.3;
/** The share of the ripple there is with no swell at all; a full swell brings the rest. */
const RIPPLE_AT_REST = 0.4;
/** The ripple is two waves round the disc, this many crests each, going opposite ways. */
const RIPPLE_CRESTS = [3, 2] as const;
/** Sets the second wave off against the first, in radians. */
const RIPPLE_OFFSET = 1;

/** The swell (0 to 1) with no voice: it breathes by this much either side, once a loop. */
const REST_SWELL = 0.2;
const REST_BREATH = 0.15;

const LOOP_FRAMES = 12;
const FRAMES_PER_SHEET = 4;
const SHEETS = LOOP_FRAMES / FRAMES_PER_SHEET;
const FRAME_MS = 240;
/** The glasses keep stepping the loop for this long after each update, by when any view with a circle has closed. */
const LOOP_LIMIT_MS = 10 * 60 * 1000;

const WHITE = 255;
/** Opaque black on the shell's surface (geometry.ts SHELL_OPAQUE_BLACK). */
const OPAQUE_BLACK = 1;
const FULL_TURN = 2 * Math.PI;

/** How far a layer reaches, as a share of its full reach, where the ripple is `ripple` (0..1). */
function reachShare(ripple: number, swell: number): number {
  return STEADY_SHARE + (1 - STEADY_SHARE) * ripple * (RIPPLE_AT_REST + (1 - RIPPLE_AT_REST) * swell);
}

/** Half the side of the loop's pictures: the resting corona at its highest. */
const LOOP_HALF = CORONA_RADIUS + FULL_REACH * reachShare(1, REST_SWELL + REST_BREATH);

function restSwell(frame: number): number {
  return REST_SWELL + REST_BREATH * Math.sin(FULL_TURN * frame / LOOP_FRAMES);
}

/** How much of a pixel `distance` inside an edge is covered, 0 to 1. */
function coverage(distance: number): number {
  return Math.min(1, Math.max(0, distance + 0.5));
}

/** Paint the eclipse at a frame of the loop, centred in a square of side 2 * `half` that is black around it. */
function paintEclipse(half: number, scale: number, frame: number, swell: number): GrayImage {
  const size = 2 * half;
  const image = new GrayImage(size, size, OPAQUE_BLACK);
  // Half a turn flips both waves, which leaves their product as it was: the loop's end meets its start.
  const turned = FULL_TURN / 2 * frame / LOOP_FRAMES;
  const [crests, counterCrests] = RIPPLE_CRESTS;
  for (let y = 0; y < size; y++) for (let x = 0; x < size; x++) {
    const dx = x + 0.5 - half, dy = y + 0.5 - half;
    const radius = Math.hypot(dx, dy);
    const outsideDisc = coverage(radius - DISC_RADIUS * scale);
    if (outsideDisc <= 0 || radius > (VOICE_CIRCLE_RADIUS + 1) * scale) continue;
    const angle = Math.atan2(dy, dx);
    const ripple = 0.5 + 0.5 * Math.sin(angle * crests + turned) * Math.sin(angle * counterCrests - turned + RIPPLE_OFFSET);
    const share = reachShare(ripple, swell);
    let light = 0;
    for (const { reach, brightness } of CORONA_LAYERS) {
      light = Math.max(light, brightness * coverage((CORONA_RADIUS + reach * share) * scale - radius));
    }
    image.pixels[y * size + x] = Math.max(OPAQUE_BLACK, Math.round(light * outsideDisc * WHITE));
  }
  return image;
}

/** The loop's pictures, FRAMES_PER_SHEET side by side to an image, as a surface the glasses can hold. */
function loopSheets(half: number, scale: number): GrayImage[] {
  const size = 2 * half;
  return Array.from({ length: SHEETS }, (_, sheet) => {
    const image = new GrayImage(size * FRAMES_PER_SHEET, size, 0);
    for (let column = 0; column < FRAMES_PER_SHEET; column++) {
      const frame = sheet * FRAMES_PER_SHEET + column;
      image.bitBlt(paintEclipse(half, scale, frame, restSwell(frame)), column * size, 0);
    }
    return image;
  });
}

function loopList(half: number, scale: number): DisplayList {
  const size = 2 * half;
  const i32 = (value: number) => E.i32(value);
  const frame = E.elapsed().add(i32(LOOP_LIMIT_MS).time()).div(i32(FRAME_MS)).mod(i32(LOOP_FRAMES));
  const column = frame.mod(i32(FRAMES_PER_SHEET)).mul(i32(size));
  const calls: ListCall[] = Array.from({ length: SHEETS }, (_, sheet) => {
    // The clip is the whole picture on this sheet's turn, and less than nothing otherwise.
    const away = frame.div(i32(FRAMES_PER_SHEET)).sub(i32(sheet));
    const width: DrawValue = i32(size).sub(away.mul(away).mul(i32(size + 1)));
    return { op: DrawOp.RECT_COPY, resource: sheet, x: column, y: 0, width: size, height: size, dx: 0, dy: 0,
      clip: { animated: true, x: 0, y: 0, width, height: size } };
  });
  return { resources: loopSheets(half, scale), calls, timeline: { token: nextAnimationToken(), startedAt: Date.now() } };
}

type Eclipse = {
  scale: number;
  still: GrayImage;
  list: DisplayList;
  startedAt: number;
  /** The pictures swollen by a voice, by frame and level. */
  swollen: Map<string, GrayImage>;
};
/** The circle at one size; built on first use and kept, so the glasses are only ever sent its loop once. */
let eclipse: Eclipse | null = null;
function eclipseAt(scale: number): Eclipse {
  if (eclipse?.scale !== scale) {
    const half = Math.ceil(LOOP_HALF * scale), list = loopList(half, scale);
    eclipse = { scale, still: paintEclipse(half, scale, 0, restSwell(0)), list, startedAt: list.timeline!.startedAt, swollen: new Map() };
  }
  return eclipse;
}

function swollenAt({ scale, swollen }: Eclipse, frame: number, level: number): GrayImage {
  const key = `${frame}:${level}`;
  let image = swollen.get(key);
  if (!image) {
    const rest = restSwell(frame);
    image = paintEclipse(Math.ceil(VOICE_CIRCLE_RADIUS * scale) + 1, scale, frame, rest + (1 - rest) * level);
    swollen.set(key, image);
  }
  return image;
}

export type VoiceCircle = {
  /** The circle at rest. */
  resting: Plane;
  /** The circle swollen by the voice, to go over `resting`; none in silence. */
  speaking: Plane[];
};

/** The circle centred on (x, y) as the shell's scene takes it. `level` is the voice's, 0 to 1. */
export function voiceCircle(x: number, y: number, scale: number, level: number): VoiceCircle {
  const current = eclipseAt(scale);
  const { still, list, startedAt } = current;
  // With animations off the corona does not ripple, and only the voice moves it.
  const moves = menuAnimationDurationMs(FRAME_MS) > 0;
  const image = new GrayImage(still.width, still.height, 0);
  image.drawImage(still, 0, 0);
  if (moves) image.drawDisplayList(list, 0, 0, still.width, still.height);
  const centred = (picture: GrayImage): Plane => ({ image: picture, x: x - picture.width / 2, y: y - picture.height / 2 });
  // The frame the loop is at, so that it carries on from the voice's last picture.
  const frame = moves ? Math.floor(Math.max(0, Date.now() - startedAt) / FRAME_MS) % LOOP_FRAMES : 0;
  return { resting: centred(image), speaking: level > 0 ? [centred(swollenAt(current, frame, level))] : [] };
}

/** The emblem: a ring cut by a disc a little smaller and off its centre, as shares of its radius. */
const EMBLEM_CUT_RADIUS = 0.72;
const EMBLEM_CUT_OFFSET = 0.206;
/** Where the ring is thinnest, clockwise from the right, in radians. */
const EMBLEM_THIN_ANGLE = Math.PI / 6;
let emblem: { radius: number; image: GrayImage } | null = null;

/** The eclipse as a small still ring, `radius` lens pixels, for beside the assistant's reply. */
export function voiceCircleEmblem(radius: number): GrayImage {
  if (emblem?.radius !== radius) {
    const size = 2 * radius;
    const image = new GrayImage(size, size, 0);
    const cutX = radius * EMBLEM_CUT_OFFSET * Math.cos(EMBLEM_THIN_ANGLE), cutY = radius * EMBLEM_CUT_OFFSET * Math.sin(EMBLEM_THIN_ANGLE);
    for (let y = 0; y < size; y++) for (let x = 0; x < size; x++) {
      const dx = x + 0.5 - radius, dy = y + 0.5 - radius;
      const light = coverage(radius - 0.5 - Math.hypot(dx, dy)) * coverage(Math.hypot(dx - cutX, dy - cutY) - radius * EMBLEM_CUT_RADIUS);
      if (light > 0) image.pixels[y * size + x] = Math.max(OPAQUE_BLACK, Math.round(light * WHITE));
    }
    emblem = { radius, image };
  }
  return emblem.image;
}
