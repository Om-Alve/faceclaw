/**
 * The "answer" surface: a question's answer as one main thing to read, with
 * parts under it that support it. The agent says what the parts are; the
 * phone sums, measures and lays them out (ui/shell/stereo/answer-card.ts).
 * The design is design/hermes-cards (Composed cards).
 *
 * NativeScript-free, like agent-surface.ts, which it is a kind of.
 */
import { fail, isRecord, MAX_LABEL_CHARS, optionalText, requireArray, requireText, SurfaceError, type Raw } from "./surface-fields";

/** Most action buttons on an answer, card or metrics board. */
export const MAX_SURFACE_ACTIONS = 4;
/** Most parts under the main answer, over all pages. */
export const MAX_ANSWER_PARTS = 6;
export const MAX_ANSWER_FACTS = 8;
export const MAX_ANSWER_ROWS = 12;
/** Most amounts a meter is divided into. */
export const MAX_METER_ITEMS = 4;
/** Most steps something goes through. */
export const MAX_ANSWER_STEPS = 8;
/** Most amounts a main answer adds up. */
const MAX_SUM_TERMS = 40;
const MAX_UNIT_CHARS = 8;

export const ANSWER_PART_TYPES = ["facts", "rows", "journey", "meter", "steps"] as const;
export type AnswerPartType = (typeof ANSWER_PART_TYPES)[number];
export const JOURNEY_MODES = ["plane", "train", "bus", "car", "walk"] as const;
export type JourneyMode = (typeof JOURNEY_MODES)[number];

export type AnswerFact = { label: string; value: string };
export type AnswerRow = { label: string; note?: string; value?: string; /** Before the label, such as a time. */ lead?: string };
export type JourneyEnd = { place: string; time?: string };
export type MeterItem = { label: string; amount: number };

export type FactsPart = { type: "facts"; items: AnswerFact[] };
export type RowsPart = { type: "rows"; items: AnswerRow[] };
export type JourneyPart = { type: "journey"; from: JourneyEnd; to: JourneyEnd; by?: JourneyMode };
export type MeterPart = {
  type: "meter";
  items: MeterItem[];
  /** What the amounts count towards, such as a budget or a limit. */
  of?: number;
  ofLabel?: string;
  unit?: string;
};
export type StepsPart = {
  type: "steps";
  items: string[];
  /** How many of them are behind it. The one after them is where it is now. */
  done: number;
  /** It stopped at the step it is at. */
  failed?: true;
};
export type AnswerPart = FactsPart | RowsPart | JourneyPart | MeterPart | StepsPart;

/** Something to read large, and what goes with it. */
export type AnswerMain = { value: string; note?: string };

export type AnswerBody = { main: AnswerMain; side?: AnswerMain; parts: AnswerPart[] };

/** Currency signs, which go before the amount; any other unit goes after it. */
const CURRENCY_SIGN = /^[$€£¥₹₩₽₺₫฿₪₴₦₱₲₵₡₭₮₸₼₾]$/;
const RUPEE_SIGN = "₹";
const DECIMALS = 2;
const GROUP_DIGITS = 3;
/** Rupees are grouped by two digits above the thousands. */
const LAKH_GROUP_DIGITS = 2;

function groupDigits(digits: string, upperGroup: number): string {
  if (digits.length <= GROUP_DIGITS) return digits;
  const groups = [digits.slice(-GROUP_DIGITS)];
  for (let end = digits.length - GROUP_DIGITS; end > 0; end -= upperGroup) groups.unshift(digits.slice(Math.max(0, end - upperGroup), end));
  return groups.join(",");
}

/** An amount in words the wearer reads: 9800 and "₹" are "₹9,800", 12 and "km" are "12 km". */
export function formatAmount(amount: number, unit = ""): string {
  const scale = 10 ** DECIMALS;
  const rounded = Math.round(Math.abs(amount) * scale) / scale;
  const [whole = "0", fraction = ""] = (Number.isInteger(rounded) ? String(rounded) : rounded.toFixed(DECIMALS)).split(".");
  const number = groupDigits(whole, unit === RUPEE_SIGN ? LAKH_GROUP_DIGITS : GROUP_DIGITS) + (fraction && `.${fraction}`);
  const sign = amount < 0 ? "-" : "";
  if (CURRENCY_SIGN.test(unit)) return sign + unit + number;
  if (unit === "%") return `${sign}${number}%`;
  return unit ? `${sign}${number} ${unit}` : sign + number;
}

function finiteNumber(value: unknown, path: string): number {
  if (typeof value !== "number" || !Number.isFinite(value)) fail(`${path} must be a plain number, with its unit in "unit"`);
  return value as number;
}

function readable(value: unknown, path: string): AnswerMain {
  if (!isRecord(value)) fail(`${path} must be an object with value and optional note`);
  const unit = optionalText(value.unit, `${path}.unit`, MAX_UNIT_CHARS);
  const terms = value.sum === undefined || value.sum === null ? null
    : requireArray(value.sum, `${path}.sum`, 1, MAX_SUM_TERMS, "Add some of them together first").map((term, index) => finiteNumber(term, `${path}.sum[${index}]`));
  const read: AnswerMain = {
    value: terms ? formatAmount(terms.reduce((total, term) => total + term, 0), unit) : requireText(value.value, `${path}.value`, MAX_LABEL_CHARS),
  };
  const note = optionalText(value.note, `${path}.note`, MAX_LABEL_CHARS);
  if (note) read.note = note;
  return read;
}

function journeyEnd(value: unknown, path: string): JourneyEnd {
  if (!isRecord(value)) fail(`${path} must be an object with place and optional time`);
  const end: JourneyEnd = { place: requireText(value.place, `${path}.place`, MAX_LABEL_CHARS) };
  const time = optionalText(value.time, `${path}.time`, MAX_LABEL_CHARS);
  if (time) end.time = time;
  return end;
}

function parsePart(value: unknown, path: string): AnswerPart {
  if (!isRecord(value)) fail(`${path} must be an object with a type`);
  switch (value.type as AnswerPartType) {
    case "facts":
      return { type: "facts", items: requireArray(value.items, `${path}.items`, 1, MAX_ANSWER_FACTS, "Keep the ones that matter")
        .map((entry, index) => {
          const at = `${path}.items[${index}]`;
          if (!isRecord(entry)) fail(`${at} must be an object with label and value`);
          return { label: requireText(entry.label, `${at}.label`, MAX_LABEL_CHARS), value: requireText(entry.value, `${at}.value`, MAX_LABEL_CHARS) };
        }) };
    case "rows":
      return { type: "rows", items: requireArray(value.items, `${path}.items`, 1, MAX_ANSWER_ROWS, "Keep the ones that matter")
        .map((entry, index) => {
          const at = `${path}.items[${index}]`;
          if (!isRecord(entry)) fail(`${at} must be an object with label`);
          const row: AnswerRow = { label: requireText(entry.label, `${at}.label`, MAX_LABEL_CHARS) };
          for (const field of ["note", "value", "lead"] as const) {
            const text = optionalText(entry[field], `${at}.${field}`, MAX_LABEL_CHARS);
            if (text) row[field] = text;
          }
          return row;
        }) };
    case "journey": {
      const journey: JourneyPart = { type: "journey", from: journeyEnd(value.from, `${path}.from`), to: journeyEnd(value.to, `${path}.to`) };
      // An unknown way to travel only costs the symbol.
      if ((JOURNEY_MODES as readonly unknown[]).includes(value.by)) journey.by = value.by as JourneyMode;
      return journey;
    }
    case "meter": {
      const items = requireArray(value.items, `${path}.items`, 1, MAX_METER_ITEMS, "Add the smallest ones together")
        .map((entry, index): MeterItem => {
          const at = `${path}.items[${index}]`;
          if (!isRecord(entry)) fail(`${at} must be an object with label and amount`);
          const item = { label: requireText(entry.label, `${at}.label`, MAX_LABEL_CHARS), amount: finiteNumber(entry.amount, `${at}.amount`) };
          if (item.amount < 0) fail(`${at}.amount must not be negative`);
          return item;
        });
      const meter: MeterPart = { type: "meter", items };
      if (value.of !== undefined && value.of !== null) {
        meter.of = finiteNumber(value.of, `${path}.of`);
        if (meter.of <= 0) fail(`${path}.of must be more than 0`);
      }
      if (!meter.of && !items.some((item) => item.amount > 0)) fail(`${path} needs an amount above 0, or "of"`);
      const ofLabel = optionalText(value.ofLabel, `${path}.ofLabel`, MAX_LABEL_CHARS);
      if (ofLabel) meter.ofLabel = ofLabel;
      const unit = optionalText(value.unit, `${path}.unit`, MAX_UNIT_CHARS);
      if (unit) meter.unit = unit;
      return meter;
    }
    case "steps": {
      const items = requireArray(value.items, `${path}.items`, 1, MAX_ANSWER_STEPS, "Leave out the small ones")
        .map((entry, index) => requireText(isRecord(entry) ? entry.label : entry, `${path}.items[${index}]`, MAX_LABEL_CHARS));
      const done = finiteNumber(value.done ?? 0, `${path}.done`);
      if (!Number.isInteger(done) || done < 0) fail(`${path}.done must be how many steps are finished`);
      const steps: StepsPart = { type: "steps", items, done: Math.min(done, items.length) };
      if (value.failed === true && steps.done < items.length) steps.failed = true;
      return steps;
    }
    default:
      return fail(`${path}.type must be one of ${ANSWER_PART_TYPES.join(", ")}`);
  }
}

/** The answer's own fields of a surface; the title, id, op and actions are every surface's (agent-surface.ts). */
export function parseAnswerBody(raw: Raw): AnswerBody {
  const body: AnswerBody = {
    main: readable(raw.main, "main"),
    parts: requireArray(raw.parts ?? [], "parts", 0, MAX_ANSWER_PARTS, "Keep the ones that support the answer")
      .map((part, index) => parsePart(part, `parts[${index}]`)),
  };
  if (raw.side !== undefined && raw.side !== null) body.side = readable(raw.side, "side");
  return body;
}

const MOST_ITEMS: Partial<Record<string, number>> = { facts: MAX_ANSWER_FACTS, rows: MAX_ANSWER_ROWS, meter: MAX_METER_ITEMS, steps: MAX_ANSWER_STEPS };

/** `value` with every text in it short enough to be taken. */
function clipTexts(value: unknown): unknown {
  if (typeof value === "string") return value.length > MAX_LABEL_CHARS ? `${value.slice(0, MAX_LABEL_CHARS - 1).trimEnd()}…` : value;
  if (Array.isArray(value)) return value.map(clipTexts);
  return isRecord(value) ? Object.fromEntries(Object.entries(value).map(([key, entry]) => [key, clipTexts(entry)])) : value;
}

function isSound(read: () => unknown): boolean {
  try {
    read();
    return true;
  } catch (error) {
    if (error instanceof SurfaceError) return false;
    throw error;
  }
}

/**
 * What is left of an answer that failed, cut to size and without the pieces
 * that are wrong, or null when there is nothing to save. An agent can't
 * correct a reply it has already sent, so the wearer gets what can be drawn.
 */
export function salvageAnswer(sent: unknown): Raw | null {
  const raw = clipTexts(sent);
  if (!isRecord(raw) || raw.kind !== "answer" || !isSound(() => readable(raw.main, "main"))) return null;
  const saved: Raw = { ...raw };
  if (!isSound(() => requireText(raw.title, "title", MAX_LABEL_CHARS))) saved.title = readable(raw.main, "main").value;
  if (!isSound(() => readable(raw.side, "side"))) delete saved.side;
  saved.parts = (Array.isArray(raw.parts) ? raw.parts : [])
    .map((part: unknown) => isRecord(part) && Array.isArray(part.items) ? { ...part, items: part.items.slice(0, MOST_ITEMS[String(part.type)]) } : part)
    .filter((part) => isSound(() => parsePart(part, "part")))
    .slice(0, MAX_ANSWER_PARTS);
  // A choice without an id is known by what it says.
  const choices = new Map((Array.isArray(raw.actions) ? raw.actions : [])
    .filter((choice): choice is Raw => isRecord(choice) && isSound(() => requireText(choice.label, "label", MAX_LABEL_CHARS)))
    .map((choice) => [choice.id ?? choice.label, { id: choice.id ?? choice.label, label: choice.label }]));
  saved.actions = [...choices.values()].slice(0, MAX_SURFACE_ACTIONS);
  return saved;
}

function summarizePart(part: AnswerPart): string {
  switch (part.type) {
    case "facts":
      return part.items.map((fact) => `${fact.label} ${fact.value}`).join(", ");
    case "rows":
      return part.items.map((row) => [row.lead, row.label, row.value, row.note && `(${row.note})`].filter(Boolean).join(" ")).join(", ");
    case "journey":
      return [part.from, part.to].map((end) => [end.place, end.time].filter(Boolean).join(" ")).join(" to ");
    case "meter": {
      const amounts = part.items.map((item) => `${item.label} ${formatAmount(item.amount, part.unit)}`).join(", ");
      return part.of ? `${amounts} of ${formatAmount(part.of, part.unit)}` : amounts;
    }
    case "steps":
      return part.items.map((step, index) => `${step} (${index < part.done ? "done" : index > part.done ? "to come" : part.failed ? "failed" : "now"})`).join(", ");
  }
}

/** The answer as text, the main thing first. */
export function summarizeAnswer({ main, side, parts }: AnswerBody): string {
  const readables = [main, side].filter((read): read is AnswerMain => !!read).map((read) => [read.value, read.note].filter(Boolean).join(", "));
  return [...readables, ...parts.map(summarizePart)].join("; ");
}
