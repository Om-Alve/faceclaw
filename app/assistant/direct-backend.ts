import { streamAnthropicMessage } from "../native/anthropic";
import { streamHermesChat } from "../native/hermes";
import { streamLocalModel } from "../native/local-llm";
import { streamOpenAiResponse } from "../native/openai";
import { streamOpenAiCompatibleChat } from "../native/openai-chat";
import type {
  LlmContentBlock,
  LlmMessage,
  LlmStreamHandle,
  LlmStreamOptions,
  LlmToolDefinition,
} from "./llm-protocol";
import {
  HERMES_ACTIVITY_LABEL,
  HERMES_BACKGROUND_REPLY,
  HERMES_BACKGROUND_TOOL_RESULT,
  HERMES_DELEGATE_TOOL_NAME,
  HERMES_DELEGATE_TOOL_SPEC,
  HERMES_DETACHED_REPLY,
  MAX_TURN_MS_HERMES,
  parseHermesDelegateInput,
  startHermesBackgroundTask,
  startHermesTask,
  type DelegateToolSpec,
  type HermesDelegation,
  type HermesTaskHandle,
} from "./hermes-delegation";
import { SurfaceStreamFilter, type AgentSurfaceSpec } from "./agent-surface";
import { classifyHermesDelegation } from "./delegation-guard";
import type { AssistantProvider } from "./models";
import type { ToolRegistry } from "./tool-registry";
import type { AssistantTurnCallbacks, AssistantTurnHandle } from "./types";

/**
 * The on-phone agent loop: stream a reply, and while the model asks for tools,
 * execute them through the registry and feed the results back until it stops.
 * History lives in the AssistantSession; this backend appends the assistant
 * and tool-result messages to the array it is handed.
 */

/** Safety caps so a tool-thrashing model can't loop or run forever. */
const MAX_ITERATIONS = 8;
/** The on-phone model is slower per step and unreliable on long tool chains. */
const MAX_ITERATIONS_LOCAL = 4;
const MAX_TURN_MS = 2 * 60 * 1000;

export type DirectTurnOptions = {
  provider: AssistantProvider;
  apiKey: string;
  model: string;
  effort?: "low" | "medium" | "high";
  /** Hermes: the API root, and the server-side session this conversation maps to. */
  baseUrl?: string;
  /** Venice-only web search for this interactive turn. */
  webSearch?: boolean;
  sessionId?: string;
  system: string;
  /** Owned by the session; this loop appends assistant + tool_result messages. */
  messages: LlmMessage[];
  /**
   * Build the tool list for the next request. Called once per loop iteration so
   * the set reflects apps opening/closing and foreground changes mid-turn; it
   * also refreshes the session's api-name map that resolveToolName reads.
   * extraTools are the backend's own (hermes.delegate), named like registry tools.
   */
  buildTools: (extraTools?: readonly DelegateToolSpec[]) => LlmToolDefinition[];
  registry: ToolRegistry;
  /** Map an API tool name (as the model calls it) back to its registry name. */
  resolveToolName: (apiName: string) => string;
  callbacks: AssistantTurnCallbacks;
  /** Set when the model may hand tasks to Hermes (see hermes-delegation.ts). */
  hermesDelegation?: HermesDelegation;
};

export class DirectAssistantBackend {
  runTurn(options: DirectTurnOptions): AssistantTurnHandle {
    const startMs = Date.now();
    let cancelled = false;
    let streamHandle: LlmStreamHandle | null = null;
    let priorText = "";
    let deadline: ReturnType<typeof setTimeout> | null = null;
    const clearDeadline = () => { if (deadline !== null) clearTimeout(deadline); deadline = null; };
    // A foreground Hermes delegation in flight, and how to end the turn on its reply.
    let hermesTask: HermesTaskHandle | null = null;
    let finishHandoff: ((toolResult: string, reply: string) => void) | null = null;

    const finishError = (message: string) => {
      if (cancelled) return;
      cancelled = true;
      clearDeadline(); streamHandle?.cancel(); streamHandle = null;
      hermesTask?.cancel(); hermesTask = null;
      options.callbacks.onError(message);
    };

    /**
     * End the turn with a hermes.delegate call: record its result and the
     * reply as the model's own answer, so the history stays valid for every
     * provider and the next turn sees what Hermes said.
     */
    const handOff = (
      toolResults: LlmContentBlock[],
      delegateCall: Extract<LlmContentBlock, { type: "tool_use" }>,
      request: { task: string; background: boolean; confirm?: boolean },
      delegation: HermesDelegation,
    ) => {
      // reply is recorded; display (default reply) is what the glasses show.
      const end = (
        toolResult: string,
        reply: string,
        display = reply,
        surface: AgentSurfaceSpec | null = null,
        hermesSessionId?: string,
      ) => {
        hermesTask = null; finishHandoff = null;
        toolResults.push({ type: "tool_result", tool_use_id: delegateCall.id, content: toolResult });
        options.messages.push({ role: "user", content: toolResults });
        options.messages.push({ role: "assistant", content: [{ type: "text", text: reply }] });
        clearDeadline();
        options.callbacks.onTextDelta("", priorText + display);
        if (surface) options.callbacks.onSurface?.(surface, hermesSessionId);
        options.callbacks.onTurnDone({ stopReason: "end_turn" });
      };
      if (delegation.confirmConsequential && delegation.onConfirmationRequired) {
        const classification = classifyHermesDelegation(request.task, request.confirm === true);
        if (classification.consequential) {
          const pending = delegation.onConfirmationRequired({
            task: request.task,
            background: request.background,
            reason: classification.reason ?? "Consequential action",
            sessionId: delegation.sessionId,
          });
          options.callbacks.onTurnMeta?.({ awaitingConfirmationTaskId: pending.taskId });
          end(
            "Awaiting user confirmation before sending to Hermes.",
            "Review and confirm before sending to Hermes.",
            "",
            pending.surface,
            undefined,
          );
          return;
        }
      }
      if (request.background) {
        startHermesBackgroundTask(delegation, request.task);
        options.callbacks.onTurnMeta?.({ backgrounded: true });
        end(HERMES_BACKGROUND_TOOL_RESULT, HERMES_BACKGROUND_REPLY);
        return;
      }
      options.callbacks.onToolActivity(HERMES_ACTIVITY_LABEL);
      clearDeadline();
      deadline = setTimeout(() => finishError("Assistant stopped: turn took too long"), MAX_TURN_MS_HERMES);
      finishHandoff = end;
      const filter = new SurfaceStreamFilter();
      hermesTask = startHermesTask(delegation, request.task, {
        onTextDelta: (_delta, textSoFar) => {
          if (!cancelled) filter.relay(textSoFar, options.callbacks, priorText);
        },
        onToolActivity: (label) => {
          if (!cancelled) options.callbacks.onToolActivity(label);
        },
        onDone: (text) => {
          if (cancelled) return;
          const reply = filter.finish(text);
          const taskSessionId = hermesTask?.sessionId;
          end(reply.recordText, reply.recordText, reply.displayText, reply.surface, taskSessionId);
        },
        onError: (message) => {
          hermesTask = null;
          finishError(message);
        },
      });
      options.callbacks.onBackgroundAvailable?.();
    };

    const maxIterations = options.provider === "local" ? MAX_ITERATIONS_LOCAL : MAX_ITERATIONS;
    const maxTurnMs = options.provider === "hermes" ? MAX_TURN_MS_HERMES : MAX_TURN_MS;
    const runIteration = (iteration: number): void => {
      if (cancelled) return;
      if (iteration >= maxIterations) {
        finishError("Assistant stopped: too many tool steps");
        return;
      }
      if (Date.now() - startMs > maxTurnMs) {
        finishError("Assistant stopped: turn took too long");
        return;
      }

      // Hermes may answer with a faceclaw-ui block, kept off the streamed text.
      const surfaceFilter = options.provider === "hermes" ? new SurfaceStreamFilter() : null;
      let surface: AgentSurfaceSpec | null = null;
      const streamOptions: LlmStreamOptions & { webSearch?: boolean } = {
        apiKey: options.apiKey,
        model: options.model,
        system: options.system,
        effort: options.effort,
        webSearch: options.webSearch,
        messages: options.messages,
        // Hermes runs its own tools; Faceclaw's are not offered to it.
        tools: options.provider === "hermes" ? []
          : options.hermesDelegation ? options.buildTools([HERMES_DELEGATE_TOOL_SPEC]) : options.buildTools(),
        onTextDelta: (delta, textSoFar) => {
          if (cancelled) return;
          if (surfaceFilter) surfaceFilter.relay(textSoFar, options.callbacks, priorText);
          else options.callbacks.onTextDelta(delta, priorText + textSoFar);
        },
        onDone: (result) => {
          streamHandle = null;
          if (cancelled) return;
          if (result.stopReason === "refusal") {
            finishError("The assistant declined this request");
            return;
          }
          const reply = surfaceFilter?.finish(result.text);
          surface = reply?.surface ?? null;
          const fullText = priorText + (reply ? reply.displayText : result.text);
          options.callbacks.onTextDelta("", fullText);
          priorText = fullText ? `${fullText}\n\n` : "";
          // Record what the model produced this iteration (a surface as its summary).
          const assistantContent: LlmContentBlock[] = reply && reply.recordText !== result.text
            ? [{ type: "text", text: reply.recordText }]
            : result.content.length
            ? result.content
            : [{ type: "text", text: result.text }];
          options.messages.push({ role: "assistant", content: assistantContent });

          const toolUses = assistantContent.filter(
            (block): block is Extract<LlmContentBlock, { type: "tool_use" }> =>
              block.type === "tool_use",
          );
          if (result.stopReason !== "tool_use" || toolUses.length === 0) {
            clearDeadline();
            if (surface) options.callbacks.onSurface?.(surface, options.provider === "hermes" ? options.sessionId : undefined);
            options.callbacks.onTurnDone({ stopReason: result.stopReason });
            return;
          }
          // Native tools run first; a hermes.delegate call then ends the turn.
          const delegation = options.hermesDelegation;
          const delegateCalls = delegation
            ? toolUses.filter((toolUse) => options.resolveToolName(toolUse.name) === HERMES_DELEGATE_TOOL_NAME)
            : [];
          const delegateCall = delegateCalls[0];
          const extraDelegateCalls = delegateCalls.slice(1);
          const nativeCalls = delegateCalls.length
            ? toolUses.filter((toolUse) => !delegateCalls.includes(toolUse))
            : toolUses;
          void this.runToolCalls(nativeCalls, options, () => cancelled)
            .then((toolResults) => {
              for (const extra of extraDelegateCalls) {
                toolResults.push({
                  type: "tool_result",
                  tool_use_id: extra.id,
                  content: "Only one hermes.delegate call is supported per step.",
                  is_error: true,
                });
              }
              if (delegateCall) {
                const request = parseHermesDelegateInput(delegateCall.input);
                if (request && !cancelled) {
                  handOff(toolResults, delegateCall, request, delegation);
                  return;
                }
                toolResults.push({
                  type: "tool_result",
                  tool_use_id: delegateCall.id,
                  content: cancelled ? "Cancelled" : "A task is required",
                  is_error: true,
                });
              }
              // Always record the results, even if cancelled mid-flight: an
              // assistant tool_use with no matching tool_result would make the
              // next turn's request invalid. Only the loop continuation is gated.
              options.messages.push({ role: "user", content: toolResults });
              if (cancelled) return;
              runIteration(iteration + 1);
            })
            .catch((error) => {
              finishError(`Tool execution failed: ${String((error as Error)?.message ?? error)}`);
            });
        },
        onError: (message) => {
          streamHandle = null;
          finishError(message);
        },
      };
      streamHandle =
        options.provider === "hermes"
          ? streamHermesChat({
              ...streamOptions,
              baseUrl: options.baseUrl ?? "",
              sessionId: options.sessionId ?? "",
              onToolActivity: (label) => { if (!cancelled) options.callbacks.onToolActivity(label); },
            })
          : options.provider === "openai-compatible"
          ? streamOpenAiCompatibleChat({ ...streamOptions, baseUrl: options.baseUrl ?? "" })
          : options.provider === "openai"
          ? streamOpenAiResponse(streamOptions)
          : options.provider === "local"
            ? streamLocalModel(streamOptions)
            : streamAnthropicMessage(streamOptions);
    };

    deadline = setTimeout(() => finishError("Assistant stopped: turn took too long"), maxTurnMs);
    runIteration(0);

    return {
      cancel: () => {
        cancelled = true;
        clearDeadline();
        streamHandle?.cancel();
        streamHandle = null;
        hermesTask?.cancel();
        hermesTask = null;
      },
      detachToBackground: () => {
        if (cancelled || !hermesTask || !finishHandoff) return false;
        hermesTask.detach();
        options.callbacks.onTurnMeta?.({ backgrounded: true });
        finishHandoff(HERMES_BACKGROUND_TOOL_RESULT, HERMES_DETACHED_REPLY);
        return true;
      },
    };
  }

  private async runToolCalls(
    toolUses: Array<Extract<LlmContentBlock, { type: "tool_use" }>>,
    options: DirectTurnOptions,
    isCancelled: () => boolean,
  ): Promise<LlmContentBlock[]> {
    const results: LlmContentBlock[] = [];
    for (const toolUse of toolUses) {
      if (isCancelled()) {
        results.push({ type: "tool_result", tool_use_id: toolUse.id, content: "Cancelled", is_error: true });
        continue;
      }
      const canonicalName = options.resolveToolName(toolUse.name);
      options.callbacks.onToolActivity(canonicalName);
      const result = await options.registry.callTool(canonicalName, toolUse.input);
      const content = result.ok ? result.content ?? "" : result.error ?? "Tool error";
      results.push({
        type: "tool_result",
        tool_use_id: toolUse.id,
        content,
        is_error: !result.ok,
      });
    }
    return results;
  }
}
