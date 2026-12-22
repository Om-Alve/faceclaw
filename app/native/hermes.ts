import type { LlmStreamHandle, LlmStreamOptions } from "../assistant/llm-protocol";
import { HermesStepFilter, hermesToolStep } from "../assistant/hermes-steps";
import { openSseRequest, type SseListener } from "./sse";

/**
 * Streaming client for a Hermes Agent gateway's OpenAI-compatible API server
 * (POST {baseUrl}/chat/completions). Hermes is an agent with its own tools and
 * memory, so only the latest user message is sent: the X-Hermes-Session-Id header
 * keeps the conversation on the server. Faceclaw's own tools are not offered.
 */

/** The model name Hermes's API server answers to. */
export const HERMES_AGENT_MODEL = "hermes-agent";

export type HermesStreamOptions = LlmStreamOptions & {
  baseUrl: string;
  sessionId: string;
  /** Optional live step status reported while Hermes runs its tools or reasons. */
  onToolActivity?: (label: string) => void;
};

/** Tailscale CGNAT IPv4 range: 100.64.0.0/10 (second octet 64..127). */
const TAILSCALE_CGNAT_FIRST_OCTET = 100;
const TAILSCALE_CGNAT_MIN_SECOND = 64;
const TAILSCALE_CGNAT_MAX_SECOND = 127;

/** Whether `url` points at a Tailscale CGNAT IP (100.64.0.0/10) or `.ts.net` MagicDNS host. */
export function isTailscaleUrl(url: string): boolean {
  const match = /^https?:\/\/([^/:?#]+)/i.exec(url.trim());
  if (!match) return false;
  const host = match[1]!.toLowerCase();
  if (host.endsWith(".ts.net")) return true;
  const ipv4 = /^(\d{1,3})\.(\d{1,3})\.(\d{1,3})\.(\d{1,3})$/.exec(host);
  if (!ipv4) return false;
  const first = Number(ipv4[1]);
  const second = Number(ipv4[2]);
  const third = Number(ipv4[3]);
  const fourth = Number(ipv4[4]);
  if (third > 255 || fourth > 255) return false;
  return first === TAILSCALE_CGNAT_FIRST_OCTET &&
    second >= TAILSCALE_CGNAT_MIN_SECOND &&
    second <= TAILSCALE_CGNAT_MAX_SECOND;
}

/** The API root from what a user typed: adds /v1 to a bare host. Empty when unusable. */
export function normalizeHermesUrl(input: string): string {
  let url = input.trim().replace(/\/+$/, "");
  if (!/^https?:\/\/[^/\s]+/i.test(url)) return "";
  url = url.replace(/\/chat\/completions$/i, "");
  if (/^https?:\/\/[^/]+$/i.test(url)) url += "/v1";
  return url;
}

/** The Hermes server's `/health` endpoint derived from a configured Hermes URL. */
export function hermesHealthUrl(input: string): string {
  const normalized = normalizeHermesUrl(input);
  if (!normalized) return "";
  return normalized.replace(/\/v1$/i, "") + "/health";
}

/** The optional Twilight `/now` endpoint derived from the same base host. */
export function hermesNowUrl(input: string): string {
  const normalized = normalizeHermesUrl(input);
  if (!normalized) return "";
  return normalized.replace(/\/v1$/i, "") + "/now";
}

export function streamHermesChat(options: HermesStreamOptions): LlmStreamHandle {
  let request: { cancel(): void } | null = null;
  let settled = false;
  let text = "";
  let finishReason: string | null = null;
  let lastActivity = "";
  const emitActivity = (label: string) => {
    const clean = label.trim();
    if (!clean || clean === lastActivity) return;
    lastActivity = clean;
    options.onToolActivity?.(clean);
  };
  // The step Hermes last wrote stands until a tool it covers has finished;
  // a tool started after that without a new one is put into words instead.
  let stepStands = false;
  const steps = new HermesStepFilter((step) => {
    stepStands = true;
    emitActivity(step.includes(" ") ? step : `${step}...`);
  });
  const addText = (added: string) => {
    // Hermes opens its answer with blank lines after the reasoning or a step; drop them.
    const delta = text ? added : added.trimStart();
    if (!delta) return;
    text += delta;
    options.onTextDelta?.(delta, text);
  };
  /** Progress of a tool Hermes runs itself (its hermes.tool.progress event). */
  const toolProgress = (tool: string, status: unknown) => {
    addText(steps.flush());
    if (status === "completed") stepStands = false;
    else if (!stepStands) emitActivity(hermesToolStep(tool));
  };

  const fail = (message: string) => {
    if (settled) return;
    settled = true;
    request?.cancel();
    options.onError(message);
  };
  const done = () => {
    if (settled) return;
    addText(steps.flush());
    // A failed or interrupted run still ends with a finish chunk and [DONE]; the
    // chunk carries an error object only when Hermes has a message to show.
    if (finishReason === "error") {
      fail("Hermes: the agent run failed");
      return;
    }
    if (finishReason === "cancelled") {
      fail("Hermes: the agent run was interrupted");
      return;
    }
    if (!text) {
      fail("Hermes ended the turn without a reply");
      return;
    }
    settled = true;
    request?.cancel();
    options.onDone({ text, content: [{ type: "text", text }], stopReason: finishReason === "length" ? "max_tokens" : "end_turn" });
  };

  const baseUrl = normalizeHermesUrl(options.baseUrl);
  const last = [...options.messages].reverse().find((message) => message.role === "user");
  const prompt = typeof last?.content === "string" ? last.content : "";
  if (!baseUrl || !prompt) {
    setTimeout(() => fail(baseUrl ? "Nothing to send to Hermes" : "No Hermes URL set"), 0);
    return { cancel: () => { settled = true; } };
  }

  const messages = [
    ...(options.system ? [{ role: "system", content: options.system }] : []),
    { role: "user", content: prompt },
  ];
  const body = JSON.stringify({ model: options.model, stream: true, messages });
  const headers: Record<string, string> = { "Content-Type": "application/json", "X-Hermes-Session-Id": options.sessionId };
  if (options.apiKey.trim()) headers.Authorization = `Bearer ${options.apiKey.trim()}`;

  const listener: SseListener = {
    onLine: (line: string) => {
      if (settled || !line.startsWith("data:")) return;
      const payload = line.slice(5).trim();
      if (payload === "[DONE]") {
        done();
        return;
      }
      let event: any;
      try {
        event = JSON.parse(payload);
      } catch {
        return;
      }
      if (event?.error) {
        fail(`Hermes: ${String(event.error.message ?? event.error)}`);
        return;
      }
      if (typeof event?.tool === "string" && event.tool.trim()) {
        toolProgress(event.tool, event.status);
        return;
      }
      const choice = event?.choices?.[0];
      // Surface live tool/status progress when Hermes emits it during multi-step runs.
      const toolName = choice?.delta?.tool_calls?.[0]?.function?.name;
      const statusText = typeof event?.status === "string"
        ? event.status
        : typeof choice?.delta?.status === "string"
          ? choice.delta.status
          : "";
      if (statusText) {
        emitActivity(statusText);
      } else if (typeof toolName === "string" && toolName.trim()) {
        toolProgress(toolName, "running");
      } else if (!text && typeof choice?.delta?.reasoning_content === "string" && choice.delta.reasoning_content.trim()) {
        emitActivity("Thinking...");
      }
      // reasoning_content is the agent's thinking; only the answer goes to the glasses.
      if (typeof choice?.delta?.content === "string") addText(steps.push(choice.delta.content));
      if (choice?.finish_reason) finishReason = String(choice.finish_reason);
    },
    onHttpError: (code: number, errorBody: string) => fail(describeHttpError(Number(code), String(errorBody))),
    // Some servers close without [DONE] after the final chunk. Hermes always sends
    // a finish_reason, so a stream closed without one was cut off.
    onComplete: () => (finishReason ? done() : fail(text ? "Hermes: the reply was cut off" : "Hermes stream ended without a reply")),
    onFailure: (message: string) => {
      const detail = String(message);
      if (isTailscaleUrl(baseUrl)) {
        fail(`Hermes unreachable (Tailscale address — check Tailscale VPN on phone): ${detail}`);
      } else {
        fail(`Hermes connection failed: ${detail}`);
      }
    },
  };

  try {
    request = openSseRequest(`${baseUrl}/chat/completions`, body, headers, listener);
  } catch (error) {
    setTimeout(() => fail(`Hermes request failed: ${String((error as Error)?.message ?? error)}`), 0);
    return { cancel: () => { settled = true; } };
  }
  return {
    cancel: () => {
      settled = true;
      try {
        request?.cancel();
      } catch {
        // ignore
      }
    },
  };
}

function describeHttpError(code: number, body: string): string {
  if (code === 401 || code === 403) return "Hermes: the API server rejected the key";
  let detail = "";
  try {
    detail = String(JSON.parse(body)?.error?.message ?? "");
  } catch {
    // non-JSON error body
  }
  return `Hermes: HTTP ${code}${detail ? ` (${detail})` : ""}`;
}
