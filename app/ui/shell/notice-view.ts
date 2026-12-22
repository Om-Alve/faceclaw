import type { GrayImage } from "../../graphics/image";
import type { Plane } from "../../graphics/plane";
import { truncateText, wrapText } from "../../graphics/textwrap";
import { getDefaultMediumFont, getDefaultSmallFont } from "../../graphics/ui-fonts";
import { stereoInterface } from "../interface-style";
import { lineStep } from "../metrics";
import { minWindowHeight, minWindowTop, screenWidth, SHELL_OPAQUE_BLACK, windowFooterHeight } from "./geometry";
import { paintStereoNotice } from "./stereo/notice";
import { composeParts } from "./stereo/stereo-parts";
import { listeningParts } from "./stereo/voice-view";

/**
 * The two things the shell says without being opened: a notice (a phone
 * notification, an alert, a Hermes result) and the listening view (what the
 * wearer is saying, then what is being done about it). Both rise from the
 * bottom of the window band, in one place and one style, and leave the rest
 * of the view clear. They have no border: on the glasses black is
 * transparent, so a box would only light up more of the view.
 */

const SIDE_MARGIN = 40;
const BOTTOM_MARGIN = 8;
const PADDING_X = 16;
const PADDING_Y = 8;
const COLUMN_GAP = 12;
const ROW_GAP = 4;
/** The bar down a notice's left side. */
const ACCENT_WIDTH = 2;

const ACCENT_GRAY = 120;
const LABEL_GRAY = 155;
const TEXT_GRAY = 235;
const WORDS_GRAY = 255;

const MAX_NOTICE_LINES = 2;
const MAX_SPOKEN_LINES = 3;

export type NoticeRect = { x: number; y: number; width: number; height: number };

export type Notice = {
  /** Who it is from: an app, or a person. */
  source: string;
  text: string;
  /** What a gesture does with it, at the right of the source line. */
  hint?: string;
};

/** The status while the microphone is live. */
export const LISTENING_STATUS = "Listening";

export type ListeningContent = {
  /** What is happening, in a word or two. */
  status: string;
  /** The words so far; may be empty. */
  words: string;
  /** The words are guidance or a request already sent, not live speech. */
  wordsMuted?: boolean;
  /** Something to draw at the left of the status, such as the microphone's level. */
  widget?: { width: number; paint: (image: GrayImage, x: number, baseline: number, height: number) => void } | null;
  /** The voice's level, 0 to 1, for Stereo's circle in place of the widget. */
  level?: number;
  /** At the right of the status line, e.g. the seconds a turn has taken. */
  badge?: string;
  hint?: string;
};

function bandBottom(): number {
  return minWindowTop() + minWindowHeight() - windowFooterHeight() - BOTTOM_MARGIN;
}

/** A cleared block `height` tall at the bottom of the window band, kept inside it. */
function clearBlock(image: GrayImage, height: number): NoticeRect {
  const rect = { x: SIDE_MARGIN, y: bandBottom() - height, width: screenWidth() - 2 * SIDE_MARGIN, height };
  image.fillRect(rect.x, rect.y, rect.width, rect.height, SHELL_OPAQUE_BLACK);
  return rect;
}

/** Draw a notice at the bottom of the window band; returns where it went. */
export function paintNotice(image: GrayImage, notice: Notice): NoticeRect {
  if (stereoInterface()) return paintStereoNotice(image, notice, bandBottom());
  const font = getDefaultSmallFont();
  const step = lineStep(font);
  const textWidth = screenWidth() - 2 * SIDE_MARGIN - 2 * PADDING_X;
  const wrapped = wrapText(font, notice.text.trim(), textWidth);
  const lines = wrapped.slice(0, MAX_NOTICE_LINES);
  if (wrapped.length > lines.length) {
    lines[lines.length - 1] = truncateText(font, `${lines[lines.length - 1]}…`, textWidth);
  }
  const rect = clearBlock(image, 2 * PADDING_Y + (1 + lines.length) * step);
  image.fillRect(rect.x, rect.y + PADDING_Y, ACCENT_WIDTH, rect.height - 2 * PADDING_Y, ACCENT_GRAY);
  const x = rect.x + PADDING_X;
  let y = rect.y + PADDING_Y;
  const hintWidth = notice.hint ? Math.ceil(font.measureText(notice.hint)) : 0;
  if (notice.hint) image.drawText(font, x + textWidth - hintWidth, y, notice.hint, LABEL_GRAY);
  image.drawText(font, x, y, truncateText(font, notice.source, textWidth - (hintWidth ? hintWidth + COLUMN_GAP : 0)), LABEL_GRAY);
  for (const line of lines) {
    y += step;
    image.drawText(font, x, y, line, TEXT_GRAY);
  }
  return rect;
}

/** The listening view as the shell's scene takes it in Stereo, which gives it the view (Layer.paintParts); null in Classic. */
export function listeningViewParts(content: ListeningContent): Plane[] | null {
  return stereoInterface() ? listeningParts(content) : null;
}

/**
 * Draw the listening view: a status line, then the latest words in large
 * type, then a gesture hint. It is as tall as what it holds, so it starts as
 * a single line and grows upward as the wearer speaks.
 */
export function paintListening(image: GrayImage, content: ListeningContent): NoticeRect {
  if (stereoInterface()) {
    composeParts(image, listeningParts(content));
    return { x: 0, y: 0, width: image.width, height: image.height };
  }
  const font = getDefaultSmallFont();
  const large = getDefaultMediumFont();
  const largeStep = lineStep(large);
  const textWidth = screenWidth() - 2 * SIDE_MARGIN - 2 * PADDING_X;
  const statusHeight = font.lineHeight + ROW_GAP;
  const hintHeight = content.hint ? font.lineHeight + ROW_GAP : 0;
  const room = bandBottom() - minWindowTop() - 2 * PADDING_Y - statusHeight - hintHeight;
  const maxLines = Math.max(1, Math.min(MAX_SPOKEN_LINES, Math.floor(room / largeStep)));
  const words = content.words.trim();
  const lines = words ? wrapText(large, words, textWidth).slice(-maxLines) : [];
  const rect = clearBlock(image, 2 * PADDING_Y + statusHeight + lines.length * largeStep + hintHeight);
  const left = rect.x + PADDING_X;
  let y = rect.y + PADDING_Y;

  let statusX = left;
  if (content.widget) {
    content.widget.paint(image, left, y + font.ascent, font.ascent);
    statusX += content.widget.width + COLUMN_GAP;
  }
  let statusRight = left + textWidth;
  if (content.badge) {
    const badgeWidth = Math.ceil(font.measureText(content.badge));
    image.drawText(font, statusRight - badgeWidth, y, content.badge, LABEL_GRAY);
    statusRight -= badgeWidth + COLUMN_GAP;
  }
  image.drawText(font, statusX, y, truncateText(font, content.status, Math.max(0, statusRight - statusX)), LABEL_GRAY);
  y += statusHeight;
  for (const line of lines) {
    image.drawText(large, left, y, line, content.wordsMuted ? LABEL_GRAY : WORDS_GRAY);
    y += largeStep;
  }
  if (content.hint) image.drawText(font, left, y + ROW_GAP, truncateText(font, content.hint, textWidth), LABEL_GRAY);
  return rect;
}
