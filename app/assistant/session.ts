import {
  ASSISTANT_SYSTEM_PROMPT_BASE,
  assistantSystemPromptBase,
  buildAssistantSystemPrompt,
  buildHermesBackgroundNote,
  buildHermesDelegationSystemPrompt,
  describeAssistantContext,
  HERMES_SYSTEM_PROMPT,
} from "../prompts";
import { formatToolActivityLabel } from "./progress-labels";
import { assistantBridge } from "./bridge-client";
import { withoutStepContext, SurfaceStreamFilter, surfaceTranscriptText, type AgentSurfaceSpec } from "./agent-surface";
import type { BackgroundTaskSource, BackgroundTaskStore } from "./background-tasks";
import { DirectAssistantBackend } from "./direct-backend";
import {
  HERMES_ACTIVITY_LABEL,
  HERMES_BACKGROUND_REPLY,
  HERMES_DETACHED_REPLY,
  HERMES_SESSION_BUSY_MESSAGE,
  isHermesSessionBusy,
  MAX_TURN_MS_HERMES,
  startHermesBackgroundTask,
  startHermesTask,
  type DelegateToolSpec,
  type DelegationConfirmationRequest,
  type HermesDelegation,
  type HermesTaskHandle,
} from "./hermes-delegation";
import { matchLocalFastPath, runLocalFastPath, type FastPathHost } from "./local-fast-path";
import type { LlmMessage, LlmToolDefinition } from "./llm-protocol";
import type { ResolvedAssistantModel } from "./models";
import { toolRegistry, type ToolRegistry } from "./tool-registry";
import type {
  AssistantBridgeConfig,
  AssistantContext,
  AssistantTurnCallbacks,
  AssistantTurnHandle,
} from "./types";

/** One shared conversation, independent of the voice overlay or chat window. */
export type AssistantTranscriptEntry = { role: "user" | "assistant"; text: string };
export type AssistantSessionHistory = {
  messages: LlmMessage[];
  transcript: AssistantTranscriptEntry[];
  /** Model identity for safe replay after Auto resolves differently on restart. */
  engine?: string;
  /** The Hermes server-side session for this conversation (Hermes keeps the history). */
  hermesSessionId?: string;
};

/** Which engine answers utterances, plus what it needs to do so. */
export type AssistantBackendConfig =
  | {
      kind: "direct";
      llm: ResolvedAssistantModel;
      /** Offer hermes.delegate to this (non-Hermes) model, reaching this Hermes API server. */
      hermesDelegation?: { baseUrl: string; apiKey: string; confirmConsequential?: boolean };
      /** High-confidence local native fast path (no model call for unambiguous device commands). */
      fastPath?: { enabled: boolean; host: FastPathHost };
    }
  | { kind: "external"; bridge: AssistantBridgeConfig };

/** What the owner of a session hears about outside any turn. */
export type AssistantSessionHooks = {
  /** Conversation ID in AssistantConversations (used to bind durable tasks to this conversation). */
  conversationId?: string;
  /** Durable background task store shared across glasses and phone Activity views. */
  taskStore?: BackgroundTaskStore;
  /** A background Hermes run finished with a surface (its card is already posted). */
  onBackgroundSurface?: (surface: AgentSurfaceSpec, sessionId?: string) => void;
  /** Gate a consequential Hermes delegation behind client-side confirmation before dispatch. */
  onConfirmationRequired?: (request: DelegationConfirmationRequest & { conversationId: string }) => {
    taskId: string;
    surface: AgentSurfaceSpec;
  };
};

/** Tool name prefix skipped for the on-phone local model to preserve its small KV-cache budget. */
const UI_TOOL_PREFIX = "ui.";

/** Placeholder assistant reply inserted before a background note if the previous user message had no reply. */
const CANCELLED_TURN_PLACEHOLDER = "(no reply)";

const TURN_TIMEOUT_MESSAGE = "Assistant stopped: turn took too long";

/** Trim history from the head once it grows past this many messages. */
const MAX_HISTORY_MESSAGES = 40;

/** The longest tool name every provider accepts (OpenAI allows 64; Anthropic, 128). */
const MAX_API_TOOL_NAME_LENGTH = 64;
/** Characters of the sanitized name kept at the start when shortening it. */
const SHORTENED_TOOL_NAME_HEAD = 16;

export class AssistantSession {
  private readonly directBackend = new DirectAssistantBackend();
  private readonly messages: LlmMessage[] = [];
  private turnHandle: AssistantTurnHandle | null = null;
  readonly transcript: AssistantTranscriptEntry[] = [];
  status = "";
  private backgroundAvailable = false;

  private readonly listeners = new Set<() => void>();
  private turnGeneration = 0;
  // API-safe tool name -> canonical registry name. Provider APIs restrict tool
  // names, so dotted registry names are sanitized and mapped back on calls.
  private readonly toolNameMap = new Map<string, string>();
  // Saved with the history: Faceclaw only sends Hermes the latest message, so a
  // restored conversation must keep addressing the same server-side session.
  private readonly hermesSessionId: string;
  // Background Hermes replies that arrived mid-turn: the turn replaces the
  // message history when it ends, so they are appended after it (and any
  // surface they drew is deferred until then too).
  private readonly pendingBackgroundReplies: Array<{
    started?: boolean;
    task: string;
    reply: string;
    surface: AgentSurfaceSpec | null;
    sessionId?: string;
  }> = [];

  constructor(
    private config: AssistantBackendConfig,
    private readonly registry: ToolRegistry = toolRegistry,
    history?: AssistantSessionHistory,
    private readonly hooks: AssistantSessionHooks = {},
  ) {
    this.hermesSessionId = typeof history?.hermesSessionId === "string" && history.hermesSessionId
      ? history.hermesSessionId
      : `faceclaw-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 10)}`;
    if (history) {
      this.messages.push(...history.messages);
      this.transcript.push(...history.transcript);
      if (history.engine !== this.engine()) this.rebuildTextHistory();
    }
  }

  onChanged(listener: () => void): () => void {
    this.listeners.add(listener);
    return () => this.listeners.delete(listener);
  }

  private changed(): void {
    for (const listener of this.listeners) {
      try { listener(); } catch (error) { console.warn("assistant history listener failed", error); }
    }
  }

  history(): AssistantSessionHistory {
    return { messages: this.messages, transcript: this.transcript, engine: this.engine(), hermesSessionId: this.hermesSessionId };
  }

  configure(config: AssistantBackendConfig): void {
    if (this.isTurnActive()) return;
    // Opaque reasoning/tool provider items are only replayable on their
    // original model. Preserve visible conversation when switching engines.
    if (this.config.kind !== config.kind ||
        (this.config.kind === "direct" && config.kind === "direct" &&
         (this.config.llm.model !== config.llm.model || this.config.llm.provider !== config.llm.provider ||
          (this.config.llm.baseUrl ?? "") !== (config.llm.baseUrl ?? "") ||
          Boolean(this.config.hermesDelegation?.baseUrl) !== Boolean(config.hermesDelegation?.baseUrl)))) {
      this.rebuildTextHistory();
    }
    this.config = config;
  }

  private engine(): string {
    if (this.config.kind !== "direct") return "external";
    const llm = this.config.llm;
    // Keep the legacy engine ID for built-in providers so upgrading does not
    // discard their opaque history. Custom endpoints need endpoint isolation.
    const endpoint = llm.provider === "openai-compatible" ? `:${llm.baseUrl ?? ""}` : "";
    return `${llm.provider}:${llm.model}${endpoint}`;
  }

  private rebuildTextHistory(): void {
    this.messages.splice(0, this.messages.length, ...this.transcript
      .filter((entry) => entry.text.trim())
      .map((entry) => ({ role: entry.role, content: entry.text })));
  }

  canDetachToBackground(): boolean {
    return this.backgroundAvailable && this.isTurnActive();
  }

  isTurnActive(): boolean {
    return this.turnHandle !== null;
  }

  /**
   * Record the user's text and start a turn: the generation that identifies
   * it, the transcript entry its reply streams into, and the callbacks that
   * keep the session's state as it runs. Null when another turn is running
   * (reported through onError) or there is no text.
   */
  private beginTurn(text: string, callbacks: AssistantTurnCallbacks): {
    generation: number;
    reply: AssistantTranscriptEntry;
    wrappedCallbacks: AssistantTurnCallbacks;
  } | null {
    if (this.turnHandle) {
      callbacks.onError("The assistant is still working on the previous request");
      return null;
    }
    if (!text) return null;
    this.backgroundAvailable = false;
    const generation = ++this.turnGeneration;
    const reply: AssistantTranscriptEntry = { role: "assistant", text: "" };
    this.transcript.push({ role: "user", text: withoutStepContext(text) }, reply);
    this.status = "Thinking...";
    // Install a sentinel before calling providers: some failures are synchronous.
    this.turnHandle = { cancel: () => {} };
    this.changed();

    const finish = () => {
      ++this.turnGeneration;
      this.turnHandle = null;
      this.flushBackgroundReplies();
      this.changed();
    };
    const wrappedCallbacks: AssistantTurnCallbacks = {
      onTextDelta: (delta, full) => {
        if (generation !== this.turnGeneration) return;
        reply.text = full;
        this.status = full.trim() ? "Replying..." : "Thinking...";
        this.changed();
        callbacks.onTextDelta(delta, full);
      },
      onToolActivity: (label) => {
        if (generation !== this.turnGeneration) return;
        this.status = formatToolActivityLabel(label);
        this.changed();
        callbacks.onToolActivity(label);
      },
      onTurnDone: (result) => {
        if (generation !== this.turnGeneration) return;
        this.status = "";
        finish();
        callbacks.onTurnDone(result);
      },
      onError: (message) => {
        if (generation !== this.turnGeneration) return;
        this.status = message;
        finish();
        callbacks.onError(message);
      },
      onBackgroundAvailable: () => {
        if (generation !== this.turnGeneration) return;
        this.backgroundAvailable = true;
        this.changed();
        callbacks.onBackgroundAvailable?.();
      },
      onSurface: (surface, sessionId) => {
        if (generation !== this.turnGeneration) return;
        // The transcript gets the surface's summary, never its JSON.
        reply.text = surfaceTranscriptText(reply.text, surface);
        this.changed();
        callbacks.onSurface?.(surface, sessionId);
      },
      onTurnMeta: (meta) => {
        if (generation !== this.turnGeneration) return;
        callbacks.onTurnMeta?.(meta);
      },
    };
    return { generation, reply, wrappedCallbacks };
  }

  /** Begin a turn from a spoken utterance. Only one turn runs at a time. */
  sendUtterance(text: string, ctx: AssistantContext, callbacks: AssistantTurnCallbacks): void {
    text = text.trim();
    const turn = this.beginTurn(text, callbacks);
    if (!turn) return;
    const { generation, reply, wrappedCallbacks } = turn;

    if (this.config.kind === "external") {
      // History and the agent loop live on the agent's machine; the phone just
      // streams this turn. The overlay keeps its own display state.
      const handle = assistantBridge.sendUtterance(text, ctx, wrappedCallbacks);
      if (generation === this.turnGeneration && this.turnHandle) this.turnHandle = handle;
      return;
    }

    const fastPath = this.config.fastPath;
    if (fastPath?.enabled) {
      const match = matchLocalFastPath(text);
      if (match) {
        wrappedCallbacks.onToolActivity(match.immediateStatus);
        void runLocalFastPath(match, this.registry, fastPath.host).then((outcome) => {
          if (generation !== this.turnGeneration) return;
          if (!outcome.handled) {
            this.runDirectModelTurn(text, ctx, generation, reply, wrappedCallbacks);
            return;
          }
          const { result } = outcome;
          this.messages.push(
            { role: "user", content: text },
            { role: "assistant", content: result.reply },
          );
          this.trimHistory();
          wrappedCallbacks.onTurnMeta?.({
            fastPath: true,
            elapsedMs: result.elapsedMs,
            domain: result.domain,
            quickActions: result.quickActions,
          });
          wrappedCallbacks.onTextDelta("", result.reply);
          if (result.ok) {
            wrappedCallbacks.onTurnDone({ stopReason: "fast_path" });
          } else {
            wrappedCallbacks.onError(result.reply);
          }
        });
        return;
      }
    }

    this.runDirectModelTurn(text, ctx, generation, reply, wrappedCallbacks);
  }

  private runDirectModelTurn(
    text: string,
    ctx: AssistantContext,
    generation: number,
    reply: AssistantTranscriptEntry,
    wrappedCallbacks: AssistantTurnCallbacks,
  ): void {
    if (this.config.kind !== "direct") return;
    const llm = this.config.llm;
    // Local provider: keep the system prompt (and thus the tool declarations
    // that follow it in the rendered prompt) byte-stable so the on-phone
    // model's KV prefix cache survives across turns; the volatile context
    // (time, foreground app, battery) rides along with the utterance instead.
    const isLocal = llm.provider === "local";
    const hermesDelegation = this.hermesDelegation(ctx);
    this.messages.push({
      role: "user",
      content: isLocal ? `${text}\n\n(${describeAssistantContext(ctx)})` : text,
    });
    this.trimHistory();
    // Work on a turn-local array: cancelled tools may finish later, and must
    // never append orphan results into a subsequent turn's context.
    const turnMessages = this.messages.slice();
    // Direct Hermes can offer Background synchronously, before runTurn returns
    // the handle that the button needs. Publish availability after installing it.
    let pendingAvailability = false;
    const handle = this.directBackend.runTurn({
      provider: llm.provider,
      apiKey: llm.apiKey,
      model: llm.model,
      effort: llm.effort,
      baseUrl: llm.baseUrl,
      webSearch: llm.webSearch,
      system: llm.provider === "hermes" ? HERMES_SYSTEM_PROMPT
        : isLocal ? (hermesDelegation ? assistantSystemPromptBase(true) : ASSISTANT_SYSTEM_PROMPT_BASE)
        : buildAssistantSystemPrompt(ctx, !!hermesDelegation),
      messages: turnMessages,
      hermesDelegation,
      buildTools: (extraTools) => this.buildToolDefinitions(extraTools),
      registry: this.registry,
      resolveToolName: (apiName) => this.toolNameMap.get(apiName) ?? apiName,
      callbacks: {
        ...wrappedCallbacks,
        onBackgroundAvailable: () => {
          if (this.turnHandle?.detachToBackground) wrappedCallbacks.onBackgroundAvailable?.();
          else pendingAvailability = true;
        },
        onTurnDone: (result) => {
          if (generation !== this.turnGeneration) return;
          this.messages.splice(0, this.messages.length, ...turnMessages);
          wrappedCallbacks.onTurnDone(result);
        },
        onError: (message) => {
          if (generation !== this.turnGeneration) return;
          // Retain the visible partial answer, without incomplete tool pairs.
          if (reply.text) this.messages.push({ role: "assistant", content: reply.text });
          wrappedCallbacks.onError(message);
        },
      },
    });
    if (generation === this.turnGeneration && this.turnHandle) {
      this.turnHandle = handle;
      if (pendingAvailability) wrappedCallbacks.onBackgroundAvailable?.();
    }
  }

  /**
   * Dispatch an explicitly approved or retried Hermes task directly on a
   * session (foreground or background), updating any existing durable task
   * record in BackgroundTaskStore.
   */
  hermesDispatchError(ctx: AssistantContext, sessionId?: string): string | null {
    const delegation = this.hermesDelegation(ctx, sessionId);
    if (!delegation) return "Hermes delegation is not configured.";
    return isHermesSessionBusy(delegation.sessionId) ? HERMES_SESSION_BUSY_MESSAGE : null;
  }

  dispatchHermesTask(
    options: {
      task: string;
      background: boolean;
      sessionId?: string;
      taskId?: string;
      source?: BackgroundTaskSource;
      requireSession?: boolean;
    },
    ctx: AssistantContext,
    callbacks: AssistantTurnCallbacks,
  ): boolean {
    const delegation = this.hermesDelegation(ctx, options.sessionId);
    if (!delegation) {
      callbacks.onError("Hermes delegation is not configured.");
      return false;
    }
    const text = options.task.trim();
    if (!text) return false;
    if (options.requireSession && isHermesSessionBusy(delegation.sessionId)) {
      callbacks.onError(HERMES_SESSION_BUSY_MESSAGE);
      return false;
    }
    if (options.background) {
      startHermesBackgroundTask(delegation, text, {
        existingTaskId: options.taskId,
        source: options.source ?? "hermes-delegate",
        requireSession: options.requireSession,
      });
      if (this.turnHandle) {
        this.pendingBackgroundReplies.push({
          task: text,
          started: true,
          reply: HERMES_BACKGROUND_REPLY,
          surface: null,
          sessionId: delegation.sessionId,
        });
      } else {
        this.transcript.push({ role: "assistant", text: HERMES_BACKGROUND_REPLY });
        this.messages.push({ role: "assistant", content: HERMES_BACKGROUND_REPLY });
        this.trimHistory();
        this.changed();
      }
      callbacks.onTurnMeta?.({ backgrounded: true });
      callbacks.onTextDelta("", HERMES_BACKGROUND_REPLY);
      callbacks.onTurnDone({ stopReason: "end_turn" });
      return true;
    }
    const turn = this.beginTurn(text, callbacks);
    if (!turn) return false;
    const { generation, reply, wrappedCallbacks } = turn;
    this.messages.push({ role: "user", content: text });
    this.trimHistory();
    this.runHermesDirectTurn(delegation, text, generation, reply, wrappedCallbacks, {
      requireSession: options.requireSession,
      existingTaskId: options.taskId,
      source: options.source ?? "hermes-delegate",
    });
    return true;
  }

  /** Record a short assistant notice (e.g. a cancelled confirmation) outside a turn. */
  recordAssistantNote(text: string): void {
    const trimmed = text.trim();
    if (!trimmed) return;
    this.transcript.push({ role: "assistant", text: trimmed });
    if (this.messages.length && this.messages[this.messages.length - 1]!.role === "assistant") {
      this.messages.push({ role: "user", content: "(Confirmation cancelled)" });
    }
    this.messages.push({ role: "assistant", content: trimmed });
    this.trimHistory();
    this.changed();
  }

  /**
   * Begin a turn that goes straight to Hermes, without the front-desk model:
   * the user acting on a surface Hermes drew, so its answer (often the next
   * surface) arrives without an extra model hop on the exact drawing session.
   */
  sendHermesInteraction(
    text: string,
    ctx: AssistantContext,
    callbacks: AssistantTurnCallbacks,
    targetSessionId?: string,
  ): void {
    const delegation = this.hermesDelegation(ctx, targetSessionId);
    if (!delegation) {
      if (targetSessionId) {
        callbacks.onError("Reconnect Hermes to continue this task.");
        return;
      }
      this.sendUtterance(text, ctx, callbacks);
      return;
    }
    text = text.trim();
    const turn = this.beginTurn(text, callbacks);
    if (!turn) return;
    const { generation, reply, wrappedCallbacks } = turn;
    this.messages.push({ role: "user", content: text });
    this.trimHistory();
    this.runHermesDirectTurn(delegation, text, generation, reply, wrappedCallbacks, {
      requireSession: true,
      source: "hermes-interaction",
    });
  }

  private runHermesDirectTurn(
    delegation: HermesDelegation,
    text: string,
    generation: number,
    reply: AssistantTranscriptEntry,
    wrappedCallbacks: AssistantTurnCallbacks,
    options: { requireSession?: boolean; existingTaskId?: string; source?: BackgroundTaskSource },
  ): void {
    let finished = false;
    let deadline: ReturnType<typeof setTimeout> | null = null;
    const stop = () => {
      finished = true;
      if (deadline !== null) clearTimeout(deadline);
      deadline = null;
    };
    const end = (): boolean => {
      if (finished || generation !== this.turnGeneration) return false;
      stop();
      return true;
    };
    const fail = (message: string) => {
      if (!end()) return;
      if (options.existingTaskId && delegation.taskStore) {
        delegation.taskStore.markFailed(options.existingTaskId, message, task?.sessionId);
      }
      if (reply.text) this.messages.push({ role: "assistant", content: reply.text });
      wrappedCallbacks.onError(message);
    };
    const filter = new SurfaceStreamFilter();
    wrappedCallbacks.onToolActivity(HERMES_ACTIVITY_LABEL);
    let task: HermesTaskHandle | null = null;
    deadline = setTimeout(() => {
      fail(TURN_TIMEOUT_MESSAGE);
      task?.cancel();
    }, MAX_TURN_MS_HERMES);
    task = startHermesTask(delegation, text, {
      onTextDelta: (_delta, textSoFar) => {
        if (!finished) filter.relay(textSoFar, wrappedCallbacks);
      },
      onToolActivity: (label) => wrappedCallbacks.onToolActivity(label),
      onDone: (raw) => {
        if (!end()) return;
        const result = filter.finish(raw);
        if (options.existingTaskId && delegation.taskStore) {
          delegation.taskStore.markCompleted(options.existingTaskId, result.recordText, result.surface, task?.sessionId);
        }
        this.messages.push({ role: "assistant", content: result.recordText });
        wrappedCallbacks.onTextDelta("", result.displayText);
        if (result.surface) wrappedCallbacks.onSurface(result.surface, task?.sessionId);
        wrappedCallbacks.onTurnDone({ stopReason: "end_turn" });
      },
      onError: fail,
    }, options);
    if (generation !== this.turnGeneration || !this.turnHandle) return;
    this.turnHandle = {
      cancel: () => {
        stop();
        task.cancel();
      },
      detachToBackground: () => {
        if (!end()) return false;
        task.detach();
        this.messages.push({ role: "assistant", content: HERMES_DETACHED_REPLY });
        wrappedCallbacks.onTurnMeta?.({ backgrounded: true });
        wrappedCallbacks.onTextDelta("", HERMES_DETACHED_REPLY);
        wrappedCallbacks.onTurnDone({ stopReason: "end_turn" });
        return true;
      },
    };
    wrappedCallbacks.onBackgroundAvailable();
  }

  cancel(): void {
    if (!this.turnHandle) return;
    ++this.turnGeneration;
    this.turnHandle.cancel();
    this.turnHandle = null;
    const reply = this.transcript[this.transcript.length - 1];
    if (reply?.role === "assistant" && reply.text) {
      this.messages.push({ role: "assistant", content: reply.text });
    }
    this.status = "Cancelled";
    this.flushBackgroundReplies();
    this.changed();
  }

  /**
   * End the in-flight turn now, letting its Hermes delegation finish in the
   * background. False when the turn isn't waiting on Hermes.
   */
  detachToBackground(): boolean {
    return this.turnHandle?.detachToBackground?.() ?? false;
  }

  /**
   * Record a background Hermes run's reply (or error) in the conversation:
   * a note naming the task, then the reply as the assistant's. Held until any
   * in-flight turn ends, so it never lands inside that turn's tool exchange.
   */
  appendBackgroundReply(
    task: string,
    reply: string,
    surface: AgentSurfaceSpec | null = null,
    sessionId?: string,
  ): void {
    this.pendingBackgroundReplies.push({ task, reply, surface, sessionId });
    if (this.turnHandle) return;
    this.flushBackgroundReplies();
    this.changed();
  }

  private flushBackgroundReplies(): void {
    if (!this.pendingBackgroundReplies.length) return;
    const surfaces: Array<{ surface: AgentSurfaceSpec; sessionId?: string }> = [];
    for (const { task, reply, surface, sessionId, started } of this.pendingBackgroundReplies.splice(0)) {
      this.transcript.push({ role: "assistant", text: reply });
      // Avoid two adjacent user messages after a cancelled/errored turn with no partial text.
      if (this.messages.length && this.messages[this.messages.length - 1]!.role === "user") {
        this.messages.push({ role: "assistant", content: CANCELLED_TURN_PLACEHOLDER });
      }
      this.messages.push(
        { role: "user", content: started ? `(Background task for Hermes started: ${task})` : buildHermesBackgroundNote(task) },
        { role: "assistant", content: reply },
      );
      if (surface) surfaces.push({ surface, sessionId });
    }
    this.trimHistory();
    for (const { surface, sessionId } of surfaces) {
      this.hooks.onBackgroundSurface?.(surface, sessionId);
    }
  }

  /** Shared stream and Activity hooks. Direct Hermes never receives a delegate tool. */
  private hermesDelegation(ctx: AssistantContext, sessionIdOverride?: string): HermesDelegation | undefined {
    if (this.config.kind !== "direct") return undefined;
    const direct = this.config.llm.provider === "hermes";
    const target = direct ? this.config.llm : this.config.hermesDelegation;
    if (!target?.baseUrl) return undefined;
    const onConfirm = this.hooks.onConfirmationRequired;
    return {
      baseUrl: target.baseUrl,
      apiKey: target.apiKey,
      sessionId: sessionIdOverride || this.hermesSessionId,
      conversationId: this.hooks.conversationId,
      system: direct && !sessionIdOverride ? HERMES_SYSTEM_PROMPT : buildHermesDelegationSystemPrompt(ctx),
      taskStore: this.hooks.taskStore,
      confirmConsequential: !direct && this.config.hermesDelegation?.confirmConsequential === true,
      ...(onConfirm
        ? {
            onConfirmationRequired: (req) =>
              onConfirm({ ...req, conversationId: this.hooks.conversationId ?? "" }),
          }
        : {}),
      onBackgroundComplete: (task, reply, surface, sessionId) =>
        this.appendBackgroundReply(task, reply, surface, sessionId),
    };
  }

  private buildToolDefinitions(extraTools: readonly DelegateToolSpec[] = []): LlmToolDefinition[] {
    this.toolNameMap.clear();
    const isLocal = this.config.kind === "direct" && this.config.llm.provider === "local";
    const registryTools: DelegateToolSpec[] = isLocal
      ? this.registry.listTools().filter((spec) => !spec.name.startsWith(UI_TOOL_PREFIX))
      : this.registry.listTools();
    return registryTools.concat(extraTools).map((spec) => {
      const apiName = this.toApiToolName(spec.name);
      this.toolNameMap.set(apiName, spec.name);
      return { name: apiName, description: spec.description, input_schema: spec.inputSchema };
    });
  }

  /** Convert a canonical registry name to a provider-legal tool name. */
  private toApiToolName(name: string): string {
    let base = name.replace(/[^a-zA-Z0-9_-]/g, "_");
    if (base.length > MAX_API_TOOL_NAME_LENGTH) {
      // Keep the start (the namespace) and the end (the tool's own name). The
      // hash of the whole name keeps shortened names distinct and stable.
      const hash = fnv32(name).toString(16).padStart(8, "0");
      const tail = MAX_API_TOOL_NAME_LENGTH - SHORTENED_TOOL_NAME_HEAD - hash.length - 2;
      base = `${base.slice(0, SHORTENED_TOOL_NAME_HEAD)}_${hash}_${base.slice(-tail)}`;
    }
    // Disambiguate the rare case where two canonical names sanitize alike.
    let apiName = base;
    for (let i = 2; this.toolNameMap.has(apiName); i++) {
      const suffix = `_${i}`;
      apiName = base.slice(0, MAX_API_TOOL_NAME_LENGTH - suffix.length) + suffix;
    }
    return apiName;
  }

  private trimHistory(): void {
    if (this.messages.length <= MAX_HISTORY_MESSAGES) return;
    // Drop whole messages from the head. A leading orphan tool_result (whose
    // tool_use we trimmed) would be rejected by the API, so skip past any
    // tool_result-only user message left at the front.
    const overflow = this.messages.length - MAX_HISTORY_MESSAGES;
    this.messages.splice(0, overflow);
    while (this.messages.length && startsWithToolResult(this.messages[0]!)) {
      this.messages.shift();
    }
  }
}

function startsWithToolResult(message: LlmMessage): boolean {
  return (
    Array.isArray(message.content) &&
    message.content.length > 0 &&
    message.content[0]!.type === "tool_result"
  );
}

/** FNV-1a over UTF-16 code units: a small stable hash for shortened tool names. */
function fnv32(text: string): number {
  let hash = 2166136261;
  for (let i = 0; i < text.length; i++) {
    hash ^= text.charCodeAt(i);
    hash = Math.imul(hash, 16777619);
  }
  return hash >>> 0;
}
