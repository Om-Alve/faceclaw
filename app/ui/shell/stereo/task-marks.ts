/** The marks Hermes's tasks have in Stereo: an eclipse while one works, a full disc for an answer, a ring with a dot when it needs the wearer, a cross when it failed. */
import type { TaskLineState } from "../../../assistant/task-line";
import { GrayImage } from "../../../graphics/image";

const WHITE = 255;
const HALF_PIXEL = 0.5;
// Shares of the mark's radius.
const RING_WIDTH = 0.24;
const DOT_RADIUS = 0.38;
const CROSS_WIDTH = 0.26;
/** The eclipse: a disc cut out of a disc, off centre, so that a crescent is left. */
const ECLIPSE_CUT_RADIUS = 0.74;
const ECLIPSE_CUT_OFFSET = 0.18;

/** How much of the pixel `dx`, `dy` from the centre a mark of `radius` covers, 0 to 1. */
type Shape = (dx: number, dy: number, radius: number) => number;

function covered(distanceInside: number): number {
  return Math.min(1, Math.max(0, distanceInside + HALF_PIXEL));
}

const disc: Shape = (dx, dy, radius) => covered(radius - HALF_PIXEL - Math.hypot(dx, dy));

const SHAPES: Record<TaskLineState, Shape> = {
  answer: disc,
  working: (dx, dy, radius) => {
    const offset = radius * ECLIPSE_CUT_OFFSET * Math.SQRT1_2;
    return disc(dx, dy, radius) * covered(Math.hypot(dx - offset, dy - offset) - radius * ECLIPSE_CUT_RADIUS);
  },
  approval: (dx, dy, radius) => Math.max(
    disc(dx, dy, radius) * covered(Math.hypot(dx, dy) - radius * (1 - RING_WIDTH)),
    covered(radius * DOT_RADIUS - Math.hypot(dx, dy))),
  failed: (dx, dy, radius) => disc(dx, dy, radius)
    * covered(radius * CROSS_WIDTH / 2 - Math.min(Math.abs(dx - dy), Math.abs(dx + dy)) * Math.SQRT1_2),
};

const marks = new Map<string, GrayImage>();

export function taskMark(state: TaskLineState, radius: number): GrayImage {
  const key = `${state} ${radius}`;
  let image = marks.get(key);
  if (!image) {
    const size = 2 * radius;
    image = new GrayImage(size, size, 0);
    for (let y = 0; y < size; y++) for (let x = 0; x < size; x++) {
      image.pixels[y * size + x] = Math.round(WHITE * SHAPES[state](x + HALF_PIXEL - radius, y + HALF_PIXEL - radius, radius));
    }
    marks.set(key, image);
  }
  return image;
}
