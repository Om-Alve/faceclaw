import {
  APPROVAL_ARM_DELAY_MS,
  APPROVAL_EXPIRY_SEC,
  type AgentSurfaceInteraction,
  type CardSurface,
} from "./agent-surface";
import { stripHudMarkdown } from "./hud-text";
import type { ConfirmationDecision } from "./background-tasks";

/**
 * Client-side review/confirm/cancel gate for consequential Hermes delegations
 * and consequential Hermes surface taps.
 *
 * Important boundary: Hermes's OpenAI-compatible HTTP/SSE gateway has no
 * per-tool remote approval protocol. This guard therefore gates dispatch on
 * the phone BEFORE the request is sent to Hermes, and states honestly in the
 * review card that once sent, Hermes executes its own tools autonomously.
 */

export const DELEGATION_CONFIRM_SURFACE_PREFIX = "confirm-delegation-";
export const DELEGATION_CONFIRM_ACTION_PREFIX = "delegation-confirm:";

const HONEST_REMOTE_LIMIT_LINE = "Once sent, Hermes runs its own tools directly.";
const TASK_PREVIEW_LINE_CHARS = 44;
const TASK_PREVIEW_MAX_LINES = 4;
const ELLIPSIS = "…";
const APPROVAL_LABEL = /^(?:confirm|approve)$/i;

export type ConsequentialClassification = {
  consequential: boolean;
  category?: "messaging" | "booking_payment" | "destructive" | "calendar_account" | "model_flagged";
  reason?: string;
};

/**
 * Pure read/search phrasing that should NOT trigger confirmation unless the
 * sentence also explicitly requests a side-effecting action.
 */
const READ_ONLY_PREFIX =
  /^(?:what|where|when|who|which|how|check|read|list|show|find|search|look\s+up|summarize|summarise|get|fetch|research|compare|draft\s+(?:only|a\s+reply\s+for\s+me\s+to\s+review)|tell\s+me)\b/i;

const RULES: ReadonlyArray<{
  category: Exclude<ConsequentialClassification["category"], undefined | "model_flagged">;
  reason: string;
  pattern: RegExp;
}> = [
  {
    category: "booking_payment",
    reason: "Books, orders, or spends money",
    pattern:
      /\b(?:book|reserve|buy|purchase|order|pay|checkout|check\s+out|transfer\s+(?:money|funds|\$)|venmo|zelle|wire\s+(?:money|funds)|charge|tip|subscribe\s+to|confirm\s+(?:booking|order|purchase|payment|reservation)|request\s+(?:an?\s+)?(?:uber|lyft|ride|taxi))\b/i,
  },
  {
    category: "messaging",
    reason: "Sends a message or posts externally",
    pattern:
      /\b(?:send|whatsapp\s+[a-z]|reply\b|email\s+[a-z0-9@]|text\s+[a-z]|dm\s+[a-z]|message\s+(?:the\s+|my\s+)?[a-z]|reply\s+to\b|forward\s+(?:the\s+|this\s+)?(?:email|message)|post\s+(?:on|to)\b|tweet\b|publish\b|call\s+(?:my\s+)?[a-z]|tell\s+(?!me\b)(?:the\s+team|them|him|her|everyone|[A-Z][a-z]+)\b)/i,
  },
  {
    category: "destructive",
    reason: "Deletes, cancels, or modifies external data",
    pattern:
      /\b(?:delete|remove|erase|wipe|purge|trash|unsubscribe|revoke|cancel\s+(?:my\s+|the\s+)?(?:flight|booking|reservation|order|subscription|appointment|meeting|event|trip|ticket)|deploy\b|push\s+to\b|force[\s-]push|merge\s+(?:pr|pull\s+request|branch)|close\s+(?:issue|pr|account)|overwrite|run\s+(?:shell|command|script|bash))\b/i,
  },
  {
    category: "calendar_account",
    reason: "Changes calendar invites or account settings",
    pattern:
      /\b(?:schedule\s+(?:a\s+|an\s+|the\s+)?(?:meeting|call|appointment|event|dinner|lunch)|reschedule\b|create\s+(?:a\s+|an\s+)?(?:meeting|event|invite)|invite\s+(?!(?:from|for|to|on|with)\b)[a-z]+|decline\s+(?:the\s+)?(?:invite|meeting)|accept\s+(?:the\s+)?(?:invite|meeting)|change\s+(?:my\s+)?(?:password|settings|permissions|billing))\b/i,
  },
];

/**
 * Decide whether a Hermes delegation task has real-world / external side
 * effects that warrant pre-dispatch review & confirmation on the glasses/phone.
 */
export function classifyHermesDelegation(task: string, explicitConfirm = false): ConsequentialClassification {
  const normalized = task.replace(/\s+/g, " ").trim();
  if (!normalized) return { consequential: false };
  if (explicitConfirm) {
    return { consequential: true, category: "model_flagged", reason: "Flagged for confirmation before dispatch" };
  }
  // Check explicit side-effect rules first; even a sentence starting with
  // "Check ..." can still end with "... and send a reply".
  for (const rule of RULES) {
    if (rule.pattern.test(normalized)) {
      // Guard against false positives like "check my email" / "read messages" / "book recommendations"
      if (isReadOnlyFalsePositive(normalized, rule.category)) continue;
      return { consequential: true, category: rule.category, reason: rule.reason };
    }
  }
  return { consequential: false };
}

function isReadOnlyFalsePositive(text: string, category: ConsequentialClassification["category"]): boolean {
  if (category === "booking_payment") {
    // "book" as a noun: "recommend a book", "find a book", "read my book"
    if (/\b(?:a|the|my|this|that|good|new|next)\s+book\b/i.test(text) &&
        !/\b(?:book\s+(?:a|an|the|two|three|\d+|flight|hotel|table|ticket|tickets|room|seat|seats|ride|trip)|reserve|buy|purchase|order|pay|checkout|transfer)\b/i.test(text)) {
      return true;
    }
  }
  if (category === "messaging") {
    // "check my text messages", "read email from Sam", "summarize Slack messages"
    if (READ_ONLY_PREFIX.test(text) && !/\b(?:and|then)\s+(?:send|reply|text|email|message|post|tweet|publish|forward|tell|call|dm|whatsapp)\b/i.test(text)) {
      if (/\b(?:email|text|message|messages|dm|slack|whatsapp|mail)\b/i.test(text) &&
          !/\b(?:send|reply\s+to|forward|post\s+(?:on|to)|tweet|publish)\b/i.test(text)) {
        return true;
      }
    }
  }
  return false;
}

/**
 * Decide whether a direct tap on a Hermes-drawn surface should be confirmed
 * locally before dispatching back to Hermes.
 *
 * Only locally created review cards may authorize a pending task.
 */
export function classifySurfaceTapInteraction(event: AgentSurfaceInteraction): ConsequentialClassification {
  if (event.kind === "checklist") return classifyHermesDelegation(event.title);
  if (event.kind === "select") return classifyHermesDelegation(event.label, APPROVAL_LABEL.test(event.label.trim()));
  // Avoid double-confirming generic benign navigation/cancel/dismiss buttons.
  if (/^(?:cancel|close|back|dismiss|details|more|next|previous|refresh|skip|view|open|show|check|read)$/i.test(event.label.trim())) {
    return { consequential: false };
  }
  const combined = `${event.label} ${event.actionId.replace(/[_-]+/g, " ")}`.trim();
  // Match concise button labels like "Send", "Delete", "Pay $84", "Book", "Confirm purchase"
  if (/\b(?:send|reply|post|tweet|publish|email|text|message|call)\b/i.test(combined)) {
    return { consequential: true, category: "messaging", reason: `Tap action "${event.label}" sends or posts externally` };
  }
  if (/\b(?:book|reserve|buy|purchase|order|pay|checkout|transfer|subscribe)\b/i.test(combined)) {
    return { consequential: true, category: "booking_payment", reason: `Tap action "${event.label}" books or spends money` };
  }
  if (/\b(?:delete|remove|erase|trash|cancel\s+(?:order|booking|flight|reservation|meeting)|unsubscribe|deploy|merge|revoke)\b/i.test(combined)) {
    return { consequential: true, category: "destructive", reason: `Tap action "${event.label}" modifies or deletes data` };
  }
  return classifyHermesDelegation(`${event.label} (${event.title})`, APPROVAL_LABEL.test(event.label.trim()));
}

/** Build the glasses confirmation card shown before dispatching to Hermes. */
export function buildDelegationConfirmSurface(options: {
  taskId: string;
  task: string;
  /** What to show in place of the task's own words. */
  preview?: string;
  reason?: string;
  defaultBackground?: boolean;
}): CardSurface {
  const previewLines = wrapPreviewLines(stripHudMarkdown(options.preview ?? options.task), TASK_PREVIEW_LINE_CHARS, TASK_PREVIEW_MAX_LINES);
  const lines = [
    ...previewLines,
    ...(options.reason ? [`Reason: ${options.reason}`] : []),
    HONEST_REMOTE_LIMIT_LINE,
  ];
  const fgAction = { id: formatDelegationConfirmActionId(options.taskId, "confirm"), label: "Send now" };
  const bgAction = { id: formatDelegationConfirmActionId(options.taskId, "background"), label: "Send in background" };
  const cancelAction = { id: formatDelegationConfirmActionId(options.taskId, "cancel"), label: "Cancel" };
  return {
    kind: "card",
    id: `${DELEGATION_CONFIRM_SURFACE_PREFIX}${options.taskId}`,
    op: "push",
    title: "Confirm Hermes task",
    lines,
    actions: options.defaultBackground ? [bgAction, fgAction, cancelAction] : [fgAction, bgAction, cancelAction],
    armDelayMs: APPROVAL_ARM_DELAY_MS,
    expiresInSec: APPROVAL_EXPIRY_SEC,
    draftId: options.taskId,
    voiceEdit: true,
  };
}

export function formatDelegationConfirmActionId(taskId: string, decision: ConfirmationDecision): string {
  return `${DELEGATION_CONFIRM_ACTION_PREFIX}${taskId}:${decision}`;
}

export function parseDelegationConfirmActionId(
  actionId: string,
): { taskId: string; decision: ConfirmationDecision } | null {
  if (!actionId.startsWith(DELEGATION_CONFIRM_ACTION_PREFIX)) return null;
  const rest = actionId.slice(DELEGATION_CONFIRM_ACTION_PREFIX.length);
  const lastColon = rest.lastIndexOf(":");
  if (lastColon <= 0) return null;
  const taskId = rest.slice(0, lastColon);
  const decision = rest.slice(lastColon + 1);
  if (decision !== "confirm" && decision !== "background" && decision !== "cancel") return null;
  return { taskId, decision };
}

function wrapPreviewLines(text: string, maxChars: number, maxLines: number): string[] {
  const words = text.replace(/\s+/g, " ").trim().split(" ").filter(Boolean);
  if (!words.length) return [];
  const lines: string[] = [];
  let current = "";
  let truncated = false;
  for (let i = 0; i < words.length; i++) {
    const word = words[i]!;
    if (current && current.length + 1 + word.length > maxChars) {
      lines.push(current);
      current = "";
      if (lines.length === maxLines) {
        truncated = true;
        break;
      }
    }
    current = current ? `${current} ${word}` : word;
  }
  if (current && lines.length < maxLines) {
    lines.push(current);
  } else if (current) {
    truncated = true;
  }
  if (truncated && lines.length > 0) {
    const last = lines[lines.length - 1]!;
    lines[lines.length - 1] =
      last.length + ELLIPSIS.length > maxChars
        ? last.slice(0, maxChars - ELLIPSIS.length).trimEnd() + ELLIPSIS
        : last + ELLIPSIS;
  }
  return lines;
}
