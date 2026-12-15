/**
 * Plain-text HUD formatting helpers: deterministic Markdown stripping and
 * page splitting for the small monochrome glasses display.
 *
 * NativeScript-free so it runs directly under Node tests.
 */

/**
 * Strip stray Markdown formatting that slips into an LLM reply so the
 * monochrome HUD shows clean plain text without `**`, `` ` ``, `#`, or raw URLs.
 */
export function stripHudMarkdown(text: string): string {
  if (!text) return "";
  let out = text;
  // Convert markdown links [label](https://...) to just label.
  out = out.replace(/\[([^\]\n]+)\]\((?:https?:\/\/|mailto:)[^)\s]+\)/g, "$1");
  // Remove ATX heading markers at line start ("## Heading" -> "Heading").
  out = out.replace(/(^|\n)[ \t]*#{1,6}[ \t]+/g, "$1");
  // Remove standalone horizontal rules.
  out = out.replace(/(^|\n)[ \t]*(?:-{3,}|\*{3,}|_{3,})[ \t]*(?=\n|$)/g, "$1");
  // Remove fenced code markers (preserving inner text if any non-UI block slipped through).
  out = out.replace(/```[a-zA-Z0-9_-]*[ \t]*\n?/g, "");
  // Unwrap inline code spans (`code` -> code).
  out = out.replace(/`([^`\n]+)`/g, "$1");
  // Unwrap bold (**text** / __text__) and italic (*text*) without breaking math like "2 * 3".
  out = out.replace(/\*\*([^*\n]+)\*\*/g, "$1");
  out = out.replace(/__([^_\n]+)__/g, "$1");
  out = out.replace(/(^|[\s(])\*([^*\s\n][^*\n]*?[^*\s\n]|[^*\s\n])\*(?=[\s.,!?;:)]|$)/g, "$1$2");
  // Collapse excess blank lines created by stripped markers.
  out = out.replace(/\n{3,}/g, "\n\n");
  return out;
}

/** Split wrapped lines into fixed-size HUD pages (always at least one page). */
export function paginateHudLines(lines: readonly string[], linesPerPage: number): string[][] {
  const size = Math.max(1, Math.floor(linesPerPage));
  if (!lines.length) return [[]];
  const pages: string[][] = [];
  for (let offset = 0; offset < lines.length; offset += size) {
    pages.push(lines.slice(offset, offset + size));
  }
  return pages;
}
