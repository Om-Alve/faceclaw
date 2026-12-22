import type { TaskLineState } from "../../assistant/task-line";
import { GrayImage, type UiFont } from "../../graphics/image";
import { wrapText, truncateText } from "../../graphics/textwrap";
import { getDefaultSmallFont } from "../../graphics/ui-fonts";
import { type IconName } from "../../graphics/icons";
import { type Plane } from "../../graphics/plane";
import { stereoInterface } from "../interface-style";
import { Menu, type MenuDrawArgs } from "../menu-core";
import { lineStep, listRowHeight, textInkBounds } from "../metrics";
import { minWindowHeight, minWindowTop, screenWidth } from "./geometry";
import { drawReadingRow, readingParts, readingRowHeight } from "./stereo/reading-view";
import { composeParts } from "./stereo/stereo-parts";

/**
 * The shared look of the shell's text dialogs (voice input, phone keyboard
 * input, and the assistant's reply): a solid box over whatever is on screen with a header
 * line (title, then status), the message so far, and either a menu of
 * destinations at the bottom or a gesture hint.
 */

const DIALOG_X = 40;
/** The screen less DIALOG_X on each side. */
function dialogW(): number {
  return screenWidth() - 2 * DIALOG_X;
}
// The dialog fits inside the min-height window band (like the other shell
// overlays), wherever the vertical position setting puts it.
const DIALOG_MARGIN_Y = 28;
const COMPACT_MARGIN_Y = 8;
const COMPACT_BAND_HEIGHT = 200;
const HEADER_PADDING = 12;
const BODY_BOTTOM_GAP = 8;
const MIN_BODY_LINES = 2;
function verticalMargin(): number {
  return minWindowHeight() < COMPACT_BAND_HEIGHT ? COMPACT_MARGIN_Y : DIALOG_MARGIN_Y;
}
function dialogH(): number {
  return minWindowHeight() - 2 * verticalMargin();
}
function textMaxWidth(): number {
  return dialogW() - 32;
}
const TEXT_LEFT = DIALOG_X + 16;
// Menu row boxes: 4px left of the text column, 2px shorter than the row
// pitch, with each row's label inset 8px / 4px into its box.
const MENU_X = TEXT_LEFT - 4;
function menuW(): number {
  return dialogW() - 24;
}
const MENU_ROW_GAP = 2;
const MENU_LABEL_INSET_X = 8;
const MENU_LABEL_INSET_Y = 4;
const HEADER_STATUS_GAP = 10;
const HINT_VALUE = 100;
const HINT_DEPTH = 2;

/** Dialog top edge; band-relative, so computed per paint. */
function dialogY(): number {
  return minWindowTop() + verticalMargin();
}

export type InputDialogRow = {
  label: string;
  /** Drawn faint: the row is not currently selectable (e.g. nothing to send). */
  dim: boolean;
};

export type InputDialogHeaderWidget = {
  width: number;
  paint: (image: GrayImage, x: number, baseline: number, height: number) => void;
};

export type InputDialogContent<T extends InputDialogRow = InputDialogRow> = {
  title: string;
  status: string;
  /** Stereo's emblem for the dialog, in place of its title; the assistant's circle when left out. */
  icon?: IconName;
  /** Stereo's emblem for a Hermes task, in place of either. */
  mark?: TaskLineState;
  /** Gray level of the status line. Default 130. */
  statusValue?: number;
  /** Optional right-aligned header badge (e.g. elapsed seconds or "Fast · 8ms"). */
  headerRight?: string;
  /** Gray level of headerRight. Default 130. */
  headerRightValue?: number;
  /** Optional right-aligned header widget (e.g. live MicLevelMeter while listening). */
  headerWidget?: InputDialogHeaderWidget | null;
  /** The message body (a placeholder when nothing has been captured yet). */
  text: string;
  /**
   * Menu along the bottom edge (see createInputDialogMenu), or null for none.
   * Height is reserved for every item.
   */
  menu: Menu<T> | null;
  /** Gesture hint drawn along the bottom edge when there is no menu. */
  hint?: string;
  /**
   * Optional 0-based page index for paginated reading (used by AssistantLayer
   * once a turn finishes). Omit to keep the tail of the message in view.
   */
  pageIndex?: number;
  /** Number of menu rows without the Next page action, added only for overflow. */
  baseMenuRows?: number;
  /** Called before drawing so page-dependent menu labels are current. */
  onPageInfo?: (info: { page: number; pages: number }) => void;
};

/**
 * A wrapping menu of dialog rows, laid out and drawn the way paintInputDialog
 * expects. The owning layer keeps it across paints (so the selection sticks),
 * refreshes its rows with setItems, forwards scroll events to it, and hands
 * it to paintInputDialog while the menu is showing.
 */
export function createInputDialogMenu<T extends InputDialogRow>(items: readonly T[] = [], selectedIndex = 0): Menu<T> {
  return new Menu<T>({
    items,
    selectedIndex,
    wrap: true,
    rowGap: stereoInterface() ? 0 : MENU_ROW_GAP,
    highlight: stereoInterface() ? false : { radius: 6 },
    getHeight: () => stereoInterface() ? readingRowHeight() : listRowHeight(getDefaultSmallFont()),
    draw: (row) => stereoInterface() ? drawReadingRow(row) : drawMenuRow(row),
  });
}

function drawMenuRow({ image, item, x, y, width, selected }: MenuDrawArgs<InputDialogRow>): void {
  const value = item.dim ? 90 : selected ? 255 : 200;
  const font = getDefaultSmallFont();
  const label = truncateText(font, item.label, width - 2 * MENU_LABEL_INSET_X);
  image.drawText(font, x + MENU_LABEL_INSET_X, y + MENU_LABEL_INSET_Y, label, value);
}

/** The dialog as the shell's scene takes it in Stereo, which gives it the view (Layer.paintParts); null in Classic. */
export function inputDialogParts<T extends InputDialogRow>(content: InputDialogContent<T>): Plane[] | null {
  return stereoInterface() ? readingParts(content) : null;
}

/** Paint the dialog onto `image` (an already-painted canvas of the layers below). */
export function paintInputDialog<T extends InputDialogRow>(image: GrayImage, content: InputDialogContent<T>): void {
  if (stereoInterface()) {
    composeParts(image, readingParts(content));
    return;
  }
  const font = getDefaultSmallFont();
  const menuRowH = listRowHeight(font);
  const top = dialogY();

  // Solid dialog box over the underlying UI. Fill 1, not 0: identical after
  // 4bpp quantization, but 0 is transparent on the color-key shell surface.
  image.fillRect(DIALOG_X, top, dialogW(), dialogH(), 1);
  image.drawRect(DIALOG_X, top, dialogW(), dialogH(), 90);

  // Title and status share one header line, with an optional right-aligned badge or meter.
  const left = TEXT_LEFT;
  const headerY = top + HEADER_PADDING;
  const menu = content.menu;
  const textTop = headerY + font.lineHeight + HEADER_PADDING;
  const available = top + dialogH() - textTop - BODY_BOTTOM_GAP;
  const step = lineStep(font);
  const maxRows = Math.max(1, Math.floor((available - MIN_BODY_LINES * step) / menuRowH));
  const wrapped = wrapText(font, content.text, textMaxWidth());
  const linesFor = (rows: number) => Math.max(1, Math.floor((available - rows * menuRowH) / step));
  // Decide overflow without the page action, then reserve its row before
  // measuring the final page. This also removes the row after a font change.
  let rowCount = Math.min(content.baseMenuRows ?? menu?.items.length ?? 0, maxRows);
  if (content.baseMenuRows !== undefined && wrapped.length > linesFor(rowCount)) {
    rowCount = Math.min(rowCount + 1, maxRows);
  }
  const maxLines = linesFor(rowCount || (content.hint ? 1 : 0));
  const pages = Math.max(1, Math.ceil(wrapped.length / maxLines));
  const paginated = typeof content.pageIndex === "number";
  const page = paginated ? Math.max(0, Math.min(pages - 1, Math.floor(content.pageIndex))) : pages - 1;
  const firstLine = paginated ? page * maxLines : Math.max(0, wrapped.length - maxLines);
  const lastLine = Math.min(wrapped.length, firstLine + maxLines);
  content.onPageInfo?.({ page, pages });
  const headerRight = content.headerRight;
  let statusRight = TEXT_LEFT + textMaxWidth();
  if (content.headerWidget) {
    const widgetX = statusRight - content.headerWidget.width;
    const baseline = headerY + font.ascent;
    const widgetHeight = Math.max(4, Math.round(font.ascent * 0.6));
    content.headerWidget.paint(image, widgetX, baseline, widgetHeight);
    statusRight = widgetX - HEADER_STATUS_GAP;
  } else if (headerRight) {
    const badgeWidth = Math.ceil(font.measureText(headerRight));
    const badgeX = statusRight - badgeWidth;
    image.drawText(font, badgeX, headerY, headerRight, content.headerRightValue ?? 130);
    statusRight = badgeX - HEADER_STATUS_GAP;
  }
  image.drawText(font, left, headerY, content.title, 220);
  const statusLeft = left + Math.ceil(font.measureText(content.title)) + HEADER_STATUS_GAP;
  const statusWidth = Math.max(0, statusRight - statusLeft);
  if (statusWidth > 0 && content.status) {
    image.drawText(font, statusLeft, headerY, truncateText(font, content.status, statusWidth), content.statusValue ?? 130);
  }

  for (let index = firstLine; index < lastLine; index++) {
    image.drawText(font, left, textTop + (index - firstLine) * step, wrapped[index]!, 235);
  }

  if (menu && rowCount > 0) {
    // Row boxes are one pitch apart, the last ending 6px above the dialog's bottom edge.
    const menuTop = top + dialogH() - rowCount * menuRowH - 4;
    menu.paint(image, { x: MENU_X, y: menuTop, width: menuW(), height: rowCount * menuRowH - MENU_ROW_GAP }, true);
  } else if (content.hint) {
    // On the line the last menu row's label would occupy, floating in front of the dialog.
    drawDepthText(image, font, truncateText(font, content.hint, textMaxWidth()), left, top + dialogH() - menuRowH, HINT_VALUE, HINT_DEPTH);
  }
}

/**
 * Draw one line of text at stereo depth: rendered into its own image (sized
 * to the font's ink, which can overshoot the line box) and replayed at depth.
 */
function drawDepthText(image: GrayImage, font: UiFont, text: string, x: number, y: number, value: number, depth: number): void {
  const ink = textInkBounds(font);
  const above = Math.max(0, -ink.top);
  const source = new GrayImage(Math.ceil(font.measureText(text)) + 2, above + Math.max(font.lineHeight, ink.bottom));
  source.drawText(font, 0, above, text, value);
  image.drawDepthImage(source, x, y - above, depth);
}
