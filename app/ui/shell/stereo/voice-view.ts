/**
 * Stereo's listening view: the assistant's circle with nothing else in sight,
 * and under it what the wearer is saying. The same view stays up while the
 * assistant works on it.
 */
import type { Plane } from "../../../graphics/plane";
import { LISTENING_STATUS, type ListeningContent } from "../notice-view";
import { framePx, frameX, stereoFrame, type StereoFrame } from "./stereo-frame";
import { paintPart } from "./stereo-parts";
import { drawBlock, drawLine, fitFont, layoutBlock, STEREO_QUIET, STEREO_SECONDARY, STEREO_TEXT } from "./stereo-text";
import { VOICE_CIRCLE_RADIUS, voiceCircle } from "./voice-circle";

// Design pixels (stereo-frame.ts).
/** The circle's centre above the view's, leaving the words room under it. */
const CIRCLE_RISE = 46;
/** Between the circle and the status line's baseline. */
const STATUS_GAP = 34;
const STATUS_SIZE = 21;
/** Between the circle and the first line of words, with and without a status line between them. */
const WORDS_GAP = 22;
const WORDS_GAP_UNDER_STATUS = 48;
const WORDS_WIDTH = 540;
const WORD_SIZES = [32, 27, 23];
const MAX_WORD_LINES = 3;
const WORDS_HEIGHT = 124;
const DESIGN_WIDTH = 640;
const HINT_SIZE = 18;
const HINT_GAP = 30;
const HINT_TOP_GAP = 10;
const HINT_EMPTY_OFFSET = 12;
const MAX_HINT_LINES = 2;

/** On a lens too short for words under the circle, they go beside it. */
const SHORT_LENS_HEIGHT = 330;
const BESIDE_CIRCLE_X = 130;
const BESIDE_WORDS_X = 250;
const BESIDE_WORDS_WIDTH = 360;
const BESIDE_SECTION_GAP = 10;

/** The latest words that fit within `maxHeight`, as the wearer's speech runs on. */
function latestWords(text: string, frame: StereoFrame, width: number, maxHeight: number) {
  const sizes = WORD_SIZES.map((size) => framePx(frame, size));
  for (const size of sizes) {
    const candidate = layoutBlock(text, [size], width, Number.MAX_SAFE_INTEGER);
    if (candidate.lines.length <= MAX_WORD_LINES && candidate.height <= maxHeight) return candidate;
  }
  const all = layoutBlock(text, [sizes[sizes.length - 1]!], width, Number.MAX_SAFE_INTEGER);
  const maxLines = Math.min(MAX_WORD_LINES, Math.max(1, Math.floor(maxHeight / all.lineStep)));
  const lines = all.lines.slice(-maxLines);
  return { ...all, lines, height: lines.length * all.lineStep };
}

export function listeningParts(content: ListeningContent): Plane[] {
  const frame = stereoFrame();
  const level = content.level ?? 0;
  const words = content.words.trim();
  const hintText = content.hint?.trim() ?? "";
  const wordsValue = content.wordsMuted ? STEREO_QUIET : STEREO_TEXT;
  // Listening is what the circle says already.
  const status = [content.status === LISTENING_STATUS ? "" : content.status, content.badge].filter(Boolean).join("  ");
  const radius = framePx(frame, VOICE_CIRCLE_RADIUS);

  if (frame.height < SHORT_LENS_HEIGHT) {
    const width = Math.round(BESIDE_WORDS_WIDTH * frame.width / DESIGN_WIDTH), x = frameX(frame, BESIDE_WORDS_X);
    const sectionGap = framePx(frame, BESIDE_SECTION_GAP);
    const statusSize = framePx(frame, STATUS_SIZE);
    const statusFont = status ? fitFont(status, statusSize, width) : null;
    const statusHeight = statusFont ? Math.max(framePx(frame, HINT_GAP), statusFont.lineHeight + sectionGap) : 0;
    const hintBlock = hintText ? layoutBlock(hintText, [framePx(frame, HINT_SIZE)], width, MAX_HINT_LINES) : null;
    const hintReserve = hintBlock ? hintBlock.height + (words ? sectionGap : 0) : 0;
    const wordsRoom = Math.max(0, frame.height - statusHeight - hintReserve);
    const block = words && wordsRoom > 0 ? latestWords(words, frame, width, wordsRoom) : null;
    const hintGap = hintBlock && block ? sectionGap : 0;
    const totalHeight = statusHeight + (block?.height ?? 0) + hintGap + (hintBlock?.height ?? 0);
    const top = Math.max(0, Math.min(frame.height - totalHeight, Math.round(frame.centerY - totalHeight / 2)));
    const circle = voiceCircle(frameX(frame, BESIDE_CIRCLE_X), frame.centerY, frame.scale, level);
    return [
      circle.resting,
      ...paintPart({ x, y: 0, width, height: frame.height }, (image) => {
        let cursorY = top;
        if (statusFont) {
          drawLine(image, status, x, cursorY + statusFont.ascent, statusSize, width, STEREO_SECONDARY, "left");
          cursorY += statusHeight;
        }
        if (block) {
          drawBlock(image, block, x, cursorY, wordsValue, "left");
          cursorY += block.height + hintGap;
        }
        if (hintBlock) {
          drawBlock(image, hintBlock, x, Math.min(frame.height - hintBlock.height, cursorY), STEREO_QUIET, "left");
        }
      }),
      // Last, so that it comes and goes without the words' place among the parts changing.
      ...circle.speaking,
    ];
  }

  const x = Math.round(frame.width / 2);
  const wordsGap = framePx(frame, status ? WORDS_GAP_UNDER_STATUS : WORDS_GAP);
  // Kept high enough for all its lines, where the view sits low on the lens.
  const lowest = frame.height - radius - framePx(frame, WORDS_GAP_UNDER_STATUS + WORDS_HEIGHT);
  const circleY = Math.max(radius + 1, Math.min(frame.centerY - framePx(frame, CIRCLE_RISE), lowest));
  const under = circleY + radius;
  const width = framePx(frame, WORDS_WIDTH);
  const circle = voiceCircle(x, circleY, frame.scale, level);
  const statusTop = under + 1;
  const wordsTop = under + wordsGap;
  const statusSize = framePx(frame, STATUS_SIZE);
  const statusFont = status ? fitFont(status, statusSize, width) : null;
  const statusPartHeight = Math.max(1, wordsTop - statusTop - 1);
  const hintBlock = hintText ? layoutBlock(hintText, [framePx(frame, HINT_SIZE)], width, MAX_HINT_LINES) : null;
  return [
    circle.resting,
    ...(statusFont
      ? paintPart({ x: x - width / 2, y: statusTop, width, height: statusPartHeight }, (image) => {
          const baseline = Math.min(
            statusTop + statusPartHeight - statusFont.descent,
            Math.max(statusTop + statusFont.ascent, under + framePx(frame, STATUS_GAP)),
          );
          drawLine(image, status, x, baseline, statusSize, width, STEREO_SECONDARY);
        })
      : []),
    ...paintPart({ x: x - width / 2, y: wordsTop, width, height: frame.height - wordsTop }, (image) => {
      if (words) {
        const hintGap = hintBlock ? framePx(frame, HINT_TOP_GAP) : 0;
        const wordsRoom = Math.max(0, frame.height - wordsTop - (hintBlock ? hintGap + hintBlock.height : 0));
        const block = wordsRoom > 0 ? latestWords(words, frame, width, wordsRoom) : null;
        if (block) drawBlock(image, block, x, wordsTop, wordsValue, "center");
        if (hintBlock) {
          const hintTop = Math.min(frame.height - hintBlock.height, wordsTop + (block ? block.height + hintGap : 0));
          drawBlock(image, hintBlock, x, hintTop, STEREO_QUIET, "center");
        }
      } else if (hintBlock) {
        const hintTop = Math.min(frame.height - hintBlock.height, wordsTop + framePx(frame, HINT_EMPTY_OFFSET));
        drawBlock(image, hintBlock, x, hintTop, STEREO_QUIET, "center");
      }
    }),
    ...circle.speaking,
  ];
}
