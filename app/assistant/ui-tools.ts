import {
  AGENT_SURFACE_KINDS,
  AGENT_SURFACE_OPS,
  MAX_BRIEFING_PAGES,
  MAX_CARD_LINES,
  MAX_LIST_ITEMS,
  MAX_METRIC_TILES,
  MAX_SPARKLINE_POINTS,
  MAX_SURFACE_ACTIONS,
  validateAgentSurface,
  type AgentSurfaceSpec,
  type AgentSurfaceState,
} from "./agent-surface";
import type { ToolRegistry, ToolResult } from "./tool-registry";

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
    lines: { ...LINES_SCHEMA, description: "card: body lines." },
    actions: { type: "array", items: ACTION_SCHEMA, maxItems: MAX_SURFACE_ACTIONS, description: "card, metrics: buttons." },
    sparkline: { ...SPARKLINE_SCHEMA, description: "card: a small trend chart." },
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
        "Draw a structured interface on the glasses when it beats a sentence: a card (with buttons or a trend), " +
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
}

function ok(content: string): ToolResult {
  return { ok: true, content };
}

function err(error: string): ToolResult {
  return { ok: false, error };
}
