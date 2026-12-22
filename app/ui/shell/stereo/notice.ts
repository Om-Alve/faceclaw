/**
 * Stereo's notice: who it is from and what it says, along the bottom of the
 * window band with a bell beside it. It leaves the rest of the view as it is,
 * as it comes up unasked.
 */
import { renderIcon } from "../../../graphics/icons";
import type { GrayImage } from "../../../graphics/image";
import { maxSurfaceRows } from "../../../graphics/shell-scene";
import { type NoticeRect, type Notice } from "../notice-view";
import { SHELL_OPAQUE_BLACK } from "../geometry";
import { framePx, frameX, stereoFrame } from "./stereo-frame";
import { drawBlock, drawLine, layoutBlock, STEREO_QUIET, STEREO_SECONDARY, STEREO_TEXT } from "./stereo-text";

// Design pixels (stereo-frame.ts).
const ICON_X = 62;
const ICON_SIZE = 40;
const TEXT_X = 112;
const TEXT_WIDTH = 490;
const SOURCE_SIZE = 19;
const SOURCE_HEIGHT = 28;
const TEXT_SIZES = [27, 23];
const MAX_TEXT_LINES = 2;
const HINT_SIZE = 16;
const HINT_WIDTH = 200;
const PADDING = 10;

export function paintStereoNotice(image: GrayImage, notice: Notice, bottom: number): NoticeRect {
  const frame = stereoFrame();
  const textX = frameX(frame, TEXT_X), width = Math.min(framePx(frame, TEXT_WIDTH), frame.width - textX);
  const iconSize = framePx(frame, ICON_SIZE), padding = framePx(frame, PADDING);
  const iconX = frameX(frame, ICON_X) - Math.round(iconSize / 2);
  const block = layoutBlock(notice.text.trim(), TEXT_SIZES.map((size) => framePx(frame, size)), width, MAX_TEXT_LINES);
  const sourceHeight = framePx(frame, SOURCE_HEIGHT);
  const height = 2 * padding + Math.max(iconSize, sourceHeight + block.height);
  // On down past the band, as far as a surface goes: the last rows of a taller
  // window would otherwise peek out under it.
  const top = bottom - height;
  const rect = { x: 0, y: top, width: frame.width, height: Math.min(frame.height - top, maxSurfaceRows(frame.width)) };
  image.fillRect(rect.x, rect.y, rect.width, rect.height, SHELL_OPAQUE_BLACK);
  const icon = renderIcon("bell", iconSize);
  if (icon) image.drawImage(icon, iconX, top + Math.round((height - iconSize) / 2));
  const textTop = top + padding, baseline = textTop + framePx(frame, SOURCE_SIZE);
  const hintWidth = notice.hint ? framePx(frame, HINT_WIDTH) : 0;
  drawLine(image, notice.source, textX, baseline, framePx(frame, SOURCE_SIZE), width - hintWidth, STEREO_SECONDARY, "left");
  if (notice.hint) drawLine(image, notice.hint, textX + width, baseline, framePx(frame, HINT_SIZE), hintWidth, STEREO_QUIET, "right");
  drawBlock(image, block, textX, textTop + sourceHeight, STEREO_TEXT);
  return rect;
}
