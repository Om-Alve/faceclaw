/**
 * What Hermes says it is doing. It is asked (prompts.ts HERMES_SYSTEM_PROMPT)
 * to write a line that starts with HERMES_STEP_MARK before each step of a
 * task; those lines are taken out of its reply here and shown as progress.
 * Where it writes none, the tool it starts is put into words instead.
 */

export const HERMES_STEP_MARK = "STEP:";

/** Splits Hermes's streamed text into its reply and the step lines between. */
export class HermesStepFilter {
  /** The current line, while it may still turn out to be a step. */
  private held = "";
  private atLineStart = true;

  constructor(private readonly onStep: (step: string) => void) {}

  /** The part of the reply that `delta` adds. */
  push(delta: string): string {
    this.held += delta;
    let reply = "";
    while (this.held) {
      const end = this.held.indexOf("\n");
      if (this.atLineStart) {
        const line = this.held.trimStart().toUpperCase();
        if (line.startsWith(HERMES_STEP_MARK)) {
          if (end < 0) break;
          this.step(this.held.slice(0, end));
          this.held = this.held.slice(end + 1);
          continue;
        }
        if (end < 0 && HERMES_STEP_MARK.startsWith(line)) break;
      }
      reply += end < 0 ? this.held : this.held.slice(0, end + 1);
      this.held = end < 0 ? "" : this.held.slice(end + 1);
      this.atLineStart = end >= 0;
    }
    return reply;
  }

  /** The text stops here, for a tool or for good: a step needs no line end then. Returns what was held of the reply. */
  flush(): string {
    const line = this.held;
    this.held = "";
    this.atLineStart = true;
    if (!line.trimStart().toUpperCase().startsWith(HERMES_STEP_MARK)) return line;
    this.step(line);
    return "";
  }

  private step(line: string): void {
    const step = line.trim().slice(HERMES_STEP_MARK.length).trim().replace(/[.…]+$/, "");
    if (step) this.onStep(step);
  }
}

/** Hermes's own tools in plain words, by how their names start. */
const TOOL_STEPS: readonly (readonly [prefix: string, step: string])[] = [
  ["web_search", "Searching the web"],
  ["web_", "Reading a web page"],
  ["browser_", "Using a web page"],
  ["terminal", "Working on the computer"],
  ["process", "Working on the computer"],
  ["execute_code", "Working on the computer"],
  ["read_file", "Reading files"],
  ["search_files", "Looking through files"],
  ["write_file", "Writing a file"],
  ["patch", "Editing a file"],
  ["vision_", "Looking at a picture"],
  ["image_", "Making a picture"],
  ["memory", "Checking what it remembers"],
  ["session_search", "Looking through past chats"],
  ["skill", "Checking how to do this"],
  ["todo", "Planning the steps"],
  ["delegate_task", "Working on several parts"],
  ["cronjob", "Setting a schedule"],
  ["send_message", "Preparing a message"],
  ["clarify", "Checking with you"],
];

export function hermesToolStep(tool: string): string {
  const name = tool.trim().toLowerCase();
  return TOOL_STEPS.find(([prefix]) => name.startsWith(prefix))?.[1] ?? "Working on it";
}
