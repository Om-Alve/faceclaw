import { approvalDeadline } from "../../assistant/background-tasks";
import { stripHudMarkdown, paginateHudLines } from "../../assistant/hud-text";
import type { GrayImage, UiFont } from "../../graphics/image";
import type { Plane } from "../../graphics/plane";
import { truncateText, wrapText } from "../../graphics/textwrap";
import { getDefaultSmallFont } from "../../graphics/ui-fonts";
import {
  APPROVAL_ARM_DELAY_MS,
  DEFAULT_CHECKLIST_SUBMIT_LABEL,
  DEFAULT_SURFACE_ID,
  isApprovalCardSurface,
  type AgentSurfaceDraftMeta,
  type CardSurface,
  type AgentSurfaceInteraction,
  type AgentSurfaceSource,
  type AgentSurfaceSpec,
  type AgentSurfaceState,
  type SurfaceAction,
  type SurfaceBriefingPage,
} from "../../assistant/agent-surface";
import { GESTURE_CLICK, GESTURE_DOUBLE_CLICK, GESTURE_LONG_PRESS, GESTURE_SCROLL, gestureHints, type InputEvent } from "../gestures";
import { stereoInterface } from "../interface-style";
import type { Layer, LayerActions, LayerContext } from "../layers";
import { Menu, type MenuDrawArgs } from "../menu-core";
import { LIST_ROW_TEXT_INSET, lineStep, listRowHeight } from "../metrics";
import { minWindowHeight, minWindowTop, screenWidth, SHELL_OPAQUE_BLACK } from "./geometry";
import { answerCardIsWhole, answerCardPages, answerCardParts, instructionAt, instructionPage, type CardContent } from "./stereo/answer-card";
import { composeParts } from "./stereo/stereo-parts";

/**
 * The agent surface overlay: draws the structured surfaces an agent sends
 * (agent-surface.ts) in a solid box inside the shell's window band, and
 * reports what the user does on them. Surfaces stack: "push" opens one over
 * another and double-click steps back to it; "patch" updates one in place,
 * keeping the user's selection, ticks and page. An answer, and a draft an
 * agent asks to approve, has the view to itself in either interface, drawn by
 * stereo/answer-card.ts.
 */

const BOX_MARGIN_X = 24;
const BOX_MARGIN_Y = 8;
const PAD_X = 14;
const PAD_Y = 8;
const HEADER_GAP = 6;
const SECTION_GAP = 6;
const ROW_GAP = 2;
const HIGHLIGHT_RADIUS = 6;
/** The list's share of the box width when it has a detail pane. */
const SPLIT_LIST_FRACTION = 0.48;
const SPLIT_GAP = 8;
const SPARKLINE_HEIGHT = 32;
const TILE_GAP = 6;
const TILE_PAD = 6;
const TILE_COLUMNS = 2;
const MARKER_SIZE = 3;
/** Card body: at most this share of the space under the header goes to the action menu. */
const ACTION_MENU_MAX_SHARE = 0.5;
const CHECKED_PREFIX = "[x] ";
const UNCHECKED_PREFIX = "[ ] ";

const BORDER_VALUE = 90;
const TITLE_VALUE = 220;
const TEXT_VALUE = 235;
const DIM_VALUE = 130;
const HINT_VALUE = 100;
const DIVIDER_VALUE = 60;
const TILE_BORDER_VALUE = 50;
const METRIC_VALUE = 255;
const SPARK_VALUE = 200;
const AXIS_VALUE = 40;
const ROW_VALUE = 200;
const ROW_SELECTED_VALUE = 255;
const ROW_SUBMIT_VALUE = 220;

/** How often an expiring approval card refreshes its countdown (ms). */
const EXPIRY_TICK_MS = 1_000;
const MS_PER_SECOND = 1_000;
const ARM_TIMER_SLACK_MS = 5;
const ARMING_LABEL = "Arming…";
const CANCEL_ACTION_RE = /(?:^|:)cancel$/i;

/** What a draft offers besides the agent's actions: leaving it for later, which is where the ring starts, and changing it. */
const LATER_LABEL = "Not yet";
const CHANGE_WORDS_LABEL = "Change the words";
const CHANGE_LABEL = "Change it";
/** What a draft's Cancel reads as beside "Not yet". The agent is still sent its own label. */
const DISCARD_LABEL = "Discard";
const NOT_SENT = "not sent yet";
/** Of a draft that isn't words for someone, such as a booking. */
const NOT_DONE = "Not done yet";
const TIME_LEFT_NOTE = "left";
/** From here on the time left is given in minutes. */
const MINUTES_FROM_SECONDS = 120;
const SECONDS_PER_MINUTE = 60;

type SurfaceRow = {
  kind: "item" | "action" | "submit" | "later" | "change";
  id: string;
  label: string;
  /** What the wearer reads, where that isn't the label. */
  says?: string;
};

type SurfaceStackEntry = {
  spec: AgentSurfaceSpec;
  source: AgentSurfaceSource;
  /** Items, actions, or checklist rows; null where the surface has none (a briefing, a card without actions). */
  menu: Menu<SurfaceRow> | null;
  /** Checklist ticks by item id, as the user has left them. */
  checked: Map<string, boolean>;
  pageIndex: number;
  /** What an answer or a draft says, for stereo/answer-card.ts; null for what is drawn here. */
  content: CardContent | null;
  /** An answer's choices show, in place of its pages. */
  choosing: boolean;
  /** When what it now says came into view, from which armDelayMs counts. */
  shownAtMs: number;
  /** Wall timestamp when this card auto-cancels, or null when untimed. */
  expiresAtMs: number | null;
  /** Single-use draftId already consumed; ignore duplicate taps. */
  consumedDraft: boolean;
};

export type AgentSurfaceLayerCallbacks = {
  /** The user acted on a surface; `source` is who drew it. */
  onInteract: (event: AgentSurfaceInteraction, source: AgentSurfaceSource) => boolean | void;
  /** A timed card's auto-cancel countdown reached zero (never auto-confirms). */
  onExpired?: (meta: AgentSurfaceDraftMeta, source: AgentSurfaceSource) => void;
  /** The user long-pressed a voice-editable approval card to revise the draft. */
  onVoiceEdit?: (meta: AgentSurfaceDraftMeta, source: AgentSurfaceSource) => void;
  /** Whether an answer to an approval card can be sent now. When not, it says why, and the card stays as it is. */
  canAnswer?: () => boolean;
  /** A guarded draft was used, replaced or expired and must not be reopened from Activity. */
  onRetire?: (surface: AgentSurfaceSpec) => void;
  /** Whether the agent is still working on something asked about a surface it drew. */
  isWorking?: (source: AgentSurfaceSource) => boolean;
  /** The last surface closed; the owner removes the layer. */
  onClose: () => void;
  /** The layer left the stack by any path. */
  onRemoved?: () => void;
  /** Injectable clock for deterministic arming/expiry tests. */
  now?: () => number;
};

type CardLayout = { pages: string[][]; spark: boolean };
type PageLayout = { totalPages: number; card?: CardLayout; briefing?: SurfaceBriefingPage[] };

type Rect = { x: number; y: number; width: number; height: number };

function surfaceId(spec: AgentSurfaceSpec): string {
  return spec.id ?? DEFAULT_SURFACE_ID;
}

/** How long after it comes into view a card ignores taps other than Cancel: always a moment for an approval. */
function armDelayOf(spec: AgentSurfaceSpec): number {
  return spec.kind === "card" && isApprovalCardSurface(spec) ? Math.max(APPROVAL_ARM_DELAY_MS, spec.armDelayMs ?? 0) : 0;
}

function isCancel(row: SurfaceRow): boolean {
  return CANCEL_ACTION_RE.test(row.id) || /^cancel$/i.test(stripHudMarkdown(row.label).trim());
}

/** A draft an agent asks to approve. Faceclaw's own question whether to ask the agent at all is none. */
function draftOf(spec: AgentSurfaceSpec, source: AgentSurfaceSource): CardSurface | null {
  return spec.kind === "card" && isApprovalCardSurface(spec) && source !== "confirmation" && spec.actions?.length ? spec : null;
}

/** A draft's rows: not yet, what the agent offers, changing it, and throwing it away last. */
function draftRows(spec: CardSurface, editable: boolean): SurfaceRow[] {
  const rows = (spec.actions ?? []).map((action): SurfaceRow => ({ kind: "action", id: action.id, label: action.label }));
  return [
    { kind: "later", id: "", label: LATER_LABEL },
    ...rows.filter((row) => !isCancel(row)),
    ...(editable && spec.voiceEdit ? [{ kind: "change", id: "", label: spec.via ? CHANGE_WORDS_LABEL : CHANGE_LABEL } as const] : []),
    ...rows.filter(isCancel).map((row) => ({ ...row, says: DISCARD_LABEL })),
  ];
}

function contentFor(spec: AgentSurfaceSpec, source: AgentSurfaceSource, rows: readonly SurfaceRow[]): CardContent | null {
  const choices = rows.map((row) => row.says ?? row.label);
  if (spec.kind === "answer") return { main: spec.main, side: spec.side, parts: spec.parts, choices };
  const draft = draftOf(spec, source);
  if (!draft) return null;
  return {
    main: { value: draft.to ?? draft.title, note: draft.via ? `${draft.via}, ${NOT_SENT}` : NOT_DONE },
    parts: draft.lines.length ? [{ type: "text", lines: draft.lines }] : [],
    choices,
  };
}

function timeLeft(seconds: number): string {
  return seconds < MINUTES_FROM_SECONDS ? `${seconds}s` : `${Math.floor(seconds / SECONDS_PER_MINUTE)} min`;
}

function rowsFor(spec: AgentSurfaceSpec, source: AgentSurfaceSource, editable: boolean): SurfaceRow[] {
  const draft = draftOf(spec, source);
  if (draft) return draftRows(draft, editable);
  const actionRows = (actions: readonly SurfaceAction[] | undefined): SurfaceRow[] =>
    (actions ?? []).map((action) => ({ kind: "action", id: action.id, label: action.label }));
  switch (spec.kind) {
    case "answer":
    case "card":
    case "metrics":
      return actionRows(spec.actions);
    case "list":
      return spec.items.map((item) => ({ kind: "item", id: item.id, label: item.label }));
    case "checklist":
      return [
        ...spec.items.map((item): SurfaceRow => ({ kind: "item", id: item.id, label: item.label })),
        { kind: "submit", id: "", label: spec.submitLabel ?? DEFAULT_CHECKLIST_SUBMIT_LABEL },
      ];
    case "briefing":
      return [];
  }
}

export class AgentSurfaceLayer implements Layer {
  readonly acceptsDirectional = true;
  private readonly entries: SurfaceStackEntry[] = [];
  private expiryTicker: ReturnType<typeof setInterval> | null = null;
  private armTimer: ReturnType<typeof setTimeout> | null = null;
  /** The entry that was on top at the last change. */
  private lastTop: SurfaceStackEntry | null = null;
  /** The entry showing, or the last that was. */
  private lastShown: SurfaceStackEntry | null = null;
  private readonly now: () => number;

  constructor(
    private readonly actions: Pick<LayerActions, "requestRender">,
    private readonly callbacks: AgentSurfaceLayerCallbacks,
  ) {
    this.now = callbacks.now ?? (() => Date.now());
  }

  /**
   * Show a validated surface according to its op.
   * For `patch`, returns false if no open surface matches `spec.id` (callers
   * such as `ui.show_surface` can report that error; inline callers can fall
   * back to pushing without clobbering an unrelated surface).
   */
  apply(spec: AgentSurfaceSpec, source: AgentSurfaceSource = "assistant", options: { strictPatch?: boolean } = {}): boolean {
    const op = spec.op ?? "replace";
    const patched = op === "patch" ? this.findEntry(surfaceId(spec)) : null;
    if (op === "patch") {
      if (patched) {
        this.patchEntry(patched, spec, source);
      } else if (options.strictPatch) {
        return false;
      } else {
        this.entries.push(this.makeEntry(spec, source));
      }
    } else if (op === "push") {
      this.entries.push(this.makeEntry(spec, source));
    } else if (this.entries.length) {
      const top = this.entries[this.entries.length - 1]!;
      const unanswered = isApprovalCardSurface(top.spec) && !top.consumedDraft;
      // Two surfaces left unnamed are not one and the same.
      const same = surfaceId(top.spec) === surfaceId(spec) && (top.spec.kind !== "answer" || surfaceId(spec) !== DEFAULT_SURFACE_ID);
      if ((unanswered || top.spec.kind === "answer") && !same) {
        // An approval still waits for its answer, and an answer is what the
        // next one was asked about: the new surface goes over it.
        this.entries.push(this.makeEntry(spec, source));
      } else {
        this.entries[this.entries.length - 1] = this.makeEntry(spec, source);
        if (unanswered && top.spec !== spec) this.callbacks.onRetire?.(top.spec);
      }
    } else {
      this.entries.push(this.makeEntry(spec, source));
    }
    this.syncTimers();
    this.actions.requestRender();
    return true;
  }

  /** Advance expiry checks immediately (used by the 1s ticker and deterministic tests). */
  checkExpiry(): boolean {
    const currentMs = this.now();
    const expired: SurfaceStackEntry[] = [];
    for (let index = this.entries.length - 1; index >= 0; index--) {
      const entry = this.entries[index]!;
      if (entry.expiresAtMs !== null && currentMs >= entry.expiresAtMs) {
        this.entries.splice(index, 1);
        expired.push(entry);
      }
    }
    if (!expired.length) return false;
    this.syncTimers();
    for (const entry of expired) {
      const draftId = entry.spec.kind === "card" ? entry.spec.draftId : undefined;
      this.callbacks.onRetire?.(entry.spec);
      this.callbacks.onExpired?.({ surfaceId: surfaceId(entry.spec), title: entry.spec.title, draftId }, entry.source);
    }
    if (!this.entries.length) this.callbacks.onClose();
    else this.actions.requestRender();
    return true;
  }

  isCurrentDraft(meta: AgentSurfaceDraftMeta): boolean {
    const top = this.top();
    return !!top && top.spec.kind === "card" && !top.consumedDraft &&
      surfaceId(top.spec) === meta.surfaceId && top.spec.draftId === meta.draftId &&
      (top.expiresAtMs === null || this.now() < top.expiresAtMs);
  }

  hasSurface(id: string): boolean {
    return this.findEntry(id) !== null;
  }

  /** The open surface with this id. */
  surface(id: string): AgentSurfaceSpec | null {
    return this.findEntry(id)?.spec ?? null;
  }

  /**
   * Close the surfaces with this id (every surface when omitted), closing the
   * layer once none are left. False when nothing matched.
   */
  dismiss(id?: string): boolean {
    const before = this.entries.length;
    if (id === undefined || id === null || id === "") {
      this.entries.length = 0;
    } else {
      for (let index = this.entries.length - 1; index >= 0; index--) {
        if (surfaceId(this.entries[index]!.spec) === id) this.entries.splice(index, 1);
      }
    }
    if (this.entries.length === before) return false;
    this.syncTimers();
    if (!this.entries.length) this.callbacks.onClose();
    else this.actions.requestRender();
    return true;
  }

  state(): AgentSurfaceState {
    const top = this.top();
    return {
      count: this.entries.length,
      top: top ? { id: surfaceId(top.spec), kind: top.spec.kind, title: top.spec.title } : null,
    };
  }

  private top(): SurfaceStackEntry | null {
    return this.entries.length ? this.entries[this.entries.length - 1]! : null;
  }

  /** The surface showing, or once all are closed the last that was, and who drew it. */
  showing() {
    const entry = this.top() ?? this.lastShown;
    if (!entry) return null;
    const step = entry.spec.kind === "answer" && entry.content && !entry.choosing ? instructionAt(entry.content, entry.pageIndex) : undefined;
    return { spec: entry.spec, source: entry.source, page: entry.pageIndex, step };
  }

  resumePage(page: number): void {
    const entry = this.top();
    if (entry) entry.pageIndex = Math.min(page, this.currentPageCount(entry) - 1);
  }

  /** Whether a hold is for changing the words of the draft showing. */
  editsOnHold(): boolean {
    const top = this.top();
    return top?.spec.kind === "card" && !!top.spec.voiceEdit && !top.consumedDraft;
  }

  private findEntry(id: string): SurfaceStackEntry | null {
    for (let index = this.entries.length - 1; index >= 0; index--) {
      if (surfaceId(this.entries[index]!.spec) === id) return this.entries[index]!;
    }
    return null;
  }

  private makeEntry(spec: AgentSurfaceSpec, source: AgentSurfaceSource): SurfaceStackEntry {
    const rows = rowsFor(spec, source, !!this.callbacks.onVoiceEdit);
    const checked = new Map<string, boolean>();
    if (spec.kind === "checklist") for (const item of spec.items) checked.set(item.id, item.checked === true);
    const nowMs = this.now();
    const expiresAtMs = approvalDeadline(spec, nowMs);
    return {
      spec,
      source,
      menu: rows.length ? this.createMenu(rows) : null,
      checked,
      pageIndex: 0,
      content: contentFor(spec, source, rows),
      choosing: false,
      shownAtMs: nowMs,
      expiresAtMs,
      consumedDraft: false,
    };
  }

  private patchEntry(entry: SurfaceStackEntry, spec: AgentSurfaceSpec, source: AgentSurfaceSource): void {
    const rows = rowsFor(spec, source, !!this.callbacks.onVoiceEdit);
    const selected = entry.menu?.selectedItem ?? null;
    if (!rows.length) {
      entry.menu = null;
    } else if (!entry.menu) {
      entry.menu = this.createMenu(rows);
    } else {
      // Stay on the same row when it is still there, else at the same index.
      const same = selected ? rows.findIndex((row) => row.kind === selected.kind && row.id === selected.id) : -1;
      entry.menu.setItems(rows, same >= 0 ? same : undefined);
    }
    const checked = new Map<string, boolean>();
    if (spec.kind === "checklist") {
      for (const item of spec.items) checked.set(item.id, entry.checked.get(item.id) ?? item.checked === true);
    }
    entry.checked = checked;
    if (entry.spec.kind !== spec.kind) entry.pageIndex = 0;
    const prevDraft = entry.spec.kind === "card" ? entry.spec.draftId : undefined;
    const nextDraft = spec.kind === "card" ? spec.draftId : undefined;
    const previousExpiry = entry.spec.kind === "card" ? entry.spec.expiresInSec : undefined;
    const nextExpiry = spec.kind === "card" ? spec.expiresInSec : undefined;
    if (nextDraft !== prevDraft || (!nextDraft && previousExpiry !== nextExpiry)) {
      entry.pageIndex = 0;
      entry.consumedDraft = false;
      entry.expiresAtMs = approvalDeadline(spec, this.now());
      // Other words are not approved by a tap that was on its way to Send.
      if (draftOf(spec, source)) entry.menu?.select(0);
    }
    // A tap on its way was meant for what the card said before.
    entry.shownAtMs = this.now();
    const step = entry.spec.kind === "answer" && entry.content ? instructionAt(entry.content, entry.pageIndex) : undefined;
    entry.spec = spec;
    entry.content = contentFor(spec, source, rows);
    if (!entry.menu) entry.choosing = false;
    const page = step && entry.content ? instructionPage(entry.content, step.index) : null;
    entry.pageIndex = page ?? Math.min(this.currentPageCount(entry) - 1, entry.pageIndex);
    entry.source = source;
  }

  private createMenu(rows: SurfaceRow[]): Menu<SurfaceRow> {
    return new Menu<SurfaceRow>({
      items: rows,
      wrap: true,
      rowGap: ROW_GAP,
      highlight: { radius: HIGHLIGHT_RADIUS },
      getHeight: () => listRowHeight(getDefaultSmallFont()),
      draw: (args) => this.drawRow(args),
    });
  }

  private drawRow({ image, item, x, y, width, selected }: MenuDrawArgs<SurfaceRow>): void {
    const font = getDefaultSmallFont();
    const entry = this.top();
    let label = stripHudMarkdown(item.label);
    if (entry?.spec.kind === "checklist" && item.kind === "item") {
      label = (entry.checked.get(item.id) ? CHECKED_PREFIX : UNCHECKED_PREFIX) + label;
    }
    const locked = entry && this.isArming(entry) && !isCancel(item);
    const value = locked ? DIM_VALUE : selected ? ROW_SELECTED_VALUE : item.kind === "submit" ? ROW_SUBMIT_VALUE : ROW_VALUE;
    const inset = LIST_ROW_TEXT_INSET * 2;
    image.drawText(font, x + inset, y + LIST_ROW_TEXT_INSET, truncateText(font, label, width - 2 * inset), value);
  }

  get clearsView(): boolean {
    return stereoInterface() || !!this.top()?.content;
  }

  paintParts(): Plane[] | null {
    const entry = this.top();
    return entry?.content ? this.contentParts(entry, entry.content) : null;
  }

  private contentParts(entry: SurfaceStackEntry, content: CardContent): Plane[] {
    const secondsLeft = this.secondsLeft(entry);
    return answerCardParts(content, {
      page: entry.pageIndex,
      choice: this.isChoosing(entry) ? entry.menu?.selectedIndex ?? 0 : null,
      working: this.callbacks.isWorking?.(entry.source) === true,
      ...(this.isArming(entry) ? { locked: entry.menu?.items.flatMap((row, index) => isCancel(row) ? [] : [index]) } : {}),
      ...(secondsLeft !== null ? { side: { value: timeLeft(secondsLeft), note: TIME_LEFT_NOTE } } : {}),
    });
  }

  /** Whether the ring is on the choices: they were gone to, or there is nothing else to go through. */
  private isChoosing(entry: SurfaceStackEntry): boolean {
    return entry.choosing || (!!entry.menu && !!entry.content && answerCardIsWhole(entry.content));
  }

  private secondsLeft(entry: SurfaceStackEntry): number | null {
    return entry.expiresAtMs === null ? null : Math.max(0, Math.ceil((entry.expiresAtMs - this.now()) / MS_PER_SECOND));
  }

  paint(_ctx: LayerContext, paintBelow: () => GrayImage): GrayImage {
    const image = paintBelow();
    const entry = this.top();
    if (!entry) return image;
    if (entry.content) {
      composeParts(image, this.contentParts(entry, entry.content));
      return image;
    }
    const font = getDefaultSmallFont();
    const box: Rect = {
      x: BOX_MARGIN_X,
      y: minWindowTop() + BOX_MARGIN_Y,
      width: screenWidth() - 2 * BOX_MARGIN_X,
      height: minWindowHeight() - 2 * BOX_MARGIN_Y,
    };
    image.fillRect(box.x, box.y, box.width, box.height, SHELL_OPAQUE_BLACK);
    if (!stereoInterface()) image.drawRect(box.x, box.y, box.width, box.height, BORDER_VALUE);

    const inner: Rect = { x: box.x + PAD_X, y: box.y + PAD_Y, width: box.width - 2 * PAD_X, height: box.height - 2 * PAD_Y };
    const spec = entry.spec;
    const layout = this.pageLayout(entry, font);
    const { totalPages } = layout;
    if (entry.pageIndex >= totalPages) entry.pageIndex = Math.max(0, totalPages - 1);
    const pageHint = entry.menu ? `${GESTURE_SCROLL} ` : "";
    const indicator = [
      totalPages > 1 ? `${pageHint}${entry.pageIndex + 1}/${totalPages}` : "",
      this.cardHeaderBadge(entry),
    ].filter(Boolean).join(" · ");
    const indicatorWidth = indicator ? Math.ceil(font.measureText(indicator)) : 0;
    image.drawText(font, inner.x, inner.y, truncateText(font, stripHudMarkdown(spec.title), Math.max(0, inner.width - indicatorWidth - SECTION_GAP)), TITLE_VALUE);
    if (indicator) image.drawText(font, inner.x + inner.width - indicatorWidth, inner.y, indicator, DIM_VALUE);

    const hint = this.hint(entry, totalPages, layout.briefing?.[entry.pageIndex]?.action);
    const hintHeight = hint ? font.lineHeight + SECTION_GAP : 0;
    if (hint) image.drawText(font, inner.x, inner.y + inner.height - font.lineHeight, truncateText(font, hint, inner.width), HINT_VALUE);
    const bodyTop = inner.y + font.lineHeight + HEADER_GAP;
    const body: Rect = { x: inner.x, y: bodyTop, width: inner.width, height: Math.max(0, inner.y + inner.height - hintHeight - bodyTop) };

    switch (spec.kind) {
      case "answer":
        // Drawn above, by its content.
        break;
      case "card":
        this.paintCard(image, font, entry, body, layout.card!);
        break;
      case "list":
        this.paintList(image, font, entry, body);
        break;
      case "checklist":
        entry.menu?.paint(image, body, true);
        break;
      case "briefing":
        this.paintBriefing(image, font, layout.briefing![entry.pageIndex], body);
        break;
      case "metrics":
        this.paintMetrics(image, font, entry, body);
        break;
    }
    return image;
  }

  private minMetricTileHeight(font: UiFont): number {
    // Always reserve enough height inside each tile for both its label and value.
    return 2 * TILE_PAD + font.lineHeight + lineStep(font);
  }

  private metricsLayout(entry: SurfaceStackEntry, font: UiFont, bodyHeight: number): { tilesPerPage: number; totalPages: number } {
    if (entry.spec.kind !== "metrics") return { tilesPerPage: 1, totalPages: 1 };
    const minTileH = this.minMetricTileHeight(font);
    const menuReserved = this.actionMenuHeight(entry, bodyHeight, minTileH);
    const gridHeight = Math.max(minTileH, bodyHeight - menuReserved);
    const visibleRows = Math.max(1, Math.floor((gridHeight + TILE_GAP) / (minTileH + TILE_GAP)));
    const tilesPerPage = visibleRows * TILE_COLUMNS;
    const totalPages = Math.max(1, Math.ceil(entry.spec.tiles.length / tilesPerPage));
    return { tilesPerPage, totalPages };
  }

  private pageLayout(entry: SurfaceStackEntry, font: UiFont): PageLayout {
    switch (entry.spec.kind) {
      case "briefing": {
        const briefing = this.briefingPages(entry.spec.pages, font);
        return { totalPages: briefing.length, briefing };
      }
      case "card": {
        const card = this.cardLayout(entry, font);
        return { totalPages: card.pages.length, card };
      }
      case "metrics":
        return this.metricsLayout(entry, font, this.textBodyHeight(font, !entry.menu));
      default:
        return { totalPages: 1 };
    }
  }

  private currentPageCount(entry: SurfaceStackEntry): number {
    if (entry.content) return answerCardPages(entry.content);
    return this.pageLayout(entry, getDefaultSmallFont()).totalPages;
  }

  private hint(entry: SurfaceStackEntry, totalPages: number, action?: SurfaceAction): string {
    const back = this.entries.length > 1 ? "back" : "close";
    const spec = entry.spec;
    if (spec.kind === "briefing") {
      return gestureHints([
        ...(totalPages > 1 ? [[GESTURE_SCROLL, "page"] as [string, string]] : []),
        ...(action ? [[GESTURE_CLICK, stripHudMarkdown(action.label)] as [string, string]] : []),
        [GESTURE_DOUBLE_CLICK, back],
      ]);
    }
    if (spec.kind === "card" && spec.voiceEdit && this.callbacks.onVoiceEdit && !entry.consumedDraft) {
      return gestureHints([
        ...(!entry.menu && totalPages > 1 ? [[GESTURE_SCROLL, "page"] as [string, string]] : []),
        [GESTURE_LONG_PRESS, "edit"], [GESTURE_DOUBLE_CLICK, back],
      ]);
    }
    if (!entry.menu && totalPages > 1) {
      return gestureHints([[GESTURE_SCROLL, "page"], [GESTURE_DOUBLE_CLICK, back]]);
    }
    // A menu speaks for itself; without one, say how to leave.
    return entry.menu ? "" : `${GESTURE_DOUBLE_CLICK} ${back}`;
  }

  /** Space taken by the action menu + section gap, leaving at least `minAbove` pixels above it when possible. */
  private actionMenuHeight(entry: SurfaceStackEntry, areaHeight: number, minAbove = 0): number {
    const menu = entry.menu;
    if (!menu) return 0;
    const rowHeight = listRowHeight(getDefaultSmallFont());
    const maxForShare = areaHeight * ACTION_MENU_MAX_SHARE;
    const maxBudget = minAbove > 0 ? Math.min(maxForShare, Math.max(rowHeight, areaHeight - minAbove - SECTION_GAP)) : maxForShare;
    const fit = Math.max(1, Math.floor((maxBudget + ROW_GAP) / rowHeight));
    const rows = Math.min(menu.items.length, fit);
    return rows * rowHeight - ROW_GAP + SECTION_GAP;
  }

  /** Paint the action menu along the bottom of `area`; returns the space left above it. */
  private paintActionMenu(image: GrayImage, entry: SurfaceStackEntry, area: Rect, minAbove = 0): Rect {
    const menu = entry.menu;
    if (!menu) return area;
    const total = this.actionMenuHeight(entry, area.height, minAbove);
    const height = total - SECTION_GAP;
    menu.paint(image, { x: area.x, y: area.y + area.height - height, width: area.width, height }, true);
    return { ...area, height: Math.max(0, area.height - total) };
  }

  /** Reserve the same body height for measurement and painting on both headsets. */
  private textBodyHeight(font: UiFont, hint: boolean): number {
    return minWindowHeight() - 2 * (BOX_MARGIN_Y + PAD_Y) - font.lineHeight - HEADER_GAP
      - (hint ? font.lineHeight + SECTION_GAP : 0);
  }

  private cardLayout(entry: SurfaceStackEntry, font: UiFont): CardLayout {
    const spec = entry.spec;
    if (spec.kind !== "card") return { pages: [[]], spark: false };
    const height = this.textBodyHeight(font, Boolean(this.hint(entry, 1)));
    const available = height - this.actionMenuHeight(entry, height);
    const spark = Boolean(spec.sparkline && available >= SPARKLINE_HEIGHT + SECTION_GAP + font.lineHeight);
    const textHeight = available - (spark ? SPARKLINE_HEIGHT + SECTION_GAP : 0);
    const width = screenWidth() - 2 * (BOX_MARGIN_X + PAD_X);
    const lines = spec.lines.flatMap((line) => wrapText(font, stripHudMarkdown(line), width));
    return { pages: paginateHudLines(lines, linesThatFit(font, textHeight)), spark };
  }

  private briefingPages(pages: SurfaceBriefingPage[], font: UiFont): SurfaceBriefingPage[] {
    const width = screenWidth() - 2 * (BOX_MARGIN_X + PAD_X);
    return pages.flatMap((page) => {
      const height = this.textBodyHeight(font, true) - (page.heading ? lineStep(font) + SECTION_GAP / 2 : 0);
      const lines = page.lines.flatMap((line) => wrapText(font, stripHudMarkdown(line), width));
      return paginateHudLines(lines, linesThatFit(font, height)).map((part) => ({ ...page, lines: part }));
    });
  }

  private paintCard(image: GrayImage, font: UiFont, entry: SurfaceStackEntry, body: Rect, layout: CardLayout): void {
    if (entry.spec.kind !== "card") return;
    let text = this.paintActionMenu(image, entry, body);
    const series = entry.spec.sparkline;
    if (series && layout.spark) {
      drawSparkline(image, series, { x: text.x, y: text.y + text.height - SPARKLINE_HEIGHT, width: text.width, height: SPARKLINE_HEIGHT });
      text = { ...text, height: text.height - SPARKLINE_HEIGHT - SECTION_GAP };
    }
    drawLines(image, font, layout.pages[entry.pageIndex] ?? [], text, TEXT_VALUE);
  }

  private paintList(image: GrayImage, font: UiFont, entry: SurfaceStackEntry, body: Rect): void {
    if (entry.spec.kind !== "list" || !entry.menu) return;
    const items = entry.spec.items;
    if (!items.some((item) => item.detail)) {
      entry.menu.paint(image, body, true);
      return;
    }
    const listWidth = Math.floor(body.width * SPLIT_LIST_FRACTION);
    entry.menu.paint(image, { ...body, width: listWidth }, true);
    const dividerX = body.x + listWidth + SPLIT_GAP / 2;
    image.fillRect(dividerX, body.y, 1, body.height, DIVIDER_VALUE);
    const detailX = dividerX + SPLIT_GAP / 2 + 1;
    const pane: Rect = { x: detailX, y: body.y + LIST_ROW_TEXT_INSET, width: body.x + body.width - detailX, height: body.height - LIST_ROW_TEXT_INSET };
    const selected = items[entry.menu.selectedIndex ?? 0];
    if (selected?.detail) drawLines(image, font, wrapText(font, stripHudMarkdown(selected.detail), pane.width), pane, TEXT_VALUE);
  }

  private paintBriefing(image: GrayImage, font: UiFont, page: SurfaceBriefingPage | undefined, body: Rect): void {
    if (!page) return;
    let area = body;
    if (page.heading) {
      image.drawText(font, area.x, area.y, truncateText(font, stripHudMarkdown(page.heading), area.width), METRIC_VALUE);
      const used = lineStep(font) + SECTION_GAP / 2;
      area = { ...area, y: area.y + used, height: Math.max(0, area.height - used) };
    }
    drawLines(image, font, page.lines, area, TEXT_VALUE);
  }

  private paintMetrics(image: GrayImage, font: UiFont, entry: SurfaceStackEntry, body: Rect): void {
    if (entry.spec.kind !== "metrics") return;
    const minTileH = this.minMetricTileHeight(font);
    const grid = this.paintActionMenu(image, entry, body, minTileH);
    const { tilesPerPage } = this.metricsLayout(entry, font, body.height);
    const pageStart = entry.pageIndex * tilesPerPage;
    const tiles = entry.spec.tiles.slice(pageStart, pageStart + tilesPerPage);
    if (!tiles.length) return;
    const rows = Math.ceil(tiles.length / TILE_COLUMNS);
    const tileWidth = Math.floor((grid.width - TILE_GAP * (TILE_COLUMNS - 1)) / TILE_COLUMNS);
    const tileHeight = Math.floor((grid.height - TILE_GAP * (rows - 1)) / rows);
    if (tileWidth <= 2 * TILE_PAD || tileHeight <= 2 * TILE_PAD) return;
    const step = lineStep(font);
    tiles.forEach((tile, index) => {
      const x = grid.x + (index % TILE_COLUMNS) * (tileWidth + TILE_GAP);
      const y = grid.y + Math.floor(index / TILE_COLUMNS) * (tileHeight + TILE_GAP);
      image.drawRect(x, y, tileWidth, tileHeight, TILE_BORDER_VALUE);
      const inner: Rect = { x: x + TILE_PAD, y: y + TILE_PAD, width: tileWidth - 2 * TILE_PAD, height: tileHeight - 2 * TILE_PAD };
      const lines: Array<[string, number]> = [[tile.label, DIM_VALUE], [tile.value, METRIC_VALUE]];
      if (tile.sub) lines.push([tile.sub, DIM_VALUE]);
      let lineY = inner.y;
      for (const [text, value] of lines) {
        if (lineY + font.lineHeight > inner.y + inner.height) break;
        image.drawText(font, inner.x, lineY, truncateText(font, stripHudMarkdown(text), inner.width), value);
        lineY += step;
      }
      const sparkHeight = inner.y + inner.height - lineY;
      if (tile.sparkline && sparkHeight >= MARKER_SIZE * 2) {
        drawSparkline(image, tile.sparkline, { x: inner.x, y: lineY, width: inner.width, height: Math.min(SPARKLINE_HEIGHT, sparkHeight) });
      }
    });
  }

  handleInput(event: InputEvent, _ctx: LayerContext): void {
    const entry = this.top();
    if (!entry) return;
    // A tap can land after the deadline but before the one-second ticker.
    if (entry.expiresAtMs !== null && this.now() >= entry.expiresAtMs) {
      this.checkExpiry();
      return;
    }
    if (event.type === "long-press" && entry.spec.kind === "card" && entry.spec.voiceEdit && !entry.consumedDraft) {
      this.editDraft(entry, entry.spec);
      return;
    }
    if (entry.content) {
      this.handleContentInput(entry, event);
      return;
    }
    if (event.type === "double-click") {
      this.back();
      return;
    }
    if (entry.spec.kind === "briefing") {
      this.handleBriefingInput(entry, event);
      return;
    }
    const pageable = entry.spec.kind === "metrics" || entry.spec.kind === "card";
    if (pageable && (event.type === "swipe-left" || event.type === "swipe-right")) {
      const pages = this.currentPageCount(entry);
      if (pages > 1) {
        const delta = event.type === "swipe-left" ? 1 : -1;
        entry.pageIndex = Math.max(0, Math.min(pages - 1, entry.pageIndex + delta));
        this.actions.requestRender();
        return;
      }
    }
    switch (event.type) {
      case "scroll-up":
      case "swipe-up":
      case "scroll-down":
      case "swipe-down": {
        const delta = event.type === "scroll-up" || event.type === "swipe-up" ? -1 : 1;
        const menu = entry.menu;
        // Ring input has one scroll axis. Advance the page as the action list wraps.
        if (pageable && (!menu || menu.selectedIndex === (delta > 0 ? menu.items.length - 1 : 0))) {
          const pages = this.currentPageCount(entry);
          entry.pageIndex = menu
            ? (entry.pageIndex + delta + pages) % pages
            : Math.max(0, Math.min(pages - 1, entry.pageIndex + delta));
        }
        menu?.moveSelection(delta);
        break;
      }
      case "click":
      case "swipe-right":
        this.activate(entry);
        break;
      case "swipe-left":
        this.back();
        return;
      default:
        return;
    }
    this.actions.requestRender();
  }

  /**
   * An answer or a draft: the ring goes through its pages and then its
   * choices, which a tap goes to directly. On a choice a tap makes it and a
   * double tap goes back to the pages, or leaves when the choices show with
   * everything else.
   */
  private handleContentInput(entry: SurfaceStackEntry, event: InputEvent): void {
    const { menu } = entry;
    const choosing = this.isChoosing(entry);
    const whole = choosing && !entry.choosing;
    const lastPage = this.currentPageCount(entry) - 1;
    const choose = (on: boolean) => {
      if (whole) return;
      entry.choosing = on;
      if (on) menu?.select(0);
    };
    switch (event.type) {
      case "scroll-down":
      case "swipe-down":
        if (choosing) menu?.select(Math.min(menu.items.length - 1, (menu.selectedIndex ?? 0) + 1));
        else if (entry.pageIndex < lastPage) entry.pageIndex++;
        else if (menu) choose(true);
        break;
      case "scroll-up":
      case "swipe-up":
        if (!choosing) entry.pageIndex = Math.max(0, entry.pageIndex - 1);
        else if (menu?.selectedIndex) menu.select(menu.selectedIndex - 1);
        else choose(false);
        break;
      case "swipe-left":
        if (!choosing) entry.pageIndex = Math.min(lastPage, entry.pageIndex + 1);
        break;
      case "swipe-right":
        if (choosing) choose(false);
        else entry.pageIndex = Math.max(0, entry.pageIndex - 1);
        break;
      case "click":
        if (choosing) {
          if (!this.activate(entry)) return;
          choose(false);
        } else if (entry.spec.kind === "answer" && entry.pageIndex < lastPage && instructionAt(entry.content!, entry.pageIndex)) {
          entry.pageIndex++;
        } else if (menu) {
          choose(true);
        } else {
          entry.pageIndex = Math.min(lastPage, entry.pageIndex + 1);
        }
        break;
      case "double-click":
        if (whole || !choosing) {
          this.back();
          return;
        }
        choose(false);
        break;
      default:
        return;
    }
    this.actions.requestRender();
  }

  private handleBriefingInput(entry: SurfaceStackEntry, event: InputEvent): void {
    if (entry.spec.kind !== "briefing") return;
    const pages = this.briefingPages(entry.spec.pages, getDefaultSmallFont());
    switch (event.type) {
      case "scroll-down":
      case "swipe-down":
      case "swipe-left":
        entry.pageIndex = Math.min(pages.length - 1, entry.pageIndex + 1);
        break;
      case "scroll-up":
      case "swipe-up":
      case "swipe-right":
        entry.pageIndex = Math.max(0, entry.pageIndex - 1);
        break;
      case "click": {
        const action = pages[entry.pageIndex]?.action;
        if (action) {
          this.emit(entry, { kind: "action", surfaceId: surfaceId(entry.spec), title: entry.spec.title, actionId: action.id, label: action.label });
          return;
        }
        if (pages.length <= 1) {
          this.back();
          return;
        }
        entry.pageIndex = Math.min(pages.length - 1, entry.pageIndex + 1);
        break;
      }
      default:
        return;
    }
    this.actions.requestRender();
  }

  private editDraft({ spec, source }: SurfaceStackEntry, { draftId }: CardSurface): void {
    this.callbacks.onVoiceEdit?.({ surfaceId: surfaceId(spec), title: spec.title, draftId }, source);
  }

  /** Do what the selected row says. False when a tap on it does nothing now, or left the surface. */
  private activate(entry: SurfaceStackEntry): boolean {
    const row = entry.menu?.selectedItem;
    if (!row) return false;
    const spec = entry.spec;
    if (row.kind === "later" || row.kind === "change") {
      if (this.isArming(entry) || entry.consumedDraft) return false;
      if (row.kind === "later") this.back();
      else if (spec.kind === "card") this.editDraft(entry, spec);
      return false;
    }
    const common = { surfaceId: surfaceId(spec), title: spec.title };
    if (row.kind === "action") {
      let approvedDraft = false;
      if (spec.kind === "card") {
        // Single-use draft guard: ignore replayed taps once acted on.
        if (spec.draftId && entry.consumedDraft) return false;
        // Accidental-tap arming guard: block non-cancel actions until armDelayMs elapses.
        const cancelling = isCancel(row);
        if (!cancelling && this.isArming(entry)) return false;
        if (isApprovalCardSurface(spec) && this.callbacks.canAnswer?.() === false) return false;
        if (spec.draftId) entry.consumedDraft = true;
        approvedDraft = !cancelling && Boolean(spec.draftId || spec.armDelayMs);
      }
      const accepted = this.emit(entry, {
        kind: "action",
        ...common,
        actionId: row.id,
        label: row.label,
        ...(approvedDraft ? { approvedDraft: true } : {}),
      });
      if (!accepted) entry.consumedDraft = false;
      else if (isApprovalCardSurface(spec)) this.callbacks.onRetire?.(spec);
    } else if (spec.kind === "list") {
      this.emit(entry, { kind: "select", ...common, itemId: row.id, label: row.label, index: entry.menu.selectedIndex ?? 0 });
    } else if (spec.kind === "checklist") {
      if (row.kind === "item") {
        entry.checked.set(row.id, !entry.checked.get(row.id));
        return true;
      }
      const checked: Array<{ id: string; label: string }> = [];
      const unchecked: Array<{ id: string; label: string }> = [];
      for (const item of spec.items) {
        (entry.checked.get(item.id) ? checked : unchecked).push({ id: item.id, label: item.label });
      }
      this.emit(entry, { kind: "checklist", ...common, checked, unchecked });
    }
    return true;
  }

  private emit(entry: SurfaceStackEntry, event: AgentSurfaceInteraction): boolean {
    return this.callbacks.onInteract(event, entry.source) !== false;
  }

  /** Step back to the surface underneath, closing the layer after the last. */
  private back(): void {
    this.entries.pop();
    this.syncTimers();
    if (!this.entries.length) this.callbacks.onClose();
    else this.actions.requestRender();
  }

  private isArming(entry: SurfaceStackEntry): boolean {
    return this.now() - entry.shownAtMs < armDelayOf(entry.spec);
  }

  private cardHeaderBadge(entry: SurfaceStackEntry): string {
    if (entry.spec.kind !== "card") return "";
    if (this.isArming(entry)) return ARMING_LABEL;
    const secondsLeft = this.secondsLeft(entry);
    return secondsLeft === null ? "" : `${secondsLeft}s`;
  }

  private syncTimers(): void {
    const top = this.top();
    // Uncovered by the surface over it closing, a card arms again.
    if (top && top !== this.lastTop) top.shownAtMs = this.now();
    this.lastTop = top;
    if (top) this.lastShown = top;
    const hasTimed = this.entries.some((entry) => entry.expiresAtMs !== null);
    if (hasTimed && this.expiryTicker === null && typeof setInterval === "function") {
      this.expiryTicker = setInterval(() => {
        if (!this.checkExpiry()) this.actions.requestRender();
      }, EXPIRY_TICK_MS);
    } else if (!hasTimed) {
      this.stopExpiryTicker();
    }
    this.stopArmTimer();
    const armDelayMs = top ? armDelayOf(top.spec) : 0;
    if (top && armDelayMs && typeof setTimeout === "function") {
      const remaining = armDelayMs - (this.now() - top.shownAtMs);
      if (remaining > 0) {
        this.armTimer = setTimeout(() => {
          this.armTimer = null;
          this.actions.requestRender();
        }, remaining + ARM_TIMER_SLACK_MS);
      }
    }
  }

  private stopExpiryTicker(): void {
    if (this.expiryTicker !== null && typeof clearInterval === "function") {
      clearInterval(this.expiryTicker);
    }
    this.expiryTicker = null;
  }

  private stopArmTimer(): void {
    if (this.armTimer !== null && typeof clearTimeout === "function") {
      clearTimeout(this.armTimer);
    }
    this.armTimer = null;
  }

  onRemoved(): void {
    this.stopExpiryTicker();
    this.stopArmTimer();
    this.callbacks.onRemoved?.();
  }
}

function linesThatFit(font: UiFont, height: number): number {
  return Math.max(0, Math.floor((height - font.lineHeight) / lineStep(font)) + 1);
}

/** Draw as many whole lines as fit in `area`, ending the last with an ellipsis when some are cut. */
function drawLines(image: GrayImage, font: UiFont, lines: readonly string[], area: Rect, value: number): void {
  const step = lineStep(font);
  const fit = linesThatFit(font, area.height);
  const shown = lines.slice(0, fit);
  if (lines.length > fit && shown.length) {
    shown[shown.length - 1] = truncateText(font, `${shown[shown.length - 1]!} …`, area.width);
  }
  shown.forEach((line, index) => image.drawText(font, area.x, area.y + index * step, line, value));
}

/** A one-pixel line chart of `points` scaled to fill `area`, over a faint baseline, its latest point marked. */
function drawSparkline(image: GrayImage, points: readonly number[], area: Rect): void {
  if (points.length < 2 || area.width < 2 || area.height < 2) return;
  let min = Infinity;
  let max = -Infinity;
  for (const point of points) {
    min = Math.min(min, point);
    max = Math.max(max, point);
  }
  const span = max - min;
  const bottom = area.y + area.height - 1;
  const xAt = (index: number) => area.x + Math.round((index * (area.width - 1)) / (points.length - 1));
  const yAt = (point: number) => span === 0
    ? area.y + Math.floor(area.height / 2)
    : bottom - Math.round(((point - min) / span) * (area.height - 1));
  image.fillRect(area.x, bottom, area.width, 1, AXIS_VALUE);
  for (let index = 1; index < points.length; index++) {
    image.drawLine(xAt(index - 1), yAt(points[index - 1]!), xAt(index), yAt(points[index]!), SPARK_VALUE);
  }
  const last = points.length - 1;
  const half = Math.floor(MARKER_SIZE / 2);
  image.fillRect(xAt(last) - half, yAt(points[last]!) - half, MARKER_SIZE, MARKER_SIZE, METRIC_VALUE);
}
