import { HERMES_AGENT_MODEL, streamHermesChat } from "../native/hermes";
import { dismissAmbientCard, postAmbientCard } from "../ui/shell/ambient-cards";
import {
  isApprovalCardSurface,
  summarizeAgentSurface,
  surfaceReply,
  type AgentSurfaceSpec,
} from "./agent-surface";
import type { BackgroundTaskSource, BackgroundTaskStore } from "./background-tasks";
import { formatToolActivityLabel } from "./progress-labels";
import { stripHudMarkdown } from "./hud-text";
import type { ToolSpec } from "./tool-registry";

/**
 * Hermes delegation: a fast front-desk model keeps Faceclaw's own tools and
 * hands harder work (accounts, messaging, bookings, memory, multi-step tasks)
 * to the user's Hermes agent through one tool, hermes.delegate. The direct
 * backend runs it in one of two ways:
 *
 * - foreground: Hermes's reply streams straight to the glasses as the end of
 *   the turn, with no second front-desk call to restate it. The user can
 *   detach it into the background mid-run;
 * - background: the turn ends at once and the run finishes on its own, posting
 *   an ambient card and appending its reply to the conversation.
 */

export const HERMES_DELEGATE_TOOL_NAME = "hermes.delegate";

/**
 * Hermes runs whole multi-tool agent tasks in one request, and dropping the
 * stream interrupts the run on the server, so its cap is only a backstop. A
 * dead server is caught sooner: Hermes sends keepalives every 10s, and both
 * transports fail a stream that goes quiet for 180s.
 */
export const MAX_TURN_MS_HERMES = 20 * 60 * 1000;

/** The overlay's status while a turn waits on Hermes. */
export const HERMES_ACTIVITY_LABEL = "Hermes";

/** The spoken-turn replies that end a turn whose Hermes run continues on its own. */
export const HERMES_BACKGROUND_REPLY = "Sent to Hermes. I'll notify you when it's done.";
export const HERMES_DETACHED_REPLY = "Continuing in background. I'll notify you when Hermes finishes.";
/** What the front-desk model sees as the tool result for those runs. */
export const HERMES_BACKGROUND_TOOL_RESULT = "Hermes is working on this in the background; its reply will be added to the conversation when it finishes.";

const HERMES_TIMEOUT_MESSAGE = "Hermes: the task took too long";
export const HERMES_SESSION_BUSY_MESSAGE = "Hermes is still working on that session. Try again in a moment.";

/** Ambient card shown when a background run finishes. */
const HERMES_CARD_TTL_MS = 30_000;
const HERMES_CARD_TITLE = "Hermes";
const HERMES_APPROVAL_CARD_TITLE = "Approval ready";
const HERMES_CARD_FAILED_TITLE = "Hermes failed";
/** The chrome paints at most this many detail lines per card (AMBIENT_MAX_LINES_PER_CARD). */
const HERMES_CARD_MAX_LINES = 3;
/** Roughly what fits on one card line; the chrome truncates any overflow to the pixel. */
const HERMES_CARD_LINE_CHARS = 34;
const ELLIPSIS = "…";

/**
 * Hermes rejects a second concurrent run on one server-side session
 * (admission_conflict). A run that starts while the conversation's session is
 * busy gets its own session: the base ID plus this suffix and a sequence number.
 */
const CONCURRENT_SESSION_SUFFIX = "-bg-";

/** A tool the backend offers alongside the registry's, named and described the same way. */
export type DelegateToolSpec = Pick<ToolSpec, "name" | "description" | "inputSchema">;

export const HERMES_DELEGATE_TOOL_SPEC: DelegateToolSpec = {
  name: HERMES_DELEGATE_TOOL_NAME,
  description:
    "Hand a task to the user's Hermes agent, which has their accounts, messaging, bookings, memory and multi-step tools. " +
    "Hermes's reply is shown to the user directly.",
  inputSchema: {
    type: "object",
    properties: {
      task: {
        type: "string",
        description: "A self-contained instruction for Hermes, with pronouns and references from the conversation resolved.",
      },
      background: {
        type: "boolean",
        description: "True for slow or multi-step tasks (sending messages, booking tickets, research): Hermes works on it asynchronously and the user is notified when it finishes.",
      },
      confirm: {
        type: "boolean",
        description: "True when the task has real-world side effects (sending messages, booking, buying, deleting, or changing external accounts) and should be reviewed by the user before dispatch.",
      },
    },
    required: ["task"],
  },
};

export type DelegationConfirmationRequest = {
  task: string;
  background: boolean;
  reason: string;
  sessionId: string;
};

/** What a delegated run needs, supplied by the session for each turn. */
export type HermesDelegation = {
  baseUrl: string;
  apiKey: string;
  /** The conversation's server-side Hermes session. */
  sessionId: string;
  /** Conversation ID in AssistantConversations for durable Activity linking. */
  conversationId?: string;
  /** HERMES_SYSTEM_PROMPT plus the device context. */
  system: string;
  /**
   * A background (or detached) run finished: `text` is its reply (a surface
   * in it summarized), or the error; `surface` is the surface it drew, if any,
   * along with the Hermes `sessionId` that drew it.
   */
  onBackgroundComplete: (task: string, text: string, surface?: AgentSurfaceSpec | null, sessionId?: string) => void;
  /** Durable background task store; when supplied, background/detached runs are tracked persistently. */
  taskStore?: BackgroundTaskStore;
  /** Gate consequential delegations behind a client-side review card before dispatch. */
  confirmConsequential?: boolean;
  /** Build & register a pending confirmation card; returns the task id and card to display. */
  onConfirmationRequired?: (request: DelegationConfirmationRequest) => {
    taskId: string;
    surface: AgentSurfaceSpec;
  };
};

export type HermesDelegateRequest = { task: string; background: boolean; confirm: boolean };

/** The tool call's arguments, or null without a task. */
export function parseHermesDelegateInput(input: unknown): HermesDelegateRequest | null {
  const args = (input ?? {}) as { task?: unknown; background?: unknown; confirm?: unknown };
  const task = typeof args.task === "string" ? args.task.trim() : "";
  return task ? { task, background: args.background === true, confirm: args.confirm === true } : null;
}

export type HermesTaskSink = {
  onTextDelta: (delta: string, textSoFar: string) => void;
  onToolActivity?: (label: string) => void;
  onDone: (reply: string, stopReason?: string) => void;
  onError: (message: string) => void;
};

export type HermesTaskHandle = {
  /** The Hermes server-side session ID assigned to this run. */
  readonly sessionId: string;
  /** Durable task id in BackgroundTaskStore once tracked, if any. */
  readonly taskId?: string;
  /** Stop the run (aborting the Hermes request). */
  cancel(): void;
  /** Keep the run going without its foreground listener; it reports like a background run. */
  detach(): void;
};

export type StartHermesTaskOptions = {
  /**
   * Require this exact sessionId (e.g. a UI tap-back to the session that drew
   * the surface). If busy, fails immediately with HERMES_SESSION_BUSY_MESSAGE
   * instead of forking onto a fresh session that hasn't seen the surface.
   */
  requireSession?: boolean;
  /** Reuse an already-created durable task record (e.g. confirmed or retried from Activity). */
  existingTaskId?: string;
  /** Origin recorded on the durable task when backgrounded or detached. */
  source?: BackgroundTaskSource;
};

const busySessions = new Set<string>();
export function isHermesSessionBusy(sessionId: string): boolean {
  return busySessions.has(sessionId);
}
let taskSequence = 0;

/** Run a task on Hermes, reporting to `sink` until detached. */
export function startHermesTask(
  delegation: HermesDelegation,
  task: string,
  sink: HermesTaskSink,
  options: StartHermesTaskOptions = {},
): HermesTaskHandle {
  const sequence = ++taskSequence;
  if (options.requireSession && busySessions.has(delegation.sessionId)) {
    const busySessionId = delegation.sessionId;
    setTimeout(() => sink.onError(HERMES_SESSION_BUSY_MESSAGE), 0);
    return { sessionId: busySessionId, cancel: () => {}, detach: () => {} };
  }
  const sessionId = busySessions.has(delegation.sessionId)
    ? `${delegation.sessionId}${CONCURRENT_SESSION_SUFFIX}${sequence}`
    : delegation.sessionId;
  busySessions.add(sessionId);
  const startedAtMs = Date.now();
  let listener = sink;
  let finished = false;
  let deadline: ReturnType<typeof setTimeout> | null = null;
  let liveStep = "";
  let trackedTaskId: string | undefined = options.existingTaskId;
  const cardId = `hermes-${sequence}`;
  const finish = (): boolean => {
    if (finished) return false;
    finished = true;
    busySessions.delete(sessionId);
    if (deadline !== null) clearTimeout(deadline);
    deadline = null;
    return true;
  };

  const stream = streamHermesChat({
    baseUrl: delegation.baseUrl,
    apiKey: delegation.apiKey,
    sessionId,
    model: HERMES_AGENT_MODEL,
    system: delegation.system,
    messages: [{ role: "user", content: task }],
    onTextDelta: (delta, textSoFar) => {
      if (!finished) listener.onTextDelta(delta, textSoFar);
    },
    onToolActivity: (label) => {
      if (finished) return;
      liveStep = formatToolActivityLabel(label);
      if (trackedTaskId) delegation.taskStore?.setLiveStep(trackedTaskId, liveStep);
      listener.onToolActivity?.(label);
    },
    onDone: (result) => {
      if (finish()) listener.onDone(result.text, result.stopReason ?? "end_turn");
    },
    onError: (message) => {
      if (finish()) listener.onError(message);
    },
  });

  const cancelStream = () => {
    if (finish()) {
      stream.cancel();
      dismissAmbientCard?.(cardId);
    }
  };

  if (trackedTaskId && delegation.taskStore) {
    delegation.taskStore.markRunning(trackedTaskId, {
      hermesSessionId: sessionId,
      background: false,
      source: options.source ?? "hermes-delegate",
    });
    delegation.taskStore.attachLiveCancel(trackedTaskId, () => {
      if (finished) return;
      cancelStream();
      sink.onError("Cancelled.");
    });
  }

  return {
    sessionId,
    get taskId() {
      return trackedTaskId;
    },
    cancel: () => {
      cancelStream();
      if (trackedTaskId && delegation.taskStore) {
        delegation.taskStore.cancelTask(trackedTaskId);
      }
    },
    detach: () => {
      if (finished || deadline !== null) return;
      const store = delegation.taskStore;
      if (store) {
        if (trackedTaskId) {
          store.markRunning(trackedTaskId, {
            hermesSessionId: sessionId,
            background: true,
            source: options.source ?? "hermes-detached",
          });
        } else {
          trackedTaskId = store.createTask({
            task,
            startedAtMs,
            status: "running",
            source: options.source ?? "hermes-detached",
            conversationId: delegation.conversationId ?? "",
            hermesSessionId: sessionId,
            background: true,
          }).id;
        }
        if (liveStep) store.setLiveStep(trackedTaskId, liveStep);
        store.attachLiveCancel(trackedTaskId, cancelStream);
      }
      listener = backgroundSink(delegation, task, cardId, sessionId, trackedTaskId);
      // Carry over the remaining budget from when the task actually started.
      const remainingMs = Math.max(0, MAX_TURN_MS_HERMES - (Date.now() - startedAtMs));
      deadline = setTimeout(() => {
        if (!finish()) return;
        stream.cancel();
        listener.onError(HERMES_TIMEOUT_MESSAGE);
      }, remainingMs);
    },
  };
}

/** Start a task that reports only through an ambient card, Activity, and the conversation. */
export function startHermesBackgroundTask(
  delegation: HermesDelegation,
  task: string,
  options: StartHermesTaskOptions = {},
): HermesTaskHandle {
  const handle = startHermesTask(
    delegation,
    task,
    { onTextDelta: () => {}, onDone: () => {}, onError: () => {} },
    { ...options, source: options.source ?? "hermes-delegate" },
  );
  handle.detach();
  return handle;
}

function backgroundSink(
  delegation: HermesDelegation,
  task: string,
  cardId: string,
  sessionId: string,
  trackedTaskId?: string,
): HermesTaskSink {
  const report = (
    title: string,
    text: string,
    failed: boolean,
    cardText = text,
    surface: AgentSurfaceSpec | null = null,
  ) => {
    if (trackedTaskId && delegation.taskStore) {
      if (failed) delegation.taskStore.markFailed(trackedTaskId, text, sessionId);
      else delegation.taskStore.markCompleted(trackedTaskId, text, surface, sessionId);
    }
    postAmbientCard({
      id: cardId,
      source: "hermes",
      ...(trackedTaskId ? { taskId: trackedTaskId } : {}),
      title,
      lines: wrapCardLines(cardText),
      expiresAtMs: Date.now() + HERMES_CARD_TTL_MS,
    });
    delegation.onBackgroundComplete(task, text, surface, sessionId);
  };
  return {
    onTextDelta: () => {},
    onDone: (text) => {
      const reply = surfaceReply(text);
      const isApproval = isApprovalCardSurface(reply.surface);
      const summary = reply.surface ? summarizeAgentSurface(reply.surface) : reply.recordText;
      report(
        isApproval ? HERMES_APPROVAL_CARD_TITLE : HERMES_CARD_TITLE,
        reply.recordText,
        false,
        isApproval ? `${summary} — Open Activity` : reply.displayText.trim() || summary,
        reply.surface,
      );
    },
    onError: (message) => report(HERMES_CARD_FAILED_TITLE, message, true),
  };
}

/** Word-wrap `text` into the card's few lines, ending in an ellipsis when cut. */
export function wrapCardLines(text: string): string[] {
  const words = stripHudMarkdown(text).replace(/\s+/g, " ").trim().split(" ").filter(Boolean);
  const lines: string[] = [];
  let line = "";
  for (const word of words) {
    if (line && line.length + 1 + word.length > HERMES_CARD_LINE_CHARS) {
      lines.push(line);
      line = "";
      if (lines.length === HERMES_CARD_MAX_LINES) break;
    }
    line = line ? `${line} ${word}` : word;
  }
  if (line && lines.length < HERMES_CARD_MAX_LINES) {
    lines.push(line);
  } else if (lines.length === HERMES_CARD_MAX_LINES) {
    lines[lines.length - 1] += ELLIPSIS;
  }
  return lines;
}
