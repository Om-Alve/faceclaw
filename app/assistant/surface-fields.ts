/** Reading the fields of a surface an agent sent (agent-surface.ts), with errors that tell the agent what to change. */

/** Longest title, button label, list label or tile value. */
export const MAX_LABEL_CHARS = 80;

/** A validation failure, carrying the message for the agent. */
export class SurfaceError extends Error {}

export type Raw = Record<string, unknown>;

export function fail(message: string): never {
  throw new SurfaceError(message);
}

export function isRecord(value: unknown): value is Raw {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

export function requireText(value: unknown, path: string, maxChars: number): string {
  if (typeof value === "number" && Number.isFinite(value)) value = String(value);
  if (typeof value !== "string" || !value.trim()) fail(`${path} must be a non-empty string`);
  const text = (value as string).trim();
  if (text.length > maxChars) fail(`${path} is ${text.length} characters; at most ${maxChars} fit. Shorten it`);
  return text;
}

export function optionalText(value: unknown, path: string, maxChars: number): string | undefined {
  if (value === undefined || value === null || value === "") return undefined;
  return requireText(value, path, maxChars);
}

export function requireArray(value: unknown, path: string, min: number, max: number, hint: string): unknown[] {
  if (!Array.isArray(value)) fail(`${path} must be an array`);
  const array = value as unknown[];
  if (array.length < min) fail(`${path} needs at least ${min} ${min === 1 ? "entry" : "entries"}`);
  if (array.length > max) fail(`${path} has ${array.length} entries; the glasses fit at most ${max}. ${hint}`);
  return array;
}
