/** Stereo's lettering: Montserrat at the size a view asks for, set by its baseline. */
import type { GrayImage, UiFont } from "../../../graphics/image";
import { ensurePreinstalledFonts, installedFontPath } from "../../../graphics/installed-fonts";
import { truncateText, wrapText } from "../../../graphics/textwrap";
import { TtfFont } from "../../../graphics/ttf-font";
import { getDefaultLargeFont, getDefaultMediumFont, getDefaultSmallFont } from "../../../graphics/ui-fonts";

const STEREO_FONT_FILE = "Montserrat-Regular.ttf";
/** Text shrinks to this much of the size asked for before it is cut short. */
const MIN_TEXT_SCALE = 0.62;
/** Below this size letters stop being readable on the lens. */
const MIN_TEXT_SIZE = 13;
/** Sizes from which the bitmap faces stand in for Montserrat, should its file be missing. */
const LARGE_FALLBACK_SIZE = 30;
const MEDIUM_FALLBACK_SIZE = 20;

/** Brightness of the text a view is about, of what goes with it, and of asides. */
export const STEREO_TEXT = 255;
export const STEREO_SECONDARY = 208;
export const STEREO_QUIET = 150;

export function stereoFont(size: number): UiFont {
  ensurePreinstalledFonts();
  const font = TtfFont.load(installedFontPath(STEREO_FONT_FILE), Math.max(MIN_TEXT_SIZE, Math.round(size)));
  if (font) return font;
  if (size >= LARGE_FALLBACK_SIZE) return getDefaultLargeFont();
  return size >= MEDIUM_FALLBACK_SIZE ? getDefaultMediumFont() : getDefaultSmallFont();
}

/** The largest font, up to `size`, that fits `text` in `maxWidth` on one line. */
export function fitFont(text: string, size: number, maxWidth: number): UiFont {
  const font = stereoFont(size);
  const width = font.measureText(text);
  return width <= maxWidth ? font : stereoFont(Math.max(size * MIN_TEXT_SCALE, Math.floor(size * maxWidth / width)));
}

export type TextAlign = "left" | "center" | "right";

/** One line of text by its baseline, shrunk and then cut to fit `maxWidth`. */
export function drawLine(image: GrayImage, text: string, x: number, baseline: number, size: number, maxWidth: number,
    value: number, align: TextAlign = "center"): void {
  if (!text) return;
  const font = fitFont(text, size, maxWidth);
  const line = truncateText(font, text, maxWidth);
  const width = font.measureText(line);
  const left = align === "left" ? x : align === "right" ? x - width : x - width / 2;
  image.drawText(font, Math.round(left), Math.round(baseline - font.ascent), line, value);
}

export type TextBlock = { font: UiFont; lines: string[]; lineStep: number; height: number };

/** Space between lines, as a fraction of the font's own line height. */
const LINE_SPACING = 1.02;

/**
 * `text` wrapped to `maxWidth` at the largest of `sizes` (largest first) that
 * takes no more than `maxLines` lines; at the smallest, the lines past that
 * are dropped from the end.
 */
export function layoutBlock(text: string, sizes: readonly number[], maxWidth: number, maxLines: number): TextBlock {
  const at = (size: number, limit?: number): TextBlock => {
    const font = stereoFont(size);
    let lines = wrapText(font, text, maxWidth);
    if (limit !== undefined && lines.length > limit) {
      lines = lines.slice(0, limit);
      lines[limit - 1] = truncateText(font, `${lines[limit - 1]!}…`, maxWidth);
    }
    const lineStep = Math.round(font.lineHeight * LINE_SPACING);
    return { font, lines, lineStep, height: lines.length * lineStep };
  };
  for (const size of sizes) {
    const block = at(size);
    if (block.lines.length <= maxLines) return block;
  }
  return at(sizes[sizes.length - 1]!, maxLines);
}

/** Draw a laid-out block with its first line's top at `top`. */
export function drawBlock(image: GrayImage, block: TextBlock, x: number, top: number, value: number, align: TextAlign = "left"): void {
  block.lines.forEach((line, index) => {
    const width = block.font.measureText(line);
    const left = align === "left" ? x : align === "right" ? x - width : x - width / 2;
    image.drawText(block.font, Math.round(left), Math.round(top + index * block.lineStep), line, value);
  });
}
