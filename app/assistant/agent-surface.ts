import { MAX_SURFACE_ACTIONS, parseAnswerBody, salvageAnswer, summarizeAnswer, type AnswerBody } from "./answer-surface";
import { fail, isRecord, MAX_LABEL_CHARS, optionalText, requireArray, requireText, SurfaceError } from "./surface-fields";

/**
 * Agent surfaces: small structured interfaces (an answer, a card, a list, a
 * checklist, a paged briefing, a metrics board) that an agent draws on the glasses instead
 * of a paragraph of text. Hermes sends one as a ```faceclaw-ui fenced JSON
 * block in its reply; the front-desk model and MCP agents send one through the
 * ui.show_surface tool. Either way it passes validateAgentSurface, the fit
 * gate: a payload too large for the display fails with an error the agent
 * can act on, rather than being drawn cut off.
 *
 * NativeScript-free, so the parsing and validation run under plain node.
 */

/** Most body lines a card (or one briefing page) shows. */
export const MAX_CARD_LINES = 8;
export { MAX_SURFACE_ACTIONS };
/** Most points in a sparkline. */
export const MAX_SPARKLINE_POINTS = 48;
/** A sparkline needs at least two points to draw a line. */
export const MIN_SPARKLINE_POINTS = 2;
/** Most rows in a list or checklist. */
export const MAX_LIST_ITEMS = 20;
/** Most pages in a briefing. */
export const MAX_BRIEFING_PAGES = 10;
/** Most tiles on a metrics board. */
export const MAX_METRIC_TILES = 6;
/** Default accidental-tap arming delay on approval cards (ms). */
export const APPROVAL_ARM_DELAY_MS = 500;
/** Upper bound on card arming delay accepted by the validator (ms). */
export const MAX_APPROVAL_ARM_MS = 5_000;
/** Default auto-cancel expiry for approval cards (seconds). */
export const APPROVAL_EXPIRY_SEC = 90;
/** Bounds on card auto-cancel expiry accepted by the validator (seconds). */
export const MIN_APPROVAL_EXPIRY_SEC = 5;
export const MAX_APPROVAL_EXPIRY_SEC = 600;
export { MAX_LABEL_CHARS };
/** Longest body line. */
export const MAX_LINE_CHARS = 240;
/** Longest list-item detail. */
export const MAX_DETAIL_CHARS = 600;
/** Longest summary recorded in the transcript in place of the surface. */
const MAX_SUMMARY_CHARS = 320;
const ELLIPSIS = "…";

/** The id a surface gets when the agent names none. */
export const DEFAULT_SURFACE_ID = "default";
export const DEFAULT_CHECKLIST_SUBMIT_LABEL = "Done";

/** The fence Hermes wraps a surface in: ```faceclaw-ui ... ``` */
export const SURFACE_FENCE_LANG = "faceclaw-ui";
const FENCE = "```";
const SURFACE_FENCE_OPEN = `${FENCE}${SURFACE_FENCE_LANG}`;

export const AGENT_SURFACE_KINDS = ["answer", "card", "list", "checklist", "briefing", "metrics"] as const;
export type AgentSurfaceKind = (typeof AGENT_SURFACE_KINDS)[number];
/** replace: swap out the surface on top; patch: update one in place, keeping the user's place; push: open over it. */
export const AGENT_SURFACE_OPS = ["replace", "patch", "push"] as const;
export type AgentSurfaceOp = (typeof AGENT_SURFACE_OPS)[number];

export type SurfaceAction = { id: string; label: string };
export type SurfaceListItem = { id: string; label: string; detail?: string };
export type SurfaceChecklistItem = { id: string; label: string; checked?: boolean };
export type SurfaceBriefingPage = { heading?: string; lines: string[]; action?: SurfaceAction };
export type SurfaceMetricTile = { label: string; value: string; sub?: string; sparkline?: number[] };

type SurfaceCommon = {
  /** Defaults to DEFAULT_SURFACE_ID once validated. */
  id?: string;
  /** Defaults to "replace" once validated. */
  op?: AgentSurfaceOp;
  title: string;
};

/** One main answer with parts that support it (answer-surface.ts). */
export type AnswerSurface = SurfaceCommon & AnswerBody & { kind: "answer"; actions?: SurfaceAction[] };

export type CardSurface = SurfaceCommon & {
  kind: "card";
  lines: string[];
  actions?: SurfaceAction[];
  sparkline?: number[];
  /** Ignore non-cancel taps for this many ms after the card mounts (accidental-tap guard). */
  armDelayMs?: number;
  /** Auto-cancel this card after this many seconds (never auto-confirms). */
  expiresInSec?: number;
  /** Single-use approval token: once acted on, further taps on this card are ignored. */
  draftId?: string;
  /** Long-press on the card opens voice input to edit the draft. */
  voiceEdit?: boolean;
  /** Who or what a draft is for, and the app it goes out through. */
  to?: string;
  via?: string;
};

/** Identity passed to onExpired / onVoiceEdit callbacks for a timed or editable card. */
export type AgentSurfaceDraftMeta = {
  surfaceId: string;
  title: string;
  draftId?: string;
};
export type ListSurface = SurfaceCommon & { kind: "list"; items: SurfaceListItem[] };
export type ChecklistSurface = SurfaceCommon & {
  kind: "checklist";
  items: SurfaceChecklistItem[];
  submitLabel?: string;
};
export type BriefingSurface = SurfaceCommon & { kind: "briefing"; pages: SurfaceBriefingPage[] };
export type MetricsSurface = SurfaceCommon & {
  kind: "metrics";
  tiles: SurfaceMetricTile[];
  actions?: SurfaceAction[];
};

export type AgentSurfaceSpec = AnswerSurface | CardSurface | ListSurface | ChecklistSurface | BriefingSurface | MetricsSurface;

/** True when `spec` is an approval card carrying explicit arming or single-use draft guards. */
export function isApprovalCardSurface(spec: AgentSurfaceSpec | null | undefined): boolean {
  return Boolean(spec && spec.kind === "card" && (spec.draftId || spec.armDelayMs));
}

/**
 * Who drew a surface, which decides where the user's taps on it go (and for
 * Hermes, which server-side session owns that surface).
 */
export type AgentSurfaceSource = "assistant" | "confirmation" | "hermes" | { kind: "hermes"; sessionId: string };

/** Fallback text shown on the HUD when a faceclaw-ui block fails validation. */
export const SURFACE_INVALID_FALLBACK = "Couldn't display UI.";

/** How many surfaces are open, and the one showing. */
export type AgentSurfaceState = {
  count: number;
  top: { id: string; kind: AgentSurfaceKind; title: string } | null;
};

/** What the user did on a surface, reported back to the agent that drew it. */
export type AgentSurfaceInteraction =
  | { kind: "action"; surfaceId: string; title: string; actionId: string; label: string; approvedDraft?: boolean }
  | { kind: "select"; surfaceId: string; title: string; itemId: string; label: string; index: number }
  | {
      kind: "checklist";
      surfaceId: string;
      title: string;
      checked: Array<{ id: string; label: string }>;
      unchecked: Array<{ id: string; label: string }>;
    };

export type AgentSurfaceValidation = { ok: true; surface: AgentSurfaceSpec } | { ok: false; error: string };

function lines(value: unknown, path: string): string[] {
  return requireArray(value, path, 0, MAX_CARD_LINES, "Shorten it, or use a briefing to page through more")
    .map((line, index) => {
      if (typeof line !== "string") fail(`${path}[${index}] must be a string`);
      const text = (line as string).trim();
      if (text.length > MAX_LINE_CHARS) fail(`${path}[${index}] is ${text.length} characters; at most ${MAX_LINE_CHARS} fit`);
      return text;
    });
}

function sparkline(value: unknown, path: string): number[] | undefined {
  if (value === undefined || value === null) return undefined;
  const points = requireArray(value, path, MIN_SPARKLINE_POINTS, MAX_SPARKLINE_POINTS, "Downsample the series");
  return points.map((point, index) => {
    if (typeof point !== "number" || !Number.isFinite(point)) fail(`${path}[${index}] must be a finite number`);
    return point as number;
  });
}

function action(value: unknown, path: string): SurfaceAction {
  if (!isRecord(value)) fail(`${path} must be an object with id and label`);
  return { id: requireText(value.id, `${path}.id`, MAX_LABEL_CHARS), label: requireText(value.label, `${path}.label`, MAX_LABEL_CHARS) };
}

function actions(value: unknown, path: string): SurfaceAction[] | undefined {
  if (value === undefined || value === null) return undefined;
  const list = requireArray(value, path, 0, MAX_SURFACE_ACTIONS, "Offer fewer choices, or use a list")
    .map((entry, index) => action(entry, `${path}[${index}]`));
  uniqueIds(list, path);
  return list.length ? list : undefined;
}

function uniqueIds(entries: ReadonlyArray<{ id: string }>, path: string): void {
  const seen = new Set<string>();
  for (const entry of entries) {
    if (seen.has(entry.id)) fail(`${path} has a duplicate id "${entry.id}"`);
    seen.add(entry.id);
  }
}

function parseSurface(raw: unknown): AgentSurfaceSpec {
  if (!isRecord(raw)) fail("A surface must be a JSON object");
  const kind = raw.kind;
  if (typeof kind !== "string" || !(AGENT_SURFACE_KINDS as readonly string[]).includes(kind)) {
    fail(`kind must be one of ${AGENT_SURFACE_KINDS.join(", ")}`);
  }
  const op = raw.op ?? "replace";
  if (typeof op !== "string" || !(AGENT_SURFACE_OPS as readonly string[]).includes(op)) {
    fail(`op must be one of ${AGENT_SURFACE_OPS.join(", ")}`);
  }
  const common: SurfaceCommon = {
    id: optionalText(raw.id, "id", MAX_LABEL_CHARS) ?? DEFAULT_SURFACE_ID,
    op: op as AgentSurfaceOp,
    title: requireText(raw.title, "title", MAX_LABEL_CHARS),
  };
  switch (kind as AgentSurfaceKind) {
    case "answer": {
      const answer: AnswerSurface = { ...common, kind: "answer", ...parseAnswerBody(raw) };
      const answerActions = actions(raw.actions, "actions");
      if (answerActions) answer.actions = answerActions;
      return answer;
    }
    case "card": {
      const card: CardSurface = { ...common, kind: "card", lines: lines(raw.lines ?? [], "lines") };
      const cardActions = actions(raw.actions, "actions");
      if (cardActions) card.actions = cardActions;
      const series = sparkline(raw.sparkline, "sparkline");
      if (series) card.sparkline = series;
      if (raw.armDelayMs !== undefined && raw.armDelayMs !== null) {
        if (typeof raw.armDelayMs !== "number" || !Number.isFinite(raw.armDelayMs) || raw.armDelayMs < 0 || raw.armDelayMs > MAX_APPROVAL_ARM_MS) {
          fail(`armDelayMs must be a number between 0 and ${MAX_APPROVAL_ARM_MS}`);
        }
        card.armDelayMs = Math.round(raw.armDelayMs);
      }
      if (raw.expiresInSec !== undefined && raw.expiresInSec !== null) {
        if (typeof raw.expiresInSec !== "number" || !Number.isFinite(raw.expiresInSec) || raw.expiresInSec < MIN_APPROVAL_EXPIRY_SEC || raw.expiresInSec > MAX_APPROVAL_EXPIRY_SEC) {
          fail(`expiresInSec must be a number between ${MIN_APPROVAL_EXPIRY_SEC} and ${MAX_APPROVAL_EXPIRY_SEC}`);
        }
        card.expiresInSec = Math.round(raw.expiresInSec);
      }
      const draftId = optionalText(raw.draftId, "draftId", MAX_LABEL_CHARS);
      if (draftId) card.draftId = draftId;
      if (raw.voiceEdit !== undefined && raw.voiceEdit !== null) {
        if (typeof raw.voiceEdit !== "boolean") fail("voiceEdit must be a boolean");
        if (raw.voiceEdit) card.voiceEdit = true;
      }
      const to = optionalText(raw.to, "to", MAX_LABEL_CHARS);
      if (to) card.to = to;
      const via = optionalText(raw.via, "via", MAX_LABEL_CHARS);
      if (via) card.via = via;
      return card;
    }
    case "list": {
      const items = requireArray(raw.items, "items", 1, MAX_LIST_ITEMS, "Show the best few, or page with op \"push\"")
        .map((entry, index): SurfaceListItem => {
          const path = `items[${index}]`;
          if (!isRecord(entry)) fail(`${path} must be an object with id and label`);
          const item: SurfaceListItem = {
            id: requireText(entry.id, `${path}.id`, MAX_LABEL_CHARS),
            label: requireText(entry.label, `${path}.label`, MAX_LABEL_CHARS),
          };
          const detail = optionalText(entry.detail, `${path}.detail`, MAX_DETAIL_CHARS);
          if (detail) item.detail = detail;
          return item;
        });
      uniqueIds(items, "items");
      return { ...common, kind: "list", items };
    }
    case "checklist": {
      const items = requireArray(raw.items, "items", 1, MAX_LIST_ITEMS, "Split it into several checklists")
        .map((entry, index): SurfaceChecklistItem => {
          const path = `items[${index}]`;
          if (!isRecord(entry)) fail(`${path} must be an object with id and label`);
          if (entry.checked !== undefined && typeof entry.checked !== "boolean") fail(`${path}.checked must be a boolean`);
          return {
            id: requireText(entry.id, `${path}.id`, MAX_LABEL_CHARS),
            label: requireText(entry.label, `${path}.label`, MAX_LABEL_CHARS),
            checked: entry.checked === true,
          };
        });
      uniqueIds(items, "items");
      const checklist: ChecklistSurface = { ...common, kind: "checklist", items };
      const submitLabel = optionalText(raw.submitLabel, "submitLabel", MAX_LABEL_CHARS);
      if (submitLabel) checklist.submitLabel = submitLabel;
      return checklist;
    }
    case "briefing": {
      const pages = requireArray(raw.pages, "pages", 1, MAX_BRIEFING_PAGES, "Summarize into fewer pages")
        .map((entry, index): SurfaceBriefingPage => {
          const path = `pages[${index}]`;
          if (!isRecord(entry)) fail(`${path} must be an object with lines`);
          const page: SurfaceBriefingPage = { lines: lines(entry.lines ?? [], `${path}.lines`) };
          const heading = optionalText(entry.heading, `${path}.heading`, MAX_LABEL_CHARS);
          if (heading) page.heading = heading;
          if (entry.action !== undefined && entry.action !== null) page.action = action(entry.action, `${path}.action`);
          if (!page.heading && !page.lines.length) fail(`${path} needs a heading or lines`);
          return page;
        });
      return { ...common, kind: "briefing", pages };
    }
    case "metrics": {
      const tiles = requireArray(raw.tiles, "tiles", 1, MAX_METRIC_TILES, "Keep the most important metrics")
        .map((entry, index): SurfaceMetricTile => {
          const path = `tiles[${index}]`;
          if (!isRecord(entry)) fail(`${path} must be an object with label and value`);
          const tile: SurfaceMetricTile = {
            label: requireText(entry.label, `${path}.label`, MAX_LABEL_CHARS),
            value: requireText(entry.value, `${path}.value`, MAX_LABEL_CHARS),
          };
          const sub = optionalText(entry.sub, `${path}.sub`, MAX_LABEL_CHARS);
          if (sub) tile.sub = sub;
          const series = sparkline(entry.sparkline, `${path}.sparkline`);
          if (series) tile.sparkline = series;
          return tile;
        });
      const metrics: MetricsSurface = { ...common, kind: "metrics", tiles };
      const metricActions = actions(raw.actions, "actions");
      if (metricActions) metrics.actions = metricActions;
      return metrics;
    }
  }
}

/**
 * Check a surface against the schema and the display's bounds, returning a
 * normalized copy (trimmed text, id and op defaulted) or an error naming what
 * to change.
 */
export function validateAgentSurface(raw: unknown): AgentSurfaceValidation {
  try {
    return { ok: true, surface: parseSurface(raw) };
  } catch (error) {
    if (error instanceof SurfaceError) return { ok: false, error: `Invalid surface: ${error.message}.` };
    throw error;
  }
}

export type ExtractedSurface = {
  /** The text with every faceclaw-ui block (and an unfinished one) removed. */
  displayText: string;
  surface: AgentSurfaceSpec | null;
  /** A faceclaw-ui block has started but not yet closed (the reply is still streaming). */
  pendingFence: boolean;
  /** A complete block that failed to parse or validate. */
  error?: string;
};

export type ExtractSurfaceOptions = {
  /**
   * The text is the whole reply: a block left open at the end is read as if
   * closed there, since a reply that ends inside one can't close it later.
   */
  final?: boolean;
};

/**
 * Pull a ```faceclaw-ui block out of an agent's reply. While the reply
 * streams, an unfinished block (or the start of its fence) is cut from the
 * display text and flagged pendingFence, so raw JSON never reaches the HUD.
 * The first complete block becomes the surface; later ones are dropped.
 */
export function extractAgentSurfaceFromText(text: string, options: ExtractSurfaceOptions = {}): ExtractedSurface {
  let rest = text ?? "";
  const kept: string[] = [];
  let surface: AgentSurfaceSpec | null = null;
  let error: string | undefined;
  let pendingFence = false;

  const take = (body: string) => {
    if (surface || error) return;
    let parsed: unknown;
    try {
      parsed = JSON.parse(body);
    } catch {
      error = "Invalid surface: the faceclaw-ui block is not valid JSON.";
      return;
    }
    let result = validateAgentSurface(parsed);
    if ("error" in result) {
      // The reply is over: what can be drawn of it is better than nothing.
      const saved = salvageAnswer(parsed);
      const second = saved && validateAgentSurface(saved);
      if (second?.ok) result = second;
    }
    if ("error" in result) error = result.error;
    else surface = result.surface;
  };

  for (;;) {
    const open = rest.indexOf(SURFACE_FENCE_OPEN);
    if (open < 0) {
      const partial = partialFenceStart(rest);
      if (partial >= 0 && !options.final) {
        kept.push(rest.slice(0, partial));
        pendingFence = true;
      } else {
        kept.push(rest);
      }
      break;
    }
    kept.push(rest.slice(0, open));
    const newline = rest.indexOf("\n", open);
    const bodyStart = newline < 0 ? rest.length : newline + 1;
    const close = findClosingFence(rest, bodyStart);
    if (close < 0) {
      if (options.final) take(rest.slice(bodyStart));
      else pendingFence = true;
      break;
    }
    take(rest.slice(bodyStart, close));
    rest = rest.slice(close + FENCE.length);
  }

  const joined = kept.join("");
  // Text with no block passes through untouched (streamed whitespace included).
  const displayText = joined === text ? joined : joined.replace(/\n{3,}/g, "\n\n").trim();
  const extracted: ExtractedSurface = { displayText, surface, pendingFence };
  if (error) extracted.error = error;
  return extracted;
}

/**
 * Find the closing ``` fence starting at `from`. Prefer a fence at the start
 * of a line so triple backticks inside a JSON string value don't close early.
 */
function findClosingFence(text: string, from: number): number {
  let cursor = from;
  while (cursor < text.length) {
    const idx = text.indexOf(FENCE, cursor);
    if (idx < 0) return -1;
    const atLineStart = idx === from || text[idx - 1] === "\n" || text[idx - 1] === "\r";
    const after = idx + FENCE.length;
    const atLineEnd = after >= text.length || text[after] === "\n" || text[after] === "\r" || text[after] === " ";
    if (atLineStart && atLineEnd) return idx;
    cursor = after;
  }
  return text.indexOf(FENCE, from);
}

/** Where a trailing fragment that could still grow into the fence opener starts, or -1. */
function partialFenceStart(text: string): number {
  const match = /`{1,3}[a-z-]*$/.exec(text);
  return match && SURFACE_FENCE_OPEN.startsWith(match[0]) ? match.index : -1;
}

/** A plain-text stand-in for a surface: for the transcript, history and ambient cards. */
export function summarizeAgentSurface(surface: AgentSurfaceSpec): string {
  let body: string;
  switch (surface.kind) {
    case "answer":
      body = summarizeAnswer(surface) + optionsSuffix(surface.actions);
      break;
    case "card":
      body = surface.lines.join("; ") + optionsSuffix(surface.actions);
      break;
    case "list":
      body = surface.items.map((item, index) => `${index + 1}. ${item.label}`).join(", ");
      break;
    case "checklist":
      body = surface.items.map((item) => `${item.checked ? "[x]" : "[ ]"} ${item.label}`).join(", ");
      break;
    case "briefing":
      body = surface.pages.map((page) => page.heading ?? page.lines[0] ?? "").filter(Boolean).join("; ");
      break;
    case "metrics":
      body = surface.tiles.map((tile) => `${tile.label} ${tile.value}`).join(", ") + optionsSuffix(surface.actions);
      break;
  }
  const summary = body ? `${surface.title}: ${body}` : surface.title;
  return summary.length > MAX_SUMMARY_CHARS ? summary.slice(0, MAX_SUMMARY_CHARS - ELLIPSIS.length) + ELLIPSIS : summary;
}

function optionsSuffix(list: readonly SurfaceAction[] | undefined): string {
  return list?.length ? ` (options: ${list.map((entry) => entry.label).join(", ")})` : "";
}

/** The reply as it is recorded: what was shown as text, then the surface's summary. */
export function surfaceTranscriptText(displayText: string, surface: AgentSurfaceSpec | null): string {
  if (!surface) return displayText;
  return [displayText.trim(), summarizeAgentSurface(surface)].filter(Boolean).join("\n\n");
}

/** The status shown while a reply's faceclaw-ui block streams in. */
export const SURFACE_DRAWING_ACTIVITY = "Drawing UI...";

export type SurfaceReply = {
  /** The reply as shown: the text around the block (or a brief fallback on invalid UI). */
  displayText: string;
  surface: AgentSurfaceSpec | null;
  /** The reply as recorded: displayText plus the surface's summary or validation error (never raw JSON). */
  recordText: string;
  /** Validation or parse error when a faceclaw-ui block was invalid. */
  error?: string;
};

/**
 * Follows one streamed agent reply, keeping its faceclaw-ui block off the
 * display while it streams and parsing it at the end.
 */
export class SurfaceStreamFilter {
  private drawing = false;
  private shown = "";

  /**
   * Pass the reply so far on to `sink` as display text (after `prefix`),
   * skipping updates that change nothing shown, and reporting
   * SURFACE_DRAWING_ACTIVITY once when a block starts.
   */
  relay(
    textSoFar: string,
    sink: { onTextDelta: (delta: string, textSoFar: string) => void; onToolActivity: (label: string) => void },
    prefix = "",
  ): void {
    const extracted = extractAgentSurfaceFromText(textSoFar);
    const displayText = extracted.displayText;
    if (displayText !== this.shown) {
      const delta = displayText.startsWith(this.shown) ? displayText.slice(this.shown.length) : "";
      this.shown = displayText;
      sink.onTextDelta(delta, prefix + displayText);
    }
    if (extracted.pendingFence && !this.drawing) {
      this.drawing = true;
      sink.onToolActivity(SURFACE_DRAWING_ACTIVITY);
    }
  }

  /** The finished reply. */
  finish(text: string): SurfaceReply {
    return surfaceReply(text);
  }
}

/** Split a finished reply into what is shown, its surface, and what is recorded. */
export function surfaceReply(text: string): SurfaceReply {
  const extracted = extractAgentSurfaceFromText(text, { final: true });
  if (extracted.error && !extracted.surface) {
    const displayText = extracted.displayText || SURFACE_INVALID_FALLBACK;
    const note = `[UI error: ${extracted.error}]`;
    const recordText = [extracted.displayText.trim(), note].filter(Boolean).join("\n\n");
    return { displayText, surface: null, recordText, error: extracted.error };
  }
  return {
    displayText: extracted.displayText,
    surface: extracted.surface,
    recordText: surfaceTranscriptText(extracted.displayText, extracted.surface),
  };
}

/** Opens every message that reports what the wearer did on a surface. HERMES_SURFACE_PROMPT (prompts.ts) names it to Hermes. */
export const SURFACE_MESSAGE_MARK = "[Glasses UI]";

/** The message sent back to the agent when the user edits a draft by voice. */
export function formatSurfaceEdit(title: string, draftId: string | undefined, edit: string): string {
  return `${SURFACE_MESSAGE_MARK} Edit draft "${title}"${draftId ? ` (draft ${draftId})` : ""}: ${edit}`;
}

/** What the wearer asks over a step of some instructions, with which step that is. */
export function formatStepQuestion(step: { index: number; count: number; label: string }, question: string): string {
  return `${SURFACE_MESSAGE_MARK} On step ${step.index + 1} of ${step.count}, ${JSON.stringify(step.label)}: ${question}`;
}

/** What formatStepQuestion puts before a question, on each line, as several queued together are one message. */
const STEP_CONTEXT = new RegExp(`^${SURFACE_MESSAGE_MARK.replace(/[[\]]/g, "\\$&")} On step \\d+ of \\d+, "(?:[^"\\\\]|\\\\.)*": `, "gm");

/** The wearer's own words, without the step they were said over. */
export function withoutStepContext(text: string): string {
  return text.replace(STEP_CONTEXT, "");
}

/** What was asked, as the wearer reads it: a message about a surface becomes the choice and the surface it was made on. */
export function requestInWords(text: string): string {
  const question = withoutStepContext(text);
  if (question !== text || !text.startsWith(SURFACE_MESSAGE_MARK)) return question;
  const message = text.slice(SURFACE_MESSAGE_MARK.length).trim();
  const edit = /^Edit draft "(.*?)"(?: \(draft [^)]*\))?: ([\s\S]*)$/.exec(message);
  if (edit) return `${edit[1]}: ${edit[2]}`;
  const title = / on "(.*?)" \(surface /.exec(message)?.[1];
  if (!title) return message;
  const choice = /^The user (?:chose|selected item \d+,) "(.*?)" \(/.exec(message)?.[1];
  return choice ? `${choice}: ${title}` : title;
}

/** The message sent back to the agent when the user acts on its surface. */
export function formatSurfaceInteraction(event: AgentSurfaceInteraction): string {
  const on = `on "${event.title}" (surface ${event.surfaceId})`;
  switch (event.kind) {
    case "action":
      return `${SURFACE_MESSAGE_MARK} The user chose "${event.label}" (action ${event.actionId}) ${on}.`;
    case "select":
      return `${SURFACE_MESSAGE_MARK} The user selected item ${event.index + 1}, "${event.label}" (id ${event.itemId}), ${on}.`;
    case "checklist": {
      const names = (items: ReadonlyArray<{ id: string; label: string }>) =>
        items.length ? items.map((item) => `"${item.label}" (${item.id})`).join(", ") : "none";
      return `${SURFACE_MESSAGE_MARK} The user submitted the checklist ${on}. Checked: ${names(event.checked)}. Unchecked: ${names(event.unchecked)}.`;
    }
  }
}
