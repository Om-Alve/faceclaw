/**
 * Stereo views as the shell's scene takes them: each block of a view (a
 * symbol, a text) is a surface of its own, so only the block that changed is
 * sent to the glasses, and none outgrows the 64 KiB a surface may have.
 */
import { GrayImage } from "../../../graphics/image";
import type { Plane } from "../../../graphics/plane";
import { maxSurfaceRows } from "../../../graphics/shell-scene";
import type { ScreenRect } from "../geometry";

/**
 * Paint one block of a view as a part that is `rect` of the lens. `paint`
 * draws in the lens's own coordinates, as the views are laid out on all of it.
 */
export function paintPart(rect: ScreenRect, paint: (image: GrayImage) => void): Plane[] {
  const x = Math.max(0, Math.floor(rect.x)), y = Math.max(0, Math.floor(rect.y));
  const width = Math.max(1, Math.ceil(rect.x + rect.width) - x), height = Math.max(1, Math.ceil(rect.y + rect.height) - y);
  const lens = new GrayImage(x + width, y + height, 0);
  paint(lens);
  const rows = maxSurfaceRows(width);
  const parts: Plane[] = [];
  for (let top = 0; top < height; top += rows) {
    const image = new GrayImage(width, Math.min(rows, height - top), 0);
    lens.composeInto(image, -x, -(y + top));
    parts.push({ image, x, y: y + top });
  }
  return parts;
}

/** The parts drawn on one image the size of the lens, for a stack that shows a layer as a single plane. */
export function composeParts(image: GrayImage, parts: readonly Plane[]): void {
  for (const part of parts) {
    // Baked, so a later part covers the text of an earlier one, as its surface does.
    image.bitBlt(part.image.withDrawsBaked(), part.x, part.y, { transparentZero: true });
  }
}
