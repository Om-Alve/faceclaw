import { GrayImage } from "../../../graphics/image";

const WHITE = 255;
/** Opaque black on the shell's surface (geometry.ts SHELL_OPAQUE_BLACK). */
const OPAQUE_BLACK = 1;

/** How much of a pixel `distance` inside an edge is covered, 0 to 1. */
function coverage(distance: number): number {
  return Math.min(1, Math.max(0, distance + 0.5));
}

/** The emblem: a ring cut by a disc a little smaller and off its centre, as shares of its radius. */
const EMBLEM_CUT_RADIUS = 0.72;
const EMBLEM_CUT_OFFSET = 0.206;
/** Where the ring is thinnest, clockwise from the right, in radians. */
const EMBLEM_THIN_ANGLE = Math.PI / 6;
let emblem: { radius: number; image: GrayImage } | null = null;

/** An eclipse as a small still ring, `radius` lens pixels, for beside the assistant's reply. */
export function assistantEmblem(radius: number): GrayImage {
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
