/**
 * An answer (assistant/answer-surface.ts) as Stereo shows it: the main thing
 * to read as large as it fits, and under it a page at a time of the parts that
 * support it. What can be done about it takes the parts' place when asked for.
 * A draft has the same form: who it is for, its words, and what to do with it,
 * which is under the words where they leave room.
 * The design is Composed cards in design/hermes-cards.
 */
import { formatAmount, type AnswerMain, type AnswerPart, type AnswerRow, type BarsPart, type Instruction, type TrendPart, type FactsPart, type JourneyEnd, type JourneyMode, type JourneyPart, type MeterPart, type StepsPart } from "../../../assistant/answer-surface";
import { stripHudMarkdown } from "../../../assistant/hud-text";
import { renderIcon, type IconName } from "../../../graphics/icons";
import type { GrayImage } from "../../../graphics/image";
import { truncateText, wrapText } from "../../../graphics/textwrap";
import type { Plane } from "../../../graphics/plane";
import { frameX, stereoFrame, type StereoFrame } from "./stereo-frame";
import { paintPart } from "./stereo-parts";
import { drawBlock, layoutBlock, stereoFont, type TextAlign, STEREO_QUIET, STEREO_SECONDARY, STEREO_TEXT } from "./stereo-text";
import { taskMark } from "./task-marks";

// Design pixels (stereo-frame.ts). A baseline is where a line of text stands.
const LEFT_X = 48;
const RIGHT_X = 592;
/** The rows a card takes at most, which a short lens scales down to its height. */
const TOP = 50;
const BOTTOM = 458;
const MAIN_SIZE = 70;
/** Smaller than this the main answer goes on to a second line instead. */
const MAIN_MIN_SIZE = 46;
const MAIN_WRAPPED_SIZES = [38, 32, 28];
const MAIN_WRAPPED_LINES = 2;
const MAIN_WRAPPED_TOP = 54;
const MAIN_BASELINE = 122;
/** A first letter that large starts a little to the right of where it is drawn. */
const MAIN_INDENT = -3;
const NOTE_SIZE = 27;
const NOTE_BASELINE = 162;
/** The main answer on the pages after the first. */
const REPEAT_SIZE = 38;
const REPEAT_BASELINE = 92;
const REPEAT_NOTE_SIZE = 26;
const REPEAT_NOTE_GAP = 18;
const SIDE_WIDTH = 200;
const SIDE_GAP = 24;
const SIDE_SIZE = 30;
const SIDE_BASELINE = 94;
const SIDE_NOTE_SIZE = 25;
const SIDE_NOTE_BASELINE = 130;
/** Text is cut short, or goes on to a second line, before it gets smaller than this. */
const LEAST_SIZE = 24;
/** The rows the parts have, under the main answer in full and in small. */
const FIRST_BODY_TOP = 204;
const REPEAT_BODY_TOP = 128;
const BODY_BOTTOM = 442;
/** Between two parts on a page. */
const PART_GAP = 36;

const LABEL_SIZE = 24;
const LABEL_BASELINE = 20;
const FACT_SIZE = 38;
const FACT_BASELINE = 62;
const FACT_HEIGHT = 70;
const FACT_GAP = 32;
const FACT_COLUMN_X = 346;
/** A fact this small in half the width gets the whole of it instead. */
const FACT_MIN_SIZE = 28;

const ROW_SIZE = 30;
/** A label that is longer than its line takes two of these. */
const ROW_WRAPPED_SIZE = 26;
const ROW_WRAPPED_LINES = 2;
const ROW_WRAPPED_STEP = 32;
const ROW_BASELINE = 26;
const ROW_NOTE_BASELINE = 58;
const ROW_VALUE_SIZE = 34;
/** How much lower the value stands where the row has a note beside it. */
const ROW_VALUE_DROP = 12;
const ROW_HEIGHT = 34;
const ROW_NOTE_HEIGHT = 32;
const ROW_GAP = 18;
const ROW_COLUMN_GAP = 24;
/** Most of a row's width its value takes. */
const ROW_VALUE_SHARE = 0.5;

const JOURNEY_LINE_Y = 16;
const JOURNEY_LINE_WIDTH = 2;
const JOURNEY_ICON = 32;
const JOURNEY_ICON_GAP = 12;
const JOURNEY_END_RADIUS = 8;
const JOURNEY_END_GAP = 8;
const JOURNEY_PLACE_SIZE = 30;
const JOURNEY_PLACE_BASELINE = 66;
const JOURNEY_TIME_SIZE = 25;
const JOURNEY_TIME_BASELINE = 102;
const JOURNEY_HEIGHT = 74;
const JOURNEY_TIME_HEIGHT = 36;
const JOURNEY_COLUMN_GAP = 24;

const METER_TOP = 14;
const METER_HEIGHT = 14;
const METER_GAP = 8;
const METER_VALUE_SIZE = 34;
const METER_VALUE_BASELINE = 70;
const METER_LABEL_BASELINE = 102;
const METER_PART_HEIGHT = 110;
const METER_COLUMN_GAP = 20;
/** The mark at what the amounts count towards. */
const METER_LIMIT_WIDTH = 3;
const METER_TRACK_HEIGHT = 2;
/** The meter's bar over amounts that are listed, as they don't fit under it. */
const METER_LISTED_GAP = 20;

const STEPS_MARK_Y = 12;
/** The step it is at has a larger mark than the others. */
const STEP_RADIUS = 7;
const STEP_HERE_RADIUS = 11;
const STEP_LINE_GAP = 6;
const STEP_LINE_WIDTH = 2;
const STEP_NAME_BASELINE = 56;
const STEPS_HEIGHT = 64;
/** Between two names under the marks; with less they are listed instead. */
const STEP_NAME_GAP = 18;
const STEP_LISTED_HEIGHT = 34;
const STEP_LISTED_GAP = 16;
const STEP_LISTED_BASELINE = 26;
const STEP_LISTED_X = 38;
/** From a listed name's baseline up to the middle of its mark. */
const STEP_LISTED_RISE = 10;

/** The words of a draft, and as they are when there are more of them. */
const TEXT_SIZES = [{ size: 32, step: 42 }, { size: 28, step: 37 }] as const;
/** From the top of a line to its baseline, as a share of its step. */
const TEXT_BASELINE = 0.68;
/** The rows of a draft's words with the choices under them. */
const TOGETHER_TOP = 190;
const TOGETHER_GAP = 12;
const TOGETHER_CHOICE_STEP = 38;
const TOGETHER_LAST_CHOICE = 432;
/** From a choice's baseline up to its top. */
const CHOICE_ASCENT = 26;

const BAR_SIZE = 28;
const BAR_GAP = 20;
/** Least of the width the bars have beside their labels; with less they go under them. */
const BAR_MIN_SHARE = 0.36;
const BAR_HEIGHT = 16;
const BAR_BASELINE = 24;
const BAR_ROW = 32;
/** From one row to the next, or as much less as it takes to fit them all. */
const BAR_SPACING = 62;
const BAR_UNDER_GAP = 8;

/** More values than this are a line. */
const MAX_COLUMNS = 12;
/** Values closer together than this share of the highest look the same as columns, so they are a line too. */
const MIN_COLUMN_SPREAD = 0.12;
const TREND_HEIGHT = 230;
const TREND_LABEL_ROOM = 40;
const TREND_LABEL_GAP = 12;
const TREND_LABEL_DESCENT = 8;
/** Above and under a line, for its highest and lowest value. */
const TREND_EXTREME_ROOM = 38;
const TREND_LINE_WIDTH = 3;
const TREND_DOT = 6;
const TREND_COLUMN_WIDTH = 48;
const TREND_COLUMN_SHARE = 0.55;
const TREND_CORNER = 6;
const USUAL_WIDTH_SHARE = 0.32;
const USUAL_GAP = 20;
/** From the word to the amount under it. */
const USUAL_STEP = 30;
const USUAL_STROKE = 2;

const INSTRUCTION_MIN_SIZE = 16;
const INSTRUCTION_HEADING_SIZES = [...MAIN_WRAPPED_SIZES, 26, 24, 22, 20, 18, INSTRUCTION_MIN_SIZE];
const INSTRUCTION_LEADING = 1.12;
/** The highest a step's words start, and where they do when there is room. */
const INSTRUCTION_TOP = 184;
const INSTRUCTION_PREFERRED_TOP = 240;
/** A step's words: as a draft's, and smaller for what would otherwise be cut. */
const INSTRUCTION_SIZES = [...TEXT_SIZES, { size: 26, step: 32 }, { size: 24, step: 29 }, { size: 22, step: 26 }, { size: 20, step: 24 }, { size: 18, step: 21 }];

const CHOICE_SIZE = 26;
const CHOICE_STEP = 44;
/** The baselines of the choices are spread about this row. */
const CHOICES_MIDDLE = 340;
const CHOICES_TOP = 200;
/** The lowest a last choice's baseline is. More choices than fit above it are closer together. */
const CHOICES_LOWEST = 436;
const CHOICE_DOT_RADIUS = 5;
const CHOICE_DOT_X = 5;
const CHOICE_TEXT_X = 26;
/** From a choice's baseline up to the middle of its letters. */
const CHOICE_DOT_RISE = 9;

const STOPS_X = 618;
const STOPS_STEP = 18;
const STOPS_MIDDLE = 240;
const STOP_RADIUS = 3;
const STOP_HERE_RADIUS = 4.5;
const WORKING_RADIUS = 9;
const WORKING_Y = 414;

/** Brightness of what only marks a place. */
const FAINT = 90;
/** The amounts of a meter, first to last. */
const METER_VALUES = [STEREO_TEXT, STEREO_QUIET, 110, 70];

const JOURNEY_ICONS: Record<JourneyMode, IconName> = {
  plane: "plane", train: "train-front", bus: "bus", car: "car-front", walk: "footprints",
};

/** The words of a draft, a paragraph each. */
export type TextPart = { type: "text"; lines: readonly string[] };

export type CardContent = {
  main: AnswerMain;
  side?: AnswerMain;
  parts: readonly (AnswerPart | TextPart)[];
  /** What can be done, as the wearer reads it. */
  choices: readonly string[];
};

export type AnswerCardView = {
  page: number;
  /** The choice picked, or null while the answer's pages show. */
  choice: number | null;
  /** More is on its way in the same thread. */
  working: boolean;
  /** The choices that take no tap yet. */
  locked?: readonly number[];
  /** Takes the place of the content's own side, for what changes while it shows. */
  side?: AnswerMain;
};

/** Where a card is drawn: Stereo's frame, scaled so that the whole card fits the lens. */
type CardFrame = {
  width: number;
  height: number;
  left: number;
  right: number;
  x: (designX: number) => number;
  y: (designY: number) => number;
  px: (designPx: number) => number;
};

function cardFrame(frame: StereoFrame = stereoFrame()): CardFrame {
  const scale = Math.min(frame.scale, frame.height / (BOTTOM - TOP));
  const height = (BOTTOM - TOP) * scale;
  const top = Math.max(0, Math.min(frame.height - height, frame.centerY - height / 2));
  return {
    width: frame.width,
    height: frame.height,
    left: frameX(frame, LEFT_X),
    right: frameX(frame, RIGHT_X),
    x: (designX) => frameX(frame, designX),
    y: (designY) => Math.round(top + (designY - TOP) * scale),
    px: (designPx) => Math.round(designPx * scale),
  };
}

/** Something drawn as a whole, `height` design pixels tall, given the design row its top is on. */
type Block = { height: number; paint: (image: GrayImage, top: number) => void };
/** A part's blocks one under the other. A part is only split over two pages between blocks. */
type Section = { gap: number; blocks: Block[] };

/** Blocks as placed on a page, each with its top in design pixels. */
type PlacedSection = { top: number; height: number; placed: { block: Block; top: number }[] };
type Page = PlacedSection[];

function measure(card: CardFrame, text: string, size: number): number {
  return Math.ceil(stereoFont(card.px(size)).measureText(text));
}

/** One line of text by its baseline, at `size` or as much smaller as it may be to fit `maxWidth`, then cut. */
function drawText(card: CardFrame, image: GrayImage, text: string, x: number, baseline: number, size: number, maxWidth: number, value: number,
    align: TextAlign = "left", least = Math.min(size, LEAST_SIZE)): void {
  if (!text || maxWidth <= 0) return;
  const width = measure(card, text, size);
  const font = stereoFont(card.px(width <= maxWidth ? size : Math.max(least, Math.floor((size * maxWidth) / width))));
  const line = truncateText(font, text, maxWidth);
  image.drawText(font, Math.round(align === "right" ? x - font.measureText(line) : x), Math.round(baseline - font.ascent), line, value);
}

function fillDisc(image: GrayImage, x: number, y: number, radius: number, value: number): void {
  const reach = Math.ceil(radius);
  for (let dy = -reach; dy <= reach; dy++) for (let dx = -reach; dx <= reach; dx++) {
    const coverage = Math.min(1, Math.max(0, radius + 0.5 - Math.hypot(dx, dy)));
    if (coverage > 0) image.setPixel(x + dx, y + dy, Math.round(value * coverage));
  }
}

function drawRing(image: GrayImage, x: number, y: number, radius: number, width: number, value: number): void {
  const reach = Math.ceil(radius);
  for (let dy = -reach; dy <= reach; dy++) for (let dx = -reach; dx <= reach; dx++) {
    const distance = Math.hypot(dx, dy);
    const coverage = Math.min(1, Math.max(0, radius + 0.5 - distance)) * Math.min(1, Math.max(0, distance - (radius - width) + 0.5));
    if (coverage > 0) image.setPixel(x + dx, y + dy, Math.round(value * coverage));
  }
}

function factsSection(part: FactsPart, card: CardFrame): Section {
  const columnWidth = card.right - card.x(FACT_COLUMN_X);
  const fitsColumn = ({ label, value }: { label: string; value: string }) =>
    measure(card, value, FACT_MIN_SIZE) <= columnWidth && measure(card, label, LABEL_SIZE) <= columnWidth;
  const blocks: Block[] = [];
  const facts = part.items.map((fact) => ({ label: stripHudMarkdown(fact.label), value: stripHudMarkdown(fact.value) }));
  for (let index = 0; index < facts.length;) {
    const first = facts[index]!, second = facts[index + 1];
    const pair = second && fitsColumn(first) && fitsColumn(second) ? [first, second] : [first];
    index += pair.length;
    const width = pair.length > 1 ? columnWidth : card.right - card.left;
    blocks.push({
      height: FACT_HEIGHT,
      paint: (image, top) => pair.forEach(({ label, value }, column) => {
        const x = column ? card.x(FACT_COLUMN_X) : card.left;
        drawText(card, image, label, x, card.y(top + LABEL_BASELINE), LABEL_SIZE, width, STEREO_SECONDARY);
        drawText(card, image, value, x, card.y(top + FACT_BASELINE), FACT_SIZE, width, STEREO_TEXT);
      }),
    });
  }
  return { gap: FACT_GAP, blocks };
}

function rowsSection(rows: readonly AnswerRow[], card: CardFrame): Section {
  const clean = rows.map((row) => ({
    label: stripHudMarkdown(row.label), note: stripHudMarkdown(row.note ?? ""), value: stripHudMarkdown(row.value ?? ""), lead: stripHudMarkdown(row.lead ?? ""),
  }));
  const gap = card.px(ROW_COLUMN_GAP);
  const leadWidth = Math.min((card.right - card.left) * ROW_VALUE_SHARE, Math.max(0, ...clean.map(({ lead }) => lead ? measure(card, lead, ROW_SIZE) : 0)));
  const labelX = card.left + (leadWidth ? leadWidth + gap : 0);
  return {
    gap: ROW_GAP,
    blocks: clean.map(({ label, note, value, lead }) => {
      const valueWidth = value ? Math.min((card.right - labelX) * ROW_VALUE_SHARE, measure(card, value, ROW_VALUE_SIZE)) : 0;
      const labelWidth = card.right - labelX - (value ? valueWidth + gap : 0);
      const wrapped = measure(card, label, ROW_WRAPPED_SIZE) > labelWidth ? layoutBlock(label, [card.px(ROW_WRAPPED_SIZE)], labelWidth, ROW_WRAPPED_LINES).lines : [];
      const extra = wrapped.length > 1 ? ROW_WRAPPED_STEP : 0;
      return {
        height: ROW_HEIGHT + extra + (note ? ROW_NOTE_HEIGHT : 0),
        paint: (image, top) => {
          const baseline = card.y(top + ROW_BASELINE);
          drawText(card, image, lead, card.left, baseline, ROW_SIZE, leadWidth, STEREO_TEXT);
          if (wrapped.length) {
            wrapped.forEach((line, index) => drawText(card, image, line, labelX, card.y(top + ROW_BASELINE + index * ROW_WRAPPED_STEP), ROW_WRAPPED_SIZE, labelWidth, STEREO_TEXT));
          } else {
            drawText(card, image, label, labelX, baseline, ROW_SIZE, labelWidth, STEREO_TEXT);
          }
          drawText(card, image, note, labelX, card.y(top + extra + ROW_NOTE_BASELINE), LABEL_SIZE, labelWidth, STEREO_SECONDARY);
          drawText(card, image, value, card.right, card.y(top + ROW_BASELINE + (note || extra ? ROW_VALUE_DROP : 0)), ROW_VALUE_SIZE, valueWidth, STEREO_TEXT, "right");
        },
      };
    }),
  };
}

function journeySection(part: JourneyPart, card: CardFrame): Section {
  const timed = !!(part.from.time || part.to.time);
  const paint = (image: GrayImage, top: number) => {
    const y = card.y(top + JOURNEY_LINE_Y);
    const radius = card.px(JOURNEY_END_RADIUS), width = Math.max(1, card.px(JOURNEY_LINE_WIDTH));
    const start = card.left + radius, end = card.right - radius;
    const icon = part.by ? renderIcon(JOURNEY_ICONS[part.by], card.px(JOURNEY_ICON)) : null;
    const middle = Math.round((start + end) / 2);
    const lineStart = start + radius + card.px(JOURNEY_END_GAP), lineEnd = end - radius - card.px(JOURNEY_END_GAP);
    const reach = icon ? Math.round(icon.width / 2) + card.px(JOURNEY_ICON_GAP) : 0;
    fillDisc(image, start, y, radius, STEREO_TEXT);
    drawRing(image, end, y, radius, width + 1, STEREO_TEXT);
    const lineTop = y - Math.floor(width / 2);
    if (icon) {
      image.fillRect(lineStart, lineTop, middle - reach - lineStart, width, STEREO_QUIET);
      image.fillRect(middle + reach, lineTop, lineEnd - middle - reach, width, STEREO_QUIET);
      image.drawImage(icon, middle - Math.round(icon.width / 2), y - Math.round(icon.height / 2));
    } else {
      image.fillRect(lineStart, lineTop, lineEnd - lineStart, width, STEREO_QUIET);
    }
    const half = (card.right - card.left - card.px(JOURNEY_COLUMN_GAP)) / 2;
    const drawEnd = ({ place, time }: JourneyEnd, x: number, align: "left" | "right") => {
      drawText(card, image, stripHudMarkdown(place), x, card.y(top + JOURNEY_PLACE_BASELINE), JOURNEY_PLACE_SIZE, half, STEREO_TEXT, align);
      if (time) drawText(card, image, stripHudMarkdown(time), x, card.y(top + JOURNEY_TIME_BASELINE), JOURNEY_TIME_SIZE, half, STEREO_SECONDARY, align);
    };
    drawEnd(part.from, card.left, "left");
    drawEnd(part.to, card.right, "right");
  };
  return { gap: 0, blocks: [{ height: JOURNEY_HEIGHT + (timed ? JOURNEY_TIME_HEIGHT : 0), paint }] };
}

function meterSection(part: MeterPart, card: CardFrame): Section {
  const total = part.items.reduce((sum, item) => sum + item.amount, 0);
  const full = Math.max(total, part.of ?? 0);
  const gap = card.px(METER_GAP), width = card.right - card.left;
  // An amount of nothing is named, but has no bar.
  const items = part.items.map((item) => ({ label: stripHudMarkdown(item.label), value: formatAmount(item.amount, part.unit), amount: item.amount }));
  const barsWidth = width - gap * Math.max(0, items.filter((item) => item.amount > 0).length - 1);
  let x = card.left;
  const bars = items.map((item) => {
    const bar = { x, width: item.amount > 0 ? Math.max(1, Math.round((barsWidth * item.amount) / full)) : 0 };
    if (bar.width) x += bar.width + gap;
    return bar;
  });
  const barsEnd = bars.reduce((end, bar) => Math.max(end, bar.x + bar.width), card.left);
  const limitX = part.of ? card.left + Math.round((width * part.of) / full) : null;
  const paintBars = (image: GrayImage, top: number) => {
    const y = card.y(top + METER_TOP), height = Math.max(2, card.px(METER_HEIGHT));
    if (barsEnd < card.right) image.fillRect(barsEnd + gap, y + Math.round(height / 2) - 1, card.right - barsEnd - gap, METER_TRACK_HEIGHT, FAINT);
    bars.forEach((bar, index) => image.fillRoundedRect(bar.x, y, bar.width, height, METER_VALUES[index % METER_VALUES.length]!, Math.min(height, bar.width) / 2));
    if (limitX !== null) {
      const mark = card.px(METER_LIMIT_WIDTH);
      image.fillRect(Math.min(limitX, card.right - mark), y - height, mark, 3 * height, STEREO_TEXT);
    }
  };
  // Each amount is under its bar, as far as what the next one needs.
  const limit = part.of ? { label: stripHudMarkdown(part.ofLabel ?? ""), value: formatAmount(part.of, part.unit) } : null;
  const wide = (text: { label: string; value: string }) => Math.max(measure(card, text.value, METER_VALUE_SIZE), measure(card, text.label, LABEL_SIZE));
  const rightmost = limit ? card.right - wide(limit) - card.px(METER_COLUMN_GAP) : card.right;
  const fit = items.every((item, index) => {
    const next = index + 1 < items.length ? bars[index + 1]!.x - card.px(METER_COLUMN_GAP) : rightmost;
    return bars[index]!.x + wide(item) <= next;
  });
  if (!fit) {
    const rows = limit ? [...items, { ...limit, label: limit.label || "Out of" }] : items;
    const listed = rowsSection(rows.map(({ label, value }) => ({ label, value })), card);
    return { gap: ROW_GAP, blocks: [{ height: METER_TOP + METER_HEIGHT + METER_LISTED_GAP - ROW_GAP, paint: paintBars }, ...listed.blocks] };
  }
  const paint = (image: GrayImage, top: number) => {
    paintBars(image, top);
    const drawAmount = ({ label, value }: { label: string; value: string }, at: number, align: "left" | "right") => {
      drawText(card, image, value, at, card.y(top + METER_VALUE_BASELINE), METER_VALUE_SIZE, width, STEREO_TEXT, align);
      drawText(card, image, label, at, card.y(top + METER_LABEL_BASELINE), LABEL_SIZE, width, STEREO_SECONDARY, align);
    };
    items.forEach((item, index) => drawAmount(item, bars[index]!.x, "left"));
    if (limit) drawAmount(limit, card.right, "right");
  };
  return { gap: 0, blocks: [{ height: METER_PART_HEIGHT, paint }] };
}

function barsSection(part: BarsPart, card: CardFrame): Section {
  const items = part.items.map(({ label, amount }) => ({ label: stripHudMarkdown(label).replace(/\s+/g, " "), amount, value: formatAmount(amount, part.unit) }));
  const full = Math.max(...items.map(({ amount }) => amount));
  const width = card.right - card.left, gap = card.px(BAR_GAP);
  const valueWidth = Math.min(width * ROW_VALUE_SHARE, Math.max(...items.map(({ value }) => measure(card, value, BAR_SIZE))));
  const available = width - valueWidth - gap;
  const labelLimit = Math.floor(available - gap - width * BAR_MIN_SHARE);
  const widest = (size: number) => Math.max(...items.map(({ label }) => measure(card, label, size)));
  const stacked = widest(LEAST_SIZE) > labelLimit;
  const labelWidth = stacked ? available : Math.min(labelLimit, widest(BAR_SIZE));
  const barX = stacked ? card.left : card.left + labelWidth + gap;
  const barWidth = stacked ? width : available - labelWidth - gap;
  const spacing = Math.min(BAR_SPACING, Math.floor((BODY_BOTTOM - FIRST_BODY_TOP - BAR_ROW) / Math.max(1, items.length - 1)));
  return {
    gap: stacked ? ROW_GAP : spacing - BAR_ROW,
    blocks: items.map(({ label, amount, value }, index) => {
      const ink = index ? STEREO_SECONDARY : STEREO_TEXT;
      const lines = stacked && measure(card, label, LEAST_SIZE) > labelWidth
        ? wrapText(stereoFont(card.px(LEAST_SIZE)), label, labelWidth) : [label];
      const textHeight = BAR_ROW * lines.length;
      return {
        height: textHeight + (stacked ? BAR_UNDER_GAP + BAR_HEIGHT : 0),
        paint: (image, top) => {
          lines.forEach((line, i) => drawText(card, image, line, card.left, card.y(top + BAR_BASELINE + i * BAR_ROW),
            lines.length > 1 ? LEAST_SIZE : BAR_SIZE, labelWidth, ink));
          drawText(card, image, value, card.right, card.y(top + BAR_BASELINE), BAR_SIZE, valueWidth, ink, "right");
          if (!amount) return;
          const y = card.y(top + (stacked ? textHeight + BAR_UNDER_GAP : (BAR_ROW - BAR_HEIGHT) / 2));
          const length = Math.max(1, Math.round(barWidth * (amount / full))), height = card.px(BAR_HEIGHT);
          image.fillRoundedRect(barX, y, length, height, index ? STEREO_QUIET : STEREO_TEXT, Math.min(length, height) / 2);
        },
      };
    }),
  };
}

type Point = { x: number; y: number };

/** Shade by distance to the nearest point on the segment, including its round ends. */
function strokeSegment(image: GrayImage, a: Point, b: Point, width: number): void {
  const dx = b.x - a.x, dy = b.y - a.y;
  const lengthSquared = dx * dx + dy * dy;
  const reach = width / 2 + 0.5;
  for (let x = Math.floor(a.x - reach); x <= b.x + reach; x++) {
    for (let y = Math.floor(Math.min(a.y, b.y) - reach); y <= Math.max(a.y, b.y) + reach; y++) {
      const t = Math.max(0, Math.min(1, ((x - a.x) * dx + (y - a.y) * dy) / lengthSquared));
      const coverage = Math.min(1, reach - Math.hypot(x - a.x - t * dx, y - a.y - t * dy));
      if (coverage > 0) image.setPixel(x, y, Math.max(image.getPixel(x, y), Math.round(STEREO_SECONDARY * coverage)));
    }
  }
}

function trendSection({ values, labels, unit, usual }: TrendPart, card: CardFrame): Section {
  const high = Math.max(...values), low = Math.min(...values);
  const columns = values.length <= MAX_COLUMNS && low >= 0 && (usual ?? 0) >= 0 && high > 0 && high - low >= high * MIN_COLUMN_SPREAD;
  const min = columns ? 0 : Math.min(low, usual ?? low), max = Math.max(high, usual ?? high);
  const reference = usual === undefined ? "" : formatAmount(usual, unit);
  const gutter = reference ? Math.min(Math.floor((card.right - card.left) * USUAL_WIDTH_SHARE),
    Math.max(measure(card, reference, LABEL_SIZE), measure(card, "Usual", LABEL_SIZE))) : 0;
  const right = card.right - (gutter ? gutter + card.px(USUAL_GAP) : 0);
  const width = right - card.left, last = values.length - 1;
  const inset = columns ? width / values.length / 2 : card.px(TREND_DOT);
  const xAt = (fraction: number) => Math.round(card.left + inset + fraction * (width - 2 * inset));
  const gap = card.px(TREND_LABEL_GAP);
  const name = (text: string, x: number, limit = width) => {
    const size = Math.min(measure(card, text, LABEL_SIZE), limit);
    return { text, size, left: Math.max(card.left, Math.min(right - size, Math.round(x - size / 2))) };
  };
  const names = (labels ?? []).map((label, i, all) => name(stripHudMarkdown(label).replace(/\s+/g, " "), xAt(i / (all.length - 1)), Math.floor((width - gap) / 2)));
  // As many as fit, evenly spaced, the latest first. A line also names its start.
  const every = (step: number) => names.filter((_, i) => (names.length - 1 - i) % step === 0).reverse();
  const fits = (step: number) => (columns || (names.length - 1) % step === 0) &&
    every(step).every(({ left }, i, shown) => !shown[i + 1] || shown[i + 1]!.left + shown[i + 1]!.size + gap <= left);
  let step = 1;
  while (step < names.length - 1 && !fits(step)) step++;
  const shownNames = every(step);
  const paint = (image: GrayImage, top: number) => {
    const bottom = top + TREND_HEIGHT - (names.length ? TREND_LABEL_ROOM : 0);
    const pad = columns ? 0 : TREND_EXTREME_ROOM;
    const yAt = (value: number) => card.y(bottom - pad - (bottom - top - 2 * pad) * (max === min ? 0.5 : (value - min) / (max - min)));
    const points = values.map((value, i) => ({ x: xAt(i / last), y: yAt(value) }));
    if (columns) {
      const w = Math.round(Math.min(card.px(TREND_COLUMN_WIDTH), width / values.length * TREND_COLUMN_SHARE));
      points.forEach(({ x, y }, i) => {
        if (!values[i]) return;
        const height = Math.max(1, card.y(bottom) - y);
        image.fillRoundedRect(x - Math.round(w / 2), card.y(bottom) - height, w, height, i === last ? STEREO_TEXT : FAINT,
          Math.min(card.px(TREND_CORNER), w / 2, height / 2));
      });
    }
    if (usual !== undefined) {
      const y = yAt(usual);
      image.fillRect(card.left, y, width, card.px(USUAL_STROKE), STEREO_QUIET);
      const middle = Math.max(card.y(top + USUAL_STEP), Math.min(card.y(bottom - USUAL_STEP), y));
      const baseline = middle - card.px(TREND_LABEL_DESCENT);
      drawText(card, image, "Usual", right + card.px(USUAL_GAP), baseline, LABEL_SIZE, gutter, STEREO_QUIET);
      drawText(card, image, reference, right + card.px(USUAL_GAP), baseline + card.px(USUAL_STEP), LABEL_SIZE, gutter, STEREO_SECONDARY);
    }
    if (!columns) {
      for (let i = 1; i <= last; i++) strokeSegment(image, points[i - 1]!, points[i]!, card.px(TREND_LINE_WIDTH));
      fillDisc(image, points[last]!.x, points[last]!.y, card.px(TREND_DOT), STEREO_TEXT);
      const extreme = (value: number, above: boolean) => {
        const { x } = points[values.indexOf(value)]!;
        const y = yAt(above ? max : min);
        const label = name(formatAmount(value, unit), x);
        const baseline = above ? y - card.px(TREND_EXTREME_ROOM - LABEL_BASELINE) : y + card.px(TREND_EXTREME_ROOM - TREND_LABEL_DESCENT);
        drawText(card, image, label.text, label.left, baseline, LABEL_SIZE, width, STEREO_SECONDARY);
      };
      extreme(high, true);
      if (low !== high) extreme(low, false);
    }
    shownNames.forEach(({ text, left, size }, i) => drawText(card, image, text, left, card.y(top + TREND_HEIGHT - TREND_LABEL_DESCENT), LABEL_SIZE, size,
      i === 0 ? STEREO_TEXT : STEREO_SECONDARY));
  };
  return { gap: 0, blocks: [{ height: TREND_HEIGHT, paint }] };
}

function stepsSection(part: StepsPart, card: CardFrame): Section {
  const names = part.items.map(stripHudMarkdown);
  const here = card.px(STEP_HERE_RADIUS), lineWidth = Math.max(1, card.px(STEP_LINE_WIDTH)), lineGap = card.px(STEP_LINE_GAP);
  const radiusOf = (index: number) => index === part.done ? here : card.px(STEP_RADIUS);
  const drawMark = (image: GrayImage, index: number, x: number, y: number) => {
    if (index === part.done && part.failed) image.drawImage(taskMark("failed", here), x - here, y - here);
    else if (index <= part.done) fillDisc(image, x, y, radiusOf(index), STEREO_TEXT);
    else drawRing(image, x, y, radiusOf(index), lineWidth, STEREO_QUIET);
  };
  const nameValue = (index: number) => index === part.done ? STEREO_TEXT : STEREO_SECONDARY;
  const lineValue = (index: number) => index < part.done ? STEREO_TEXT : FAINT;

  const last = names.length - 1;
  const markX = (index: number) => Math.round(card.left + here + (index * (card.right - card.left - 2 * here)) / Math.max(1, last));
  const nameWidths = names.map((name) => measure(card, name, LABEL_SIZE));
  const nameLeft = (index: number) => index === 0 ? card.left : index === last ? card.right - nameWidths[index]! : markX(index) - nameWidths[index]! / 2;
  const inRow = last > 0 && names.every((_, index) => index === last || nameLeft(index) + nameWidths[index]! + card.px(STEP_NAME_GAP) <= nameLeft(index + 1));
  if (inRow) {
    return { gap: 0, blocks: [{
      height: STEPS_HEIGHT,
      paint: (image, top) => {
        const y = card.y(top + STEPS_MARK_Y);
        names.forEach((name, index) => {
          drawMark(image, index, markX(index), y);
          if (index < last) {
            const start = markX(index) + radiusOf(index) + lineGap;
            image.fillRect(start, y - Math.floor(lineWidth / 2), markX(index + 1) - radiusOf(index + 1) - lineGap - start, lineWidth, lineValue(index));
          }
          drawText(card, image, name, nameLeft(index), card.y(top + STEP_NAME_BASELINE), LABEL_SIZE, card.right - card.left, nameValue(index));
        });
      },
    }] };
  }
  const nameX = card.left + card.px(STEP_LISTED_X);
  return {
    gap: STEP_LISTED_GAP,
    blocks: names.map((name, index) => ({
      height: STEP_LISTED_HEIGHT,
      paint: (image, top) => {
        const x = card.left + here;
        const middle = (step: number) => card.y(top + (step - index) * (STEP_LISTED_HEIGHT + STEP_LISTED_GAP) + STEP_LISTED_BASELINE - STEP_LISTED_RISE);
        drawMark(image, index, x, middle(index));
        if (index < last) {
          const start = middle(index) + radiusOf(index) + lineGap;
          image.fillRect(x - Math.floor(lineWidth / 2), start, lineWidth, middle(index + 1) - radiusOf(index + 1) - lineGap - start, lineValue(index));
        }
        drawText(card, image, name, nameX, card.y(top + STEP_LISTED_BASELINE), ROW_SIZE, card.right - nameX, nameValue(index));
      },
    })),
  };
}

type TextType = (typeof TEXT_SIZES)[number];

function wrapParagraphs(part: TextPart, size: number, card: CardFrame): string[] {
  const font = stereoFont(card.px(size));
  return part.lines.flatMap((line) => wrapText(font, stripHudMarkdown(line), card.right - card.left));
}

function textSection(part: TextPart, card: CardFrame, type: TextType = TEXT_SIZES[TEXT_SIZES.length - 1]!): Section {
  return {
    gap: 0,
    blocks: wrapParagraphs(part, type.size, card).map((line) => ({
      height: type.step,
      paint: (image, top) => drawText(card, image, line, card.left, card.y(top + type.step * TEXT_BASELINE), type.size, card.right - card.left, STEREO_TEXT),
    })),
  };
}

/** A draft's words with the choices under them, or null when they don't leave room for that. */
function togetherPage({ parts, choices }: CardContent, card: CardFrame): Page | null {
  const [part, ...others] = parts;
  if (!choices.length || part?.type !== "text" || others.length) return null;
  const room = togetherFirstChoice(choices.length) - CHOICE_ASCENT - TOGETHER_GAP - TOGETHER_TOP;
  for (const type of TEXT_SIZES) {
    const { blocks } = textSection(part, card, type);
    const height = blocks.length * type.step;
    if (height > room) continue;
    return [{ top: TOGETHER_TOP, height, placed: blocks.map((block, index) => ({ block, top: TOGETHER_TOP + index * type.step })) }];
  }
  return null;
}

function togetherFirstChoice(count: number): number {
  return TOGETHER_LAST_CHOICE - (count - 1) * TOGETHER_CHOICE_STEP;
}

type SupportingPart = Exclude<AnswerPart, { type: "instructions" }> | TextPart;

function sectionOf(part: SupportingPart, card: CardFrame): Section {
  switch (part.type) {
    case "bars": return barsSection(part, card);
    case "trend": return trendSection(part, card);
    case "steps": return stepsSection(part, card);
    case "text": return textSection(part, card);
    case "facts": return factsSection(part, card);
    case "rows": return rowsSection(part.items, card);
    case "journey": return journeySection(part, card);
    case "meter": return meterSection(part, card);
  }
}

function sectionHeight({ gap, blocks }: Section): number {
  return blocks.reduce((height, block) => height + block.height, 0) + gap * Math.max(0, blocks.length - 1);
}

/** The parts on as many pages as they take, each page's in the middle of its room. */
function layoutPages(parts: readonly SupportingPart[], card: CardFrame): Page[] {
  const pages: PlacedSection[][] = [[]];
  let y = FIRST_BODY_TOP;
  const turn = () => { pages.push([]); y = REPEAT_BODY_TOP; };
  for (const part of parts) {
    const section = sectionOf(part, card);
    if (pages[pages.length - 1]!.length) {
      // A part that fits a page of its own isn't split to start on this one.
      if (y + PART_GAP + sectionHeight(section) > BODY_BOTTOM) turn();
      else y += PART_GAP;
    }
    let placed: PlacedSection = { top: y, height: 0, placed: [] };
    const close = () => { if (placed.placed.length) pages[pages.length - 1]!.push(placed); };
    for (const block of section.blocks) {
      const top = placed.placed.length ? y + section.gap : y;
      if (top + block.height > BODY_BOTTOM && placed.placed.length) {
        close();
        turn();
        placed = { top: y, height: 0, placed: [] };
      } else {
        y = top;
      }
      placed.placed.push({ block, top: y });
      y += block.height;
      placed.height = y - placed.top;
    }
    close();
  }
  return pages.map((page) => {
    const lowest = page[page.length - 1];
    const spare = lowest ? Math.max(0, Math.round((BODY_BOTTOM - lowest.top - lowest.height) / 2)) : 0;
    return page.map((section) => ({
      ...section, top: section.top + spare, placed: section.placed.map((entry) => ({ ...entry, top: entry.top + spare })),
    }));
  });
}

function sideWidth(side: AnswerMain | undefined, card: CardFrame): number {
  if (!side) return 0;
  return Math.min(card.px(SIDE_WIDTH), Math.max(measure(card, side.value, SIDE_SIZE), side.note ? measure(card, side.note, SIDE_NOTE_SIZE) : 0));
}

/** The main answer at the top of the first page and over the choices. */
function mainParts(main: AnswerMain, side: AnswerMain | undefined, card: CardFrame, instruction = false): Plane[] {
  const value = stripHudMarkdown(main.value), note = stripHudMarkdown(main.note ?? "");
  const beside = sideWidth(side, card);
  const width = card.right - card.left - (beside ? beside + card.px(SIDE_GAP) : 0);
  const area = (x: number, areaWidth: number) => ({ x, y: card.y(MAIN_WRAPPED_TOP), width: areaWidth, height: card.y(FIRST_BODY_TOP) - card.y(MAIN_WRAPPED_TOP) });
  const parts = paintPart(area(card.left + card.px(MAIN_INDENT), width - card.px(MAIN_INDENT)), (image) => {
    if (measure(card, value, MAIN_MIN_SIZE) <= width) {
      drawText(card, image, value, card.left + card.px(MAIN_INDENT), card.y(MAIN_BASELINE), MAIN_SIZE, width - card.px(MAIN_INDENT), STEREO_TEXT, "left", MAIN_MIN_SIZE);
    } else if (instruction) {
      const room = card.y(NOTE_BASELINE - NOTE_SIZE) - card.y(MAIN_WRAPPED_TOP);
      for (const size of INSTRUCTION_HEADING_SIZES) {
        const font = stereoFont(card.px(size));
        const lines = wrapText(font, value, width);
        const spacing = card.px(size * INSTRUCTION_LEADING);
        if (spacing * lines.length > room && size !== INSTRUCTION_MIN_SIZE) continue;
        const first = card.y(MAIN_WRAPPED_TOP) + Math.floor((room - spacing * lines.length) / 2);
        lines.forEach((line, i) => drawText(card, image, line, card.left, first + i * spacing + card.px(size), size, width, STEREO_TEXT));
        break;
      }
    } else {
      const block = layoutBlock(value, MAIN_WRAPPED_SIZES.map(card.px), width, MAIN_WRAPPED_LINES);
      drawBlock(image, block, card.left, card.y(MAIN_WRAPPED_TOP), STEREO_TEXT);
    }
    drawText(card, image, note, card.left, card.y(NOTE_BASELINE), NOTE_SIZE, width, STEREO_SECONDARY);
  });
  if (!side || !beside) return parts;
  return [...parts, ...paintPart(area(card.right - beside, beside), (image) => {
    drawText(card, image, stripHudMarkdown(side.value), card.right, card.y(SIDE_BASELINE), SIDE_SIZE, beside, STEREO_TEXT, "right");
    drawText(card, image, stripHudMarkdown(side.note ?? ""), card.right, card.y(SIDE_NOTE_BASELINE), SIDE_NOTE_SIZE, beside, STEREO_SECONDARY, "right");
  })];
}

/** The main answer on a page after the first: there to say what the page is about. */
function repeatParts(main: AnswerMain, card: CardFrame): Plane[] {
  const value = stripHudMarkdown(main.value), note = stripHudMarkdown(main.note ?? "");
  const width = card.right - card.left;
  return paintPart({ x: card.left, y: card.y(TOP), width, height: card.y(REPEAT_BODY_TOP) - card.y(TOP) }, (image) => {
    const baseline = card.y(REPEAT_BASELINE);
    drawText(card, image, value, card.left, baseline, REPEAT_SIZE, width, STEREO_TEXT);
    const noteX = card.left + measure(card, value, REPEAT_SIZE) + card.px(REPEAT_NOTE_GAP);
    if (note && noteX + measure(card, note, REPEAT_NOTE_SIZE) <= card.right) {
      drawText(card, image, note, noteX, baseline, REPEAT_NOTE_SIZE, card.right - noteX, STEREO_SECONDARY);
    }
  });
}

function choiceParts(labels: readonly string[], selected: number, locked: readonly number[], together: boolean, card: CardFrame): Plane[] {
  const step = together ? TOGETHER_CHOICE_STEP : CHOICE_STEP;
  const first = together ? togetherFirstChoice(labels.length)
    : Math.min(CHOICES_MIDDLE - ((labels.length - 1) * step) / 2, CHOICES_LOWEST - (labels.length - 1) * step);
  const areaTop = card.y(together ? first - CHOICE_ASCENT : CHOICES_TOP);
  return paintPart({ x: card.left, y: areaTop, width: card.right - card.left, height: card.y(BOTTOM) - areaTop }, (image) => {
    labels.forEach((label, index) => {
      const baseline = card.y(first + index * step), textX = card.left + card.px(CHOICE_TEXT_X);
      if (index === selected) fillDisc(image, card.left + card.px(CHOICE_DOT_X), baseline - card.px(CHOICE_DOT_RISE), card.px(CHOICE_DOT_RADIUS), STEREO_TEXT);
      drawText(card, image, stripHudMarkdown(label), textX, baseline, CHOICE_SIZE, card.right - textX, index === selected && !locked.includes(index) ? STEREO_TEXT : STEREO_QUIET);
    });
  });
}

/** At the right edge: a dot for each page and a ring for the choices after them, the one in view bright; and the mark of a reply on its way. */
function edgeParts(pages: number, hasChoices: boolean, view: AnswerCardView, card: CardFrame): Plane[] {
  const stops = pages + (hasChoices ? 1 : 0);
  const here = view.choice === null ? view.page : pages;
  const x = card.x(STOPS_X), reach = card.px(WORKING_RADIUS) + 1;
  const parts: Plane[] = [];
  if (stops > 1) {
    const spacing = Math.min(STOPS_STEP, (WORKING_Y - WORKING_RADIUS - STOPS_MIDDLE) * 2 / stops);
    const first = STOPS_MIDDLE - ((stops - 1) * spacing) / 2;
    const stopY = (index: number) => card.y(first + index * spacing);
    parts.push(...paintPart({ x: x - reach, y: stopY(0) - reach, width: 2 * reach, height: stopY(stops - 1) - stopY(0) + 2 * reach }, (image) => {
      for (let index = 0; index < stops; index++) {
        const value = index === here ? STEREO_TEXT : FAINT, radius = Math.max(1, card.px(index === here ? STOP_HERE_RADIUS : STOP_RADIUS));
        if (hasChoices && index === pages) drawRing(image, x, stopY(index), radius + 1, 1, value);
        else fillDisc(image, x, stopY(index), radius, value);
      }
    }));
  }
  if (view.working) {
    const radius = card.px(WORKING_RADIUS), y = card.y(WORKING_Y);
    parts.push(...paintPart({ x: x - radius, y: y - radius, width: 2 * radius, height: 2 * radius }, (image) => image.drawImage(taskMark("working", radius), x - radius, y - radius)));
  }
  return parts;
}

/** The last card laid out and drawn: the shell asks again for every change of anything over or under it. */
let last: { content: CardContent; frame: string; together: boolean; pages: Page[]; steps: Instruction[]; view: string; parts: Plane[] } | null = null;

function laidOut(content: CardContent, card: CardFrame): NonNullable<typeof last> {
  const frame = [card.width, card.height, card.y(TOP), card.y(BOTTOM)].join();
  if (last?.content !== content || last.frame !== frame) {
    const together = togetherPage(content, card);
    const steps = content.parts.flatMap((part) => part.type === "instructions" ? part.items : []);
    const support = content.parts.filter((part): part is SupportingPart => part.type !== "instructions");
    const pages = together ? [together] : support.length || !steps.length ? layoutPages(support, card) : [];
    last = { content, frame, together: !!together, pages, steps, view: "", parts: [] };
  }
  return last;
}

export function answerCardPages(content: CardContent): number {
  const { pages, steps } = laidOut(content, cardFrame());
  return pages.length + steps.length;
}

export function instructionAt(content: CardContent, page: number) {
  const { pages, steps } = laidOut(content, cardFrame());
  const index = page - pages.length;
  const step = steps[index];
  return step && { index, label: step.label, count: steps.length };
}

export function instructionPage(content: CardContent, index: number): number | null {
  const { pages, steps } = laidOut(content, cardFrame());
  return steps.length ? pages.length + Math.min(index, steps.length - 1) : null;
}

/** Whether the choices show along with everything else, rather than after it. */
export function answerCardIsWhole(content: CardContent): boolean {
  return laidOut(content, cardFrame()).together;
}

function instructionParts(step: Instruction, index: number, count: number, card: CardFrame): Plane[] {
  const main = { value: step.label.replace(/\s+/g, " "), note: `Step ${index + 1} of ${count}` };
  const parts = mainParts(main, undefined, card, true);
  if (!step.note) return parts;
  const width = card.right - card.left;
  const note = stripHudMarkdown(step.note).replace(/\s+/g, " ");
  const wrapped = INSTRUCTION_SIZES.map(({ size, step: spacing }) => ({ size, spacing, lines: wrapText(stereoFont(card.px(size)), note, width, { breakLongWords: true }) }));
  const { size, spacing, lines } = wrapped.find((text) => text.lines.length * text.spacing <= BOTTOM - INSTRUCTION_TOP) ?? wrapped[wrapped.length - 1]!;
  const top = Math.min(INSTRUCTION_PREFERRED_TOP, BOTTOM - lines.length * spacing);
  return [...parts, ...paintPart({ x: card.left, y: card.y(top), width, height: card.y(BOTTOM) - card.y(top) }, (image) => {
    lines.forEach((line, i) => drawText(card, image, line, card.left, card.y(top + (i + TEXT_BASELINE) * spacing), size, width, STEREO_TEXT));
  })];
}

export function answerCardParts(content: CardContent, view: AnswerCardView): Plane[] {
  const card = cardFrame();
  const layout = laidOut(content, card);
  const { pages, steps, together } = layout;
  const key = JSON.stringify(view);
  if (layout.view === key) return layout.parts;
  const count = pages.length + steps.length;
  const page = Math.min(view.page, count - 1);
  const index = page - pages.length;
  const step = view.choice === null ? steps[index] : undefined;
  const pageParts = () => (pages[page] ?? []).flatMap((section) => paintPart(
    { x: card.left, y: card.y(section.top), width: card.right - card.left, height: card.y(section.top + section.height) - card.y(section.top) },
    (image) => section.placed.forEach(({ block, top }) => block.paint(image, top))));
  const parts = [
    ...(step ? instructionParts(step, index, steps.length, card) : page > 0 && view.choice === null ? repeatParts(content.main, card) : mainParts(content.main, view.side ?? content.side, card)),
    ...(together || view.choice === null ? pageParts() : []),
    ...(view.choice !== null ? choiceParts(content.choices, view.choice, view.locked ?? [], together, card) : []),
    ...edgeParts(count, content.choices.length > 0 && !together, view, card),
  ];
  layout.view = key;
  layout.parts = parts;
  return parts;
}
