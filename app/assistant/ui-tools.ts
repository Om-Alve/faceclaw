import {
  AGENT_SURFACE_KINDS,
  AGENT_SURFACE_OPS,
  MAX_APPROVAL_ARM_MS,
  MAX_APPROVAL_EXPIRY_SEC,
  MAX_BRIEFING_PAGES,
  MAX_CARD_LINES,
  MAX_LIST_ITEMS,
  MAX_METRIC_TILES,
  MAX_SPARKLINE_POINTS,
  MAX_SURFACE_ACTIONS,
  MIN_APPROVAL_EXPIRY_SEC,
  validateAgentSurface,
  type AgentSurfaceSpec,
  type AgentSurfaceState,
} from "./agent-surface";
import { ANSWER_PART_TYPES, JOURNEY_MODES, MAX_ANSWER_PARTS, MAX_ANSWER_ROWS, MAX_BAR_ITEMS, MAX_INSTRUCTIONS, MAX_INSTRUCTION_NOTE, MAX_TREND_VALUES, MIN_TREND_VALUES } from "./answer-surface";
import { MAX_LABEL_CHARS } from "./surface-fields";
import type { ToolRegistry, ToolResult } from "./tool-registry";
import { isInQuietHours } from "./twilight-client";

/**
 * The ui.* tools: let the front-desk model and MCP agents draw agent surfaces
 * (agent-surface.ts) on the glasses, close them, and see what is showing.
 * The host is the shell; it is passed in so this module stays free of it.
 */

export type AgentSurfaceHost = {
  showAgentSurface(surface: AgentSurfaceSpec): { ok: boolean; error?: string } | void;
  dismissAgentSurface(id?: string): boolean;
  agentSurfaceState(): AgentSurfaceState;
};

const ACTION_SCHEMA = {
  type: "object",
  properties: { id: { type: "string" }, label: { type: "string" } },
  required: ["id", "label"],
};
const SPARKLINE_SCHEMA = { type: "array", items: { type: "number" }, maxItems: MAX_SPARKLINE_POINTS };
const READABLE_SCHEMA = {
  type: "object",
  properties: {
    value: { type: "string" },
    note: { type: "string" },
    sum: { type: "array", items: { type: "number" }, description: "In place of value: numbers the glasses add up." },
    unit: { type: "string", description: "Of the sum, e.g. \"$\" or \"km\"." },
  },
};
const JOURNEY_END_SCHEMA = { type: "object", properties: { place: { type: "string" }, time: { type: "string" } }, required: ["place"] };
const LINES_SCHEMA = { type: "array", items: { type: "string" }, maxItems: MAX_CARD_LINES };

const SHOW_SURFACE_SCHEMA = {
  type: "object",
  properties: {
    kind: { type: "string", enum: [...AGENT_SURFACE_KINDS] },
    id: { type: "string", description: "Names the surface for later patch or dismiss (default \"default\")." },
    op: {
      type: "string",
      enum: [...AGENT_SURFACE_OPS],
      description: "replace (default) the surface showing; patch one by id in place, keeping the user's selection; push one over it (double-click goes back).",
    },
    title: { type: "string" },
    main: { ...READABLE_SCHEMA, description: "answer: the one thing to read, in at most 20 characters, and a few words about it." },
    side: { ...READABLE_SCHEMA, description: "answer: one short thing worth seeing at the same time." },
    parts: {
      type: "array",
      maxItems: MAX_ANSWER_PARTS,
      description:
        "answer: what supports it, usually one or two. facts: items {label, value}; rows: items {label, note?, value?, lead?} for things of the same sort; " +
        "journey: from, to, by?; meter: items {label, amount}, unit?, of?, ofLabel? for how an amount divides up or counts towards a limit; " +
        `bars: compare up to ${MAX_BAR_ITEMS} items {label, amount}, unit?, focus first. trend: values over time, oldest first, unit?, usual? and evenly spaced labels? including both ends. Use unit h for decimal hours. ` +
        `instructions: up to ${MAX_INSTRUCTIONS} items {label, note?} for how to do something, one page each. Put time or step count in main and supplies in rows first. ` +
        "steps: items {label}, done (how many are finished), failed? for something on its way through stages.",
      items: {
        type: "object",
        properties: {
          type: { type: "string", enum: [...ANSWER_PART_TYPES] },
          items: {
            type: "array",
            maxItems: MAX_ANSWER_ROWS,
            items: {
              type: "object",
              properties: {
                label: { type: "string", maxLength: MAX_LABEL_CHARS }, value: { type: "string" },
                note: { type: "string", maxLength: MAX_INSTRUCTION_NOTE, description: `Up to ${MAX_INSTRUCTION_NOTE} characters for instructions, ${MAX_LABEL_CHARS} for rows.` },
                lead: { type: "string", description: "Before the label, such as a time." }, amount: { type: "number", minimum: 0 },
              },
              required: ["label"],
            },
          },
          values: { type: "array", items: { type: "number" }, minItems: MIN_TREND_VALUES, maxItems: MAX_TREND_VALUES },
          labels: { type: "array", items: { type: "string", maxLength: MAX_LABEL_CHARS }, minItems: MIN_TREND_VALUES, maxItems: MAX_TREND_VALUES },
          usual: { type: "number" },
          from: JOURNEY_END_SCHEMA,
          to: JOURNEY_END_SCHEMA,
          by: { type: "string", enum: [...JOURNEY_MODES] },
          unit: { type: "string" },
          of: { type: "number" },
          ofLabel: { type: "string" },
          done: { type: "number", description: "steps: how many are finished; the next one is where it is now." },
          failed: { type: "boolean", description: "steps: it stopped at the one it is at." },
        },
        required: ["type"],
      },
    },
    lines: { ...LINES_SCHEMA, description: "card: body lines." },
    actions: { type: "array", items: ACTION_SCHEMA, maxItems: MAX_SURFACE_ACTIONS, description: "answer, card, metrics: what the user can choose to do." },
    sparkline: { ...SPARKLINE_SCHEMA, description: "card: a small trend chart." },
    draftId: { type: "string", description: "card: single-use approval token to prevent duplicate taps." },
    armDelayMs: { type: "number", minimum: 0, maximum: MAX_APPROVAL_ARM_MS, description: "card: ignore non-cancel taps for this many ms (e.g. 500)." },
    expiresInSec: { type: "number", minimum: MIN_APPROVAL_EXPIRY_SEC, maximum: MAX_APPROVAL_EXPIRY_SEC, description: "card: auto-cancel countdown in seconds (e.g. 90)." },
    to: { type: "string", description: "card: who or what an approval draft is for." },
    via: { type: "string", description: "card: the app an approval draft goes out through." },
    voiceEdit: { type: "boolean", description: "card: allow long-press voice edit on an approval draft." },
    items: {
      type: "array",
      maxItems: MAX_LIST_ITEMS,
      description: "list: {id, label, detail?} (detail shows beside the highlighted item); checklist: {id, label, checked?}.",
      items: {
        type: "object",
        properties: { id: { type: "string" }, label: { type: "string" }, detail: { type: "string" }, checked: { type: "boolean" } },
        required: ["id", "label"],
      },
    },
    submitLabel: { type: "string", description: "checklist: the submit row (default \"Done\")." },
    pages: {
      type: "array",
      maxItems: MAX_BRIEFING_PAGES,
      description: "briefing: pages the user scrolls through.",
      items: {
        type: "object",
        properties: { heading: { type: "string" }, lines: LINES_SCHEMA, action: ACTION_SCHEMA },
        required: ["lines"],
      },
    },
    tiles: {
      type: "array",
      maxItems: MAX_METRIC_TILES,
      description: "metrics: tiles in a two-column grid.",
      items: {
        type: "object",
        properties: { label: { type: "string" }, value: { type: "string" }, sub: { type: "string" }, sparkline: SPARKLINE_SCHEMA },
        required: ["label", "value"],
      },
    },
    validateOnly: { type: "boolean", description: "Only check that the surface fits, without showing it." },
  },
  required: ["kind", "title"],
};

const registeredRegistries = new WeakSet<ToolRegistry>();

export function registerUiTools(registry: ToolRegistry, host: AgentSurfaceHost): void {
  if (registeredRegistries.has(registry)) return;
  registeredRegistries.add(registry);

  registry.registerSystemTool(
    {
      name: "ui.show_surface",
      description:
        "Draw a structured interface on the glasses when it beats a sentence: an answer (one main thing with facts, rows, a journey, meter, steps, bars, trend or instructions under it), a card (with buttons or a trend), " +
        "a list of options, a checklist, a paged briefing, or a metrics board. What the user picks comes back as their next message.",
      inputSchema: SHOW_SURFACE_SCHEMA,
      proactive: true,
    },
    (args) => {
      const { validateOnly, ...spec } = (args ?? {}) as { validateOnly?: unknown } & Record<string, unknown>;
      const result = validateAgentSurface(spec);
      if ("error" in result) return err(result.error);
      if (validateOnly === true) return ok("Valid surface.");
      const shown = host.showAgentSurface(result.surface);
      if (shown && !shown.ok) return err(shown.error ?? "Unable to display surface.");
      return ok(`Displayed ${result.surface.kind} surface "${result.surface.title}".`);
    },
  );

  registry.registerSystemTool(
    {
      name: "ui.dismiss_surface",
      description: "Close a surface drawn with ui.show_surface: the one with this id, or all of them.",
      inputSchema: {
        type: "object",
        properties: { id: { type: "string" } },
        additionalProperties: false,
      },
      proactive: true,
    },
    (args) => {
      const id = typeof args?.id === "string" && args.id.trim() ? args.id.trim() : undefined;
      if (host.dismissAgentSurface(id)) return ok("Dismissed.");
      return err(id ? `No surface with id "${id}" is open.` : "No agent surface is open.");
    },
  );

  registry.registerSystemTool(
    {
      name: "ui.surface_state",
      description: "Which surface drawn with ui.show_surface is showing, if any.",
      inputSchema: { type: "object", properties: {}, additionalProperties: false },
      proactive: true,
    },
    () => {
      const state = host.agentSurfaceState();
      if (!state.top) return ok("No agent surface is open.");
      const { id, kind, title } = state.top;
      return ok(`Showing ${kind} surface "${title}" (id ${id}); ${state.count} open.`);
    },
  );

  registry.registerSystemTool(
    {
      name: "ui.show_whisper",
      description:
        "Push a proactive glanceable whisper (pre-meeting dossier, morning briefing, or alert) to the glasses. " +
        "Respects quiet hours (22:00-08:00) unless urgent is true.",
      inputSchema: {
        type: "object",
        properties: {
          id: { type: "string" },
          title: { type: "string" },
          lines: LINES_SCHEMA,
          pages: {
            type: "array",
            maxItems: MAX_BRIEFING_PAGES,
            items: {
              type: "object",
              properties: { heading: { type: "string" }, lines: LINES_SCHEMA, action: ACTION_SCHEMA },
              required: ["lines"],
            },
          },
          urgent: { type: "boolean", description: "Bypass quiet hours for urgent alerts." },
        },
        required: ["title"],
        additionalProperties: false,
      },
      proactive: true,
    },
    (args) => {
      const raw = (args ?? {}) as Record<string, unknown>;
      if (raw.urgent !== true && isInQuietHours()) {
        return ok("Suppressed during quiet hours.");
      }
      const spec = Array.isArray(raw.pages) && raw.pages.length
        ? { kind: "briefing", id: raw.id ?? "whisper", op: "push", title: raw.title, pages: raw.pages }
        : { kind: "card", id: raw.id ?? "whisper", op: "push", title: raw.title, lines: raw.lines ?? [] };
      const validated = validateAgentSurface(spec);
      if ("error" in validated) return err(validated.error);
      const shown = host.showAgentSurface(validated.surface);
      if (shown && !shown.ok) return err(shown.error ?? "Unable to display whisper.");
      return ok(`Whispered "${validated.surface.title}".`);
    },
  );
}

function ok(content: string): ToolResult {
  return { ok: true, content };
}

function err(error: string): ToolResult {
  return { ok: false, error };
}
