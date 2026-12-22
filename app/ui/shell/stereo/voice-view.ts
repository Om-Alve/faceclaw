/**
 * Stereo's listening view: the assistant's circle with nothing else in sight,
 * and under it what the wearer is saying. The same view stays up while the
 * assistant works on it.
 */
import type { Plane } from "../../../graphics/plane";
import { LISTENING_STATUS, type ListeningContent } from "../notice-view";
import { framePx, frameX, stereoFrame, type StereoFrame } from "./stereo-frame";
import { paintPart } from "./stereo-parts";
import { drawBlock, drawLine, layoutBlock, STEREO_QUIET, STEREO_SECONDARY, STEREO_TEXT } from "./stereo-text";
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
const HINT_SIZE = 18;
const HINT_GAP = 30;

/** On a lens too short for words under the circle, they go beside it. */
const SHORT_LENS_HEIGHT = 330;
const BESIDE_CIRCLE_X = 130;
const BESIDE_WORDS_X = 250;
const BESIDE_WORDS_WIDTH = 360;

/** The latest words that fit, as the wearer's speech runs on. */
function latestWords(text: string, frame: StereoFrame, width: number) {
  const block = layoutBlock(text, WORD_SIZES.map((size) => framePx(frame, size)), width, MAX_WORD_LINES);
  const all = layoutBlock(text, [framePx(frame, WORD_SIZES[WORD_SIZES.length - 1]!)], width, Number.MAX_SAFE_INTEGER);
  if (all.lines.length <= MAX_WORD_LINES) return block;
  const lines = all.lines.slice(-MAX_WORD_LINES);
  return { ...all, lines, height: lines.length * all.lineStep };
}

export function listeningParts(content: ListeningContent): Plane[] {
  const frame = stereoFrame();
  const level = content.level ?? 0;
  const words = content.words.trim();
  const wordsValue = content.wordsMuted ? STEREO_QUIET : STEREO_TEXT;
  // Listening is what the circle says already.
  const status = [content.status === LISTENING_STATUS ? "" : content.status, content.badge].filter(Boolean).join("  ");
  const radius = framePx(frame, VOICE_CIRCLE_RADIUS);
  const margin = framePx(frame, STATUS_SIZE);

  if (frame.height < SHORT_LENS_HEIGHT) {
    const width = Math.round(BESIDE_WORDS_WIDTH * frame.width / 640), x = frameX(frame, BESIDE_WORDS_X);
    const block = words ? latestWords(words, frame, width) : null;
    const statusStep = status ? framePx(frame, HINT_GAP) : 0;
    const top = Math.round(frame.centerY - ((block?.height ?? 0) + statusStep) / 2);
    const circle = voiceCircle(frameX(frame, BESIDE_CIRCLE_X), frame.centerY, frame.scale, level);
    return [
      circle.resting,
      ...paintPart({ x, y: 0, width, height: frame.height }, (image) => {
        if (status) drawLine(image, status, x, top + framePx(frame, STATUS_SIZE), framePx(frame, STATUS_SIZE), width, STEREO_SECONDARY, "left");
        if (block) drawBlock(image, block, x, top + statusStep, wordsValue);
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
  return [
    circle.resting,
    ...paintPart({ x: x - width / 2, y: under + 1, width, height: framePx(frame, STATUS_GAP) - 1 + Math.round(margin / 2) }, (image) => {
      drawLine(image, status, x, under + framePx(frame, STATUS_GAP), framePx(frame, STATUS_SIZE), width, STEREO_SECONDARY);
    }),
    ...paintPart({ x: x - width / 2, y: under + wordsGap, width, height: frame.height - under - wordsGap }, (image) => {
      if (words) drawBlock(image, latestWords(words, frame, width), x, under + wordsGap, wordsValue, "center");
      else if (content.hint) drawLine(image, content.hint, x, under + wordsGap + framePx(frame, HINT_GAP), framePx(frame, HINT_SIZE), width, STEREO_QUIET);
    }),
    ...circle.speaking,
  ];
}
