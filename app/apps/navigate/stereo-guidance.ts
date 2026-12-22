/**
 * Turn-by-turn guidance in Stereo (dashboard-settings.ts InterfaceStyle), laid
 * out as Navigaze does it: the map a strip down the left, the next turn and
 * the arrival in the right-hand corners, and the road ahead left clear between.
 */
import { GrayImage } from "../../graphics/image";
import {
  drawBlock, drawLine, layoutBlock, stereoFont, STEREO_QUIET, STEREO_SECONDARY, STEREO_TEXT,
} from "../../ui/shell/stereo/stereo-text";
import type { Viewport } from "../../ui/viewport";
import { drawManeuverGlyph } from "./maneuver-icons";

/** The map strip's share of the window's width: following the wearer, and with the whole route on it. */
const FOLLOW_MAP_SHARE = 0.27;
const OVERVIEW_MAP_SHARE = 0.46;
/** How far down the strip the wearer is, so that more of it shows what is ahead than behind. */
const WEARER_AT = 0.64;
/** Columns over which the strip fades out at each side, instead of ending at a line. */
const MAP_FADE = 14;
/** How far the map's levels are stretched: roads stay well under the route's own white. */
export const STEREO_MAP_GAIN = 1.1;

/** Smallest window height the text is full size in (a G2's band); a RayNeo iO's is about half. */
const FULL_SIZE_HEIGHT = 250;
/** Clear space between the map and the longest text beside it. */
const TEXT_GAP = 24;
const TEXT_WIDTH = 250;
const GLYPH_SIZE = 60;
const GLYPH_GAP = 12;
const DISTANCE_SIZE = 48;
const UNIT_SIZE = 20;
const UNIT_GAP = 5;
/** The distance's baseline, from the top of the glyph beside it. */
const DISTANCE_BASELINE = 43;
const INSTRUCTION_DROP = 62;
const INSTRUCTION_SIZES = [25, 21];
const MAX_INSTRUCTION_LINES = 2;
const ARRIVAL_SIZE = 32;
const REMAINING_SIZE = 19;
const REMAINING_STEP = 30;
const STATUS_SIZE = 17;
const STATUS_DROP = 42;
const EXIT_SIZE = 18;
/** Where a roundabout's exit number goes in its glyph, as fractions of its size: the middle of the ring. */
const EXIT_X = 0.5;
const EXIT_BASELINE = 0.68;
const MESSAGE_SIZE = 16;

const MARKER_RADIUS = 13;
const MARKER_RING = 2;
/** The marker's arrow, pointing up, about its middle. */
const MARKER_ARROW: ReadonlyArray<readonly [number, number]> = [[0, -8], [6, 6], [0, 3], [-6, 6]];

export type StereoGuidance =
  | { kind: "waiting" }
  | { kind: "arrived"; destination: string }
  | {
      kind: "step";
      maneuverType: string;
      maneuverModifier: string;
      /** A roundabout's exit number. */
      exit: number | null;
      distance: string;
      instruction: string;
      arrival: string;
      remaining: string;
    };

export type StereoGuidanceView = {
  map: GrayImage | null;
  /** Said where the map would be while there is none. */
  mapMessage: string;
  overview: boolean;
  /** Where the wearer looks, in degrees clockwise from the map's up; null to leave them off it. */
  wearerAngle: number | null;
  status: string;
  guidance: StereoGuidance;
};

/** The strip, as it shows in the window. */
export function stereoMapSize(viewport: Viewport, overview: boolean): { width: number; height: number } {
  return { width: Math.round(viewport.width * (overview ? OVERVIEW_MAP_SHARE : FOLLOW_MAP_SHARE)), height: viewport.height };
}

/** The height to ask for a map centred on the wearer in, for them to be WEARER_AT down the `height` rows shown. */
export function stereoMapFetchHeight(height: number): number {
  return Math.round(2 * WEARER_AT * height);
}

/** Cut a fetched map to the strip and fade its sides out. */
export function trimStereoMap(map: GrayImage, size: { width: number; height: number }): GrayImage {
  const strip = new GrayImage(size.width, size.height, 0);
  strip.bitBlt(map, 0, 0);
  for (let column = 0; column < MAP_FADE && column < size.width / 2; column++) {
    const light = (column + 1) / (MAP_FADE + 1);
    for (let y = 0; y < size.height; y++) {
      for (const x of [column, size.width - 1 - column]) {
        const at = y * size.width + x;
        strip.pixels[at] = Math.round(strip.pixels[at]! * light);
      }
    }
  }
  return strip;
}

export function paintStereoGuidance(image: GrayImage, viewport: Viewport, view: StereoGuidanceView): void {
  const { padding } = viewport;
  const scale = Math.min(1, viewport.height / FULL_SIZE_HEIGHT);
  const px = (size: number) => Math.round(size * scale);
  const strip = stereoMapSize(viewport, view.overview);
  if (view.map) {
    image.bitBlt(view.map, 0, 0);
    if (view.wearerAngle !== null) drawWearer(image, strip.width / 2, Math.round(strip.height * WEARER_AT), scale, view.wearerAngle);
  } else {
    drawLine(image, view.mapMessage, padding.left, strip.height / 2, px(MESSAGE_SIZE), strip.width, STEREO_QUIET, "left");
  }

  const right = viewport.width - padding.right, top = padding.top, bottom = viewport.height - padding.bottom;
  const width = Math.min(px(TEXT_WIDTH), right - strip.width - px(TEXT_GAP));
  const glyph = px(GLYPH_SIZE);
  const { guidance } = view;
  if (guidance.kind === "waiting") {
    drawLine(image, "Waiting for GPS...", right, top + px(INSTRUCTION_SIZES[0]!), px(INSTRUCTION_SIZES[0]!), width, STEREO_SECONDARY, "right");
  } else {
    const step = guidance.kind === "step" ? guidance : null;
    const textLeft = step ? drawDistance(image, step.distance, right, top + px(DISTANCE_BASELINE), scale)
      : right - drawTitle(image, "Arrived", right, top + px(DISTANCE_BASELINE), px(ARRIVAL_SIZE));
    const glyphX = textLeft - px(GLYPH_GAP) - glyph;
    drawManeuverGlyph(image, glyphX, top, glyph, step?.maneuverType ?? "arrive", step?.maneuverModifier ?? "", STEREO_TEXT);
    if (step?.exit) {
      drawLine(image, String(step.exit), glyphX + glyph * EXIT_X, top + glyph * EXIT_BASELINE, px(EXIT_SIZE), glyph, STEREO_TEXT);
    }
    const block = layoutBlock(step?.instruction ?? (guidance.kind === "arrived" ? guidance.destination : ""),
      INSTRUCTION_SIZES.map(px), width, MAX_INSTRUCTION_LINES);
    drawBlock(image, block, right, top + px(INSTRUCTION_DROP), STEREO_TEXT, "right");
    if (step) {
      drawLine(image, step.arrival, right, bottom - px(REMAINING_STEP), px(ARRIVAL_SIZE), width, STEREO_TEXT, "right");
      drawLine(image, step.remaining, right, bottom, px(REMAINING_SIZE), width, STEREO_SECONDARY, "right");
    }
  }
  if (view.status) {
    drawLine(image, view.status, right, bottom - px(REMAINING_STEP + STATUS_DROP), px(STATUS_SIZE), width, STEREO_SECONDARY, "right");
  }
}

function drawTitle(image: GrayImage, text: string, right: number, baseline: number, size: number): number {
  const font = stereoFont(size), width = Math.ceil(font.measureText(text));
  image.drawText(font, right - width, baseline - font.ascent, text, STEREO_TEXT);
  return width;
}

/** The distance, large, with its unit small after it; returns its left edge. */
function drawDistance(image: GrayImage, distance: string, right: number, baseline: number, scale: number): number {
  const [amount = "", unit = ""] = distance.split(" ");
  const unitWidth = drawTitle(image, unit, right, baseline, UNIT_SIZE * scale);
  const amountRight = right - unitWidth - Math.round(UNIT_GAP * scale);
  return amountRight - drawTitle(image, amount, amountRight, baseline, DISTANCE_SIZE * scale);
}

/** The wearer: a ring, clear of the map inside, with an arrow the way they look. */
export function drawWearer(image: GrayImage, cx: number, cy: number, scale: number, angleDeg: number): void {
  const outer = MARKER_RADIUS * scale, inner = (MARKER_RADIUS - MARKER_RING) * scale;
  const radians = (angleDeg * Math.PI) / 180, cos = Math.cos(radians), sin = Math.sin(radians);
  const reach = Math.ceil(outer) + 1;
  for (let y = Math.round(cy) - reach; y <= cy + reach; y++) {
    for (let x = Math.round(cx) - reach; x <= cx + reach; x++) {
      if (x < 0 || y < 0 || x >= image.width || y >= image.height) continue;
      const dx = x + 0.5 - cx, dy = y + 0.5 - cy;
      const radius = Math.hypot(dx, dy);
      if (radius > outer) continue;
      // Turned back to where the arrow points up.
      const inArrow = insideArrow((dx * cos + dy * sin) / scale, (dy * cos - dx * sin) / scale);
      image.fillRect(x, y, 1, 1, radius >= inner || inArrow ? STEREO_TEXT : 0);
    }
  }
}

function insideArrow(x: number, y: number): boolean {
  let inside = false;
  for (let i = 0, j = MARKER_ARROW.length - 1; i < MARKER_ARROW.length; j = i++) {
    const [ax, ay] = MARKER_ARROW[i]!, [bx, by] = MARKER_ARROW[j]!;
    if (ay > y !== by > y && x < ((bx - ax) * (y - ay)) / (by - ay) + ax) inside = !inside;
  }
  return inside;
}
