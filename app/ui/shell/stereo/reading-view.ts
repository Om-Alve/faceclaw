/**
 * Stereo's text view, for a reply or a message to check before sending: its
 * emblem and what can be done with it on the left, the words on the right,
 * and the rest of the lens clear.
 */
import { renderIcon } from "../../../graphics/icons";
import type { GrayImage } from "../../../graphics/image";
import type { Plane } from "../../../graphics/plane";
import type { MenuDrawArgs } from "../../menu-core";
import type { InputDialogContent, InputDialogRow } from "../input-dialog";
import { assistantEmblem } from "./assistant-emblem";
import { framePx, frameX, stereoFrame } from "./stereo-frame";
import { paintPart } from "./stereo-parts";
import { drawBlock, drawLine, fitFont, layoutBlock, stereoFont, STEREO_QUIET, STEREO_SECONDARY, STEREO_TEXT } from "./stereo-text";
import { truncateText } from "../../../graphics/textwrap";
import { taskMark } from "./task-marks";

// Design pixels (stereo-frame.ts).
const LEFT_X = 34;
const LEFT_WIDTH = 204;
const TEXT_X = 268;
const TEXT_WIDTH = 344;
/** A short answer is set large; a long one goes down a size, then to pages. */
const TEXT_SIZES = [38, 31, 26, 22];
/** Most lines shown at each of TEXT_SIZES before the next one down is tried. */
const MAX_LINES = [3, 5, 7];
const TEXT_ABOVE = 180;
const TEXT_HEIGHT = 2 * TEXT_ABOVE;
const EMBLEM_RADIUS = 38;
const EMBLEM_GAP = 14;
const STATUS_SIZE = 19;
const STATUS_HEIGHT = 34;
const STATUS_BOTTOM_GAP = 4;
const HINT_SIZE = 16;
const MAX_HINT_LINES = 3;
const ROW_SIZE = 22;
const ROW_HEIGHT = 34;
/** Between the selection's dot and its row's text. */
const DOT_RADIUS = 3;
const DOT_GAP = 16;
const DIM_ROW = 90;

/** Rows the menu is painted in: the selected one bright, with a dot before it, and no box round it. */
export function drawReadingRow({ image, item, x, y, width, height, selected }: MenuDrawArgs<InputDialogRow>): void {
  const frame = stereoFrame();
  const font = stereoFont(framePx(frame, ROW_SIZE));
  const textX = x + framePx(frame, DOT_GAP);
  const value = item.dim ? DIM_ROW : selected ? STEREO_TEXT : STEREO_QUIET;
  if (selected) fillDot(image, x + framePx(frame, DOT_RADIUS) + 1, y + Math.round(height / 2), framePx(frame, DOT_RADIUS), value);
  image.drawText(font, textX, y + Math.round((height - font.lineHeight) / 2), truncateText(font, item.label, width - (textX - x)), value);
}

export function readingRowHeight(): number {
  return framePx(stereoFrame(), ROW_HEIGHT);
}

function fillDot(image: GrayImage, x: number, y: number, radius: number, value: number): void {
  for (let dy = -radius; dy <= radius; dy++) {
    const half = Math.round(Math.sqrt(radius * radius - dy * dy));
    image.fillRect(x - half, y + dy, 2 * half + 1, 1, value);
  }
}

type TextLayout = { block: ReturnType<typeof layoutBlock>; perPage: number; pages: number };

function layoutText(text: string): TextLayout {
  const frame = stereoFrame();
  const width = framePx(frame, TEXT_WIDTH), room = Math.min(framePx(frame, TEXT_HEIGHT), frame.height);
  const smallest = TEXT_SIZES.length - 1;
  for (let index = 0; index < smallest; index++) {
    const block = layoutBlock(text, [framePx(frame, TEXT_SIZES[index]!)], width, Number.MAX_SAFE_INTEGER);
    if (block.lines.length <= MAX_LINES[index]! && block.height <= room) return { block, perPage: block.lines.length, pages: 1 };
  }
  const block = layoutBlock(text, [framePx(frame, TEXT_SIZES[smallest]!)], width, Number.MAX_SAFE_INTEGER);
  const perPage = Math.max(1, Math.floor(room / block.lineStep));
  return { block, perPage, pages: Math.ceil(block.lines.length / perPage) };
}

export function readingParts<T extends InputDialogRow>(content: InputDialogContent<T>): Plane[] {
  const frame = stereoFrame();
  const { block, perPage, pages } = layoutText(content.text);
  // While a reply is still arriving its end is what shows.
  const page = typeof content.pageIndex === "number" ? Math.max(0, Math.min(pages - 1, content.pageIndex)) : pages - 1;
  const firstLine = typeof content.pageIndex === "number" ? page * perPage : Math.max(0, block.lines.length - perPage);
  // First, as the menu's rows depend on it.
  content.onPageInfo?.({ page, pages });
  const lines = block.lines.slice(firstLine, firstLine + perPage);

  const leftX = frameX(frame, LEFT_X), leftWidth = framePx(frame, LEFT_WIDTH);
  const emblemRadius = framePx(frame, EMBLEM_RADIUS);
  const emblem = content.mark ? taskMark(content.mark, emblemRadius) : content.icon ? renderIcon(content.icon, 2 * emblemRadius) : assistantEmblem(emblemRadius);
  // With pages to turn, the menu's own row counts them.
  const status = [content.status, pages > 1 ? "" : content.headerRight].filter(Boolean).join("  ");
  const statusSize = framePx(frame, STATUS_SIZE);
  const statusFont = status ? fitFont(status, statusSize, leftWidth) : null;
  const statusHeight = statusFont
    ? Math.max(framePx(frame, STATUS_HEIGHT), statusFont.lineHeight + framePx(frame, STATUS_BOTTOM_GAP))
    : 0;
  const rowHeight = readingRowHeight();
  const rows = content.menu?.items.length ?? 0;
  const hintText = rows === 0 ? (content.hint?.trim() ?? "") : "";
  const hintBlock = hintText ? layoutBlock(hintText, [framePx(frame, HINT_SIZE)], leftWidth, MAX_HINT_LINES) : null;
  const actionHeight = rows > 0 ? rows * rowHeight : (hintBlock?.height ?? 0);
  const gap = framePx(frame, EMBLEM_GAP);
  // The emblem goes where the rows or hint leave it no room.
  const fits = 2 * emblemRadius + gap + statusHeight + actionHeight <= frame.height;
  const emblemHeight = fits ? 2 * emblemRadius + gap : 0;
  const height = Math.min(frame.height, emblemHeight + statusHeight + actionHeight);
  const top = Math.max(0, Math.min(frame.height - height, Math.round(frame.centerY - height / 2)));

  const textX = frameX(frame, TEXT_X), textWidth = framePx(frame, TEXT_WIDTH);
  const textRoom = Math.min(framePx(frame, TEXT_HEIGHT), frame.height);
  const textTop = Math.max(0, Math.min(frame.height - textRoom, Math.round(frame.centerY - textRoom / 2)));
  const parts = [
    ...paintPart({ x: leftX, y: top, width: leftWidth, height }, (image) => {
      if (fits && emblem) image.drawImage(emblem, leftX, top);
      if (statusFont) {
        drawLine(image, status, leftX, top + emblemHeight + statusFont.ascent, statusSize, leftWidth,
          content.statusValue ?? STEREO_SECONDARY, "left");
      }
      const actionTop = top + emblemHeight + statusHeight;
      const actionRoom = Math.max(0, top + height - actionTop);
      if (rows > 0) {
        content.menu?.paint(image, { x: leftX, y: actionTop, width: leftWidth, height: actionRoom }, true);
      } else if (hintBlock && actionRoom > 0) {
        const maxHintLines = Math.floor(actionRoom / hintBlock.lineStep);
        if (maxHintLines > 0) {
          drawBlock(image, { ...hintBlock, lines: hintBlock.lines.slice(0, maxHintLines) }, leftX, actionTop, STEREO_QUIET, "left");
        }
      }
    }),
    ...paintPart({ x: textX, y: textTop, width: textWidth, height: textRoom }, (image) => {
      drawBlock(image, { ...block, lines }, textX, textTop + Math.max(0, Math.round((textRoom - lines.length * block.lineStep) / 2)), STEREO_TEXT);
    }),
  ];
  return parts;
}
