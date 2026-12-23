/**
 * An answer (assistant/answer-surface.ts) as Stereo shows it: the main thing
 * to read as large as it fits, and under it a page at a time of the parts that
 * support it. What can be done about it takes the parts' place when asked for.
 * The design is Composed cards in design/hermes-cards.
 */
import type { AnswerSurface } from "../../../assistant/agent-surface";
import { formatAmount, type AnswerMain, type AnswerPart, type AnswerRow, type FactsPart, type JourneyEnd, type JourneyMode, type JourneyPart, type MeterPart } from "../../../assistant/answer-surface";
import { stripHudMarkdown } from "../../../assistant/hud-text";
import { renderIcon, type IconName } from "../../../graphics/icons";
import type { GrayImage } from "../../../graphics/image";
import { truncateText } from "../../../graphics/textwrap";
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

const CHOICE_SIZE = 26;
const CHOICE_STEP = 44;
/** The baselines of the choices are spread about this row. */
const CHOICES_MIDDLE = 340;
const CHOICES_TOP = 200;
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

export type AnswerCardView = {
  page: number;
  /** The choice picked, or null while the answer's pages show. */
  choice: number | null;
  /** More is on its way in the same thread. */
  working: boolean;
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

function sectionOf(part: AnswerPart, card: CardFrame): Section {
  switch (part.type) {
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
function layoutPages(parts: readonly AnswerPart[], card: CardFrame): Page[] {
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
function mainParts(spec: AnswerSurface, card: CardFrame): Plane[] {
  const value = stripHudMarkdown(spec.main.value), note = stripHudMarkdown(spec.main.note ?? "");
  const beside = sideWidth(spec.side, card);
  const width = card.right - card.left - (beside ? beside + card.px(SIDE_GAP) : 0);
  const area = (x: number, areaWidth: number) => ({ x, y: card.y(MAIN_WRAPPED_TOP), width: areaWidth, height: card.y(FIRST_BODY_TOP) - card.y(MAIN_WRAPPED_TOP) });
  const parts = paintPart(area(card.left + card.px(MAIN_INDENT), width - card.px(MAIN_INDENT)), (image) => {
    if (measure(card, value, MAIN_MIN_SIZE) <= width) {
      drawText(card, image, value, card.left + card.px(MAIN_INDENT), card.y(MAIN_BASELINE), MAIN_SIZE, width - card.px(MAIN_INDENT), STEREO_TEXT, "left", MAIN_MIN_SIZE);
    } else {
      const block = layoutBlock(value, MAIN_WRAPPED_SIZES.map(card.px), width, MAIN_WRAPPED_LINES);
      drawBlock(image, block, card.left, card.y(MAIN_WRAPPED_TOP), STEREO_TEXT);
    }
    drawText(card, image, note, card.left, card.y(NOTE_BASELINE), NOTE_SIZE, width, STEREO_SECONDARY);
  });
  if (!spec.side || !beside) return parts;
  const { side } = spec;
  return [...parts, ...paintPart(area(card.right - beside, beside), (image) => {
    drawText(card, image, stripHudMarkdown(side.value), card.right, card.y(SIDE_BASELINE), SIDE_SIZE, beside, STEREO_TEXT, "right");
    drawText(card, image, stripHudMarkdown(side.note ?? ""), card.right, card.y(SIDE_NOTE_BASELINE), SIDE_NOTE_SIZE, beside, STEREO_SECONDARY, "right");
  })];
}

/** The main answer on a page after the first: there to say what the page is about. */
function repeatParts(spec: AnswerSurface, card: CardFrame): Plane[] {
  const value = stripHudMarkdown(spec.main.value), note = stripHudMarkdown(spec.main.note ?? "");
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

function choiceParts(labels: readonly string[], selected: number, card: CardFrame): Plane[] {
  const first = CHOICES_MIDDLE - ((labels.length - 1) * CHOICE_STEP) / 2;
  return paintPart({ x: card.left, y: card.y(CHOICES_TOP), width: card.right - card.left, height: card.y(BOTTOM) - card.y(CHOICES_TOP) }, (image) => {
    labels.forEach((label, index) => {
      const baseline = card.y(first + index * CHOICE_STEP), textX = card.left + card.px(CHOICE_TEXT_X);
      if (index === selected) fillDisc(image, card.left + card.px(CHOICE_DOT_X), baseline - card.px(CHOICE_DOT_RISE), card.px(CHOICE_DOT_RADIUS), STEREO_TEXT);
      drawText(card, image, stripHudMarkdown(label), textX, baseline, CHOICE_SIZE, card.right - textX, index === selected ? STEREO_TEXT : STEREO_QUIET);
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
    const first = STOPS_MIDDLE - ((stops - 1) * STOPS_STEP) / 2;
    const stopY = (index: number) => card.y(first + index * STOPS_STEP);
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
let last: { spec: AnswerSurface; frame: string; pages: Page[]; view: string; parts: Plane[] } | null = null;

function laidOut(spec: AnswerSurface, card: CardFrame): Page[] {
  const frame = [card.width, card.height, card.y(TOP), card.y(BOTTOM)].join();
  if (last?.spec !== spec || last.frame !== frame) last = { spec, frame, pages: layoutPages(spec.parts, card), view: "", parts: [] };
  return last.pages;
}

export function answerCardPages(spec: AnswerSurface): number {
  return laidOut(spec, cardFrame()).length;
}

export function answerCardParts(spec: AnswerSurface, view: AnswerCardView): Plane[] {
  const card = cardFrame();
  const pages = laidOut(spec, card);
  const key = JSON.stringify(view);
  if (last!.view === key) return last!.parts;
  const labels = (spec.actions ?? []).map((action) => action.label);
  const page = Math.min(view.page, pages.length - 1);
  const body = view.choice !== null ? choiceParts(labels, view.choice, card)
    : (pages[page] ?? []).flatMap((section) => paintPart(
        { x: card.left, y: card.y(section.top), width: card.right - card.left, height: card.y(section.top + section.height) - card.y(section.top) },
        (image) => section.placed.forEach(({ block, top }) => block.paint(image, top))));
  const parts = [
    ...(page > 0 && view.choice === null ? repeatParts(spec, card) : mainParts(spec, card)),
    ...body,
    ...edgeParts(pages.length, labels.length > 0, view, card),
  ];
  last!.view = key;
  last!.parts = parts;
  return parts;
}
