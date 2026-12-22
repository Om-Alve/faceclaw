/**
 * What waking the glasses shows in Stereo: the time and the weather, well
 * apart in the top corners, with waiting notifications and the batteries
 * small beneath them, and low in the middle one line on Hermes's tasks.
 */
import type { TaskLine } from "../../../assistant/task-line";
import type { GrayImage } from "../../../graphics/image";
import { truncateText } from "../../../graphics/textwrap";
import type { Plane } from "../../../graphics/plane";
import { MONTH_NAMES, WEEKDAY_NAMES } from "../../../util/date-util";
import { formatClockDate, formatClockTime } from "../../clock-format";
import { framePx, frameX, stereoFrame, type StereoFrame } from "./stereo-frame";
import { paintPart } from "./stereo-parts";
import { drawLine, stereoFont, STEREO_QUIET, STEREO_SECONDARY, STEREO_TEXT } from "./stereo-text";
import { taskMark } from "./task-marks";

export type GlanceWeather = { temperature: string; condition: string };

export type GlanceContent = {
  now: Date;
  weather: GlanceWeather | null;
  /** The left corner's last row: waiting notifications and app widgets, from its left edge. */
  icons: readonly GrayImage[];
  /** The right corner's: the batteries, drawn with their middle at `centerX`. */
  drawBatteries: (image: GrayImage, centerX: number, top: number) => void;
  /** Hermes's tasks, while there are any to tell of. */
  task: TaskLine | null;
};

// Design pixels (stereo-frame.ts).
const LEFT_X = 146;
const RIGHT_X = 494;
const CORNER_WIDTH = 260;
const BIG_SIZE = 57;
const BIG_WIDTH = 240;
const SMALL_SIZE = 23;
/** The time's baseline above the view's centre, and at least this far from the lens's top. */
const BIG_BASELINE = -132;
const MIN_BIG_BASELINE = 48;
const SMALL_STEP = 40;
const ICON_ROW_STEP = 22;
const ICON_ROW_HEIGHT = 28;
const ICON_GAP = 10;
/** On a lens this short the corners sit about its middle row instead. */
const SHORT_LENS_HEIGHT = 330;
const SHORT_LENS_BASELINE = -8;

/** The task line's baseline below the view's centre, and at least this far from the lens's bottom. */
const TASK_BASELINE = 150;
const TASK_BOTTOM = 14;
const TASK_SIZE = 24;
const TASK_WIDTH = 540;
const TASK_MARK_RADIUS = 10;
const TASK_MARK_GAP = 14;
const TASK_ASIDE_GAP = 14;

function corner(frame: StereoFrame, designX: number, baseline: number, big: string, small: string,
    drawRow: (image: GrayImage, x: number, top: number) => void): Plane[] {
  const x = frameX(frame, designX), width = framePx(frame, CORNER_WIDTH);
  const top = Math.max(0, baseline - framePx(frame, BIG_SIZE));
  const smallBaseline = baseline + framePx(frame, SMALL_STEP), rowTop = smallBaseline + framePx(frame, ICON_ROW_STEP);
  return paintPart({ x: Math.max(0, x - width / 2), y: top, width, height: rowTop + ICON_ROW_HEIGHT - top }, (image) => {
    drawLine(image, big, x, baseline, framePx(frame, BIG_SIZE), framePx(frame, BIG_WIDTH), STEREO_TEXT);
    drawLine(image, small, x, smallBaseline, framePx(frame, SMALL_SIZE), width, STEREO_SECONDARY);
    drawRow(image, x, rowTop);
  });
}

function taskLineParts(frame: StereoFrame, line: TaskLine): Plane[] {
  const font = stereoFont(framePx(frame, TASK_SIZE)), radius = framePx(frame, TASK_MARK_RADIUS);
  const markWidth = 2 * radius + framePx(frame, TASK_MARK_GAP);
  const aside = [line.elapsed, line.more > 0 ? `+${line.more}` : ""].filter(Boolean).join("  ");
  const asideWidth = aside ? font.measureText(aside) + framePx(frame, TASK_ASIDE_GAP) : 0;
  const text = truncateText(font, line.text, framePx(frame, TASK_WIDTH) - markWidth - asideWidth);
  const textWidth = font.measureText(text);
  const width = markWidth + textWidth + asideWidth, x = Math.round((frame.width - width) / 2);
  const baseline = Math.min(frame.height - framePx(frame, TASK_BOTTOM), frame.centerY + framePx(frame, TASK_BASELINE));
  const top = Math.round(baseline - font.ascent);
  return paintPart({ x, y: top, width, height: font.lineHeight }, (image) => {
    image.drawImage(taskMark(line.state, radius), x, top + Math.round((font.lineHeight - 2 * radius) / 2));
    image.drawText(font, x + markWidth, top, text, STEREO_TEXT);
    if (aside) image.drawText(font, Math.round(x + width - font.measureText(aside)), top, aside, STEREO_QUIET);
  });
}

/** Most icons shown in the left corner's row. */
export const MAX_GLANCE_ICONS = 6;

export function glanceParts(content: GlanceContent): Plane[] {
  const frame = stereoFrame();
  const baseline = frame.height < SHORT_LENS_HEIGHT ? frame.centerY + framePx(frame, SHORT_LENS_BASELINE)
    : Math.max(framePx(frame, MIN_BIG_BASELINE), frame.centerY + framePx(frame, BIG_BASELINE));
  const { now, weather } = content;
  // With no weather to show, the date takes that corner.
  const left = weather ? formatClockDate(now) : WEEKDAY_NAMES[now.getDay()]!;
  const right = weather ? { big: weather.temperature, small: weather.condition }
    : { big: String(now.getDate()), small: MONTH_NAMES[now.getMonth()]! };
  return [
    ...corner(frame, LEFT_X, baseline, formatClockTime(now), left, (image, x, top) => {
      const icons = content.icons.slice(0, MAX_GLANCE_ICONS);
      const width = icons.reduce((sum, icon) => sum + icon.width + ICON_GAP, -ICON_GAP);
      let iconX = Math.round(x - width / 2);
      for (const icon of icons) {
        image.drawImage(icon, iconX, top + Math.max(0, Math.round((ICON_ROW_HEIGHT - icon.height) / 2)));
        iconX += icon.width + ICON_GAP;
      }
    }),
    ...corner(frame, RIGHT_X, baseline, right.big, right.small, content.drawBatteries),
    ...(content.task ? taskLineParts(frame, content.task) : []),
  ];
}
