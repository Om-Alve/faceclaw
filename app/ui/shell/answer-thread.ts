/**
 * What the wearer's next words are about: the answer in view, or the one that
 * was a moment ago. Speaking then goes on in the thread that answer came from.
 */
import { requestInWords } from "../../assistant/agent-surface";

/** Who answers a turn: the configured assistant, or Hermes directly (a tap on a surface Hermes drew, or a follow-up to its answer). */
export type AssistantRoute = "assistant" | "hermes" | { kind: "hermes"; sessionId: string };

export type AnswerThread = {
  /** Names the answer to the wearer, e.g. "About your Delhi flight". */
  about: string;
  conversationId: string;
  route: AssistantRoute;
  step?: { index: number; count: number; label: string };
};

/** How long after an answer left the view the next question still belongs to it. */
export const FOLLOW_UP_WINDOW_MS = 2 * 60_000;

const MAX_ABOUT_CHARS = 34;
const ELLIPSIS = "…";

function shorten(text: string): string {
  const line = text.replace(/\s+/g, " ").trim();
  return line.length <= MAX_ABOUT_CHARS ? line : line.slice(0, MAX_ABOUT_CHARS - ELLIPSIS.length).trimEnd() + ELLIPSIS;
}

/** A card is known by its title. */
export function aboutCard(title: string): string {
  return `About ${shorten(title)}`;
}

/** An answer in words is known by what was asked. */
export function aboutRequest(request: string): string {
  return `About “${shorten(requestInWords(request))}”`;
}

/** The answer last in view, for as long as the next question belongs to it. */
export class RecentAnswer {
  private thread: AnswerThread | null = null;
  private leftAtMs = 0;

  constructor(private readonly now: () => number = Date.now) {}

  left(thread: AnswerThread): void {
    this.thread = thread;
    this.leftAtMs = this.now();
  }

  current(): AnswerThread | null {
    if (this.thread && this.now() - this.leftAtMs >= FOLLOW_UP_WINDOW_MS) this.thread = null;
    return this.thread;
  }

  forget(): void {
    this.thread = null;
  }
}
