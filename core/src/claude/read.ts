// Tolerant readers for data coming from Claude Code. Its formats can miss fields, gain new ones
// or carry hostile values: nothing here throws, and every string is bounded.

export type Bag = Record<string, unknown>;

export function bag(value: unknown): Bag | null {
  return typeof value === "object" && value !== null && !Array.isArray(value) ? (value as Bag) : null;
}

export function str(value: unknown, max = 4000): string | null {
  if (typeof value !== "string") return null;
  return value.length > max ? value.slice(0, max) : value;
}

export function num(value: unknown): number | null {
  return typeof value === "number" && Number.isFinite(value) ? value : null;
}

export function list(value: unknown, max = 500): unknown[] {
  return Array.isArray(value) ? value.slice(0, max) : [];
}

/** Removes control characters (terminal escapes included) and trims: safe to show anywhere. */
export function clean(text: string, max = 300): string {
  // eslint-disable-next-line no-control-regex
  const flat = text.replace(/[\u0000-\u0008\u000b-\u001f\u007f-\u009f\u200e\u200f\u202a-\u202e\u2066-\u2069\ufeff]/g, "").trim();
  return flat.length > max ? `${flat.slice(0, max - 1)}…` : flat;
}

export function firstLine(text: string, max = 200): string {
  const line = text.split(/\r?\n/).find((l) => l.trim() !== "") ?? "";
  return clean(line, max);
}

/** Small stable hash, to match two events that describe the same tool call. */
export function hashOf(value: unknown): string {
  let text: string;
  try {
    text = JSON.stringify(value) ?? "";
  } catch {
    text = "";
  }
  let h = 5381;
  for (let i = 0; i < text.length && i < 20000; i++) h = ((h << 5) + h + text.charCodeAt(i)) | 0;
  return (h >>> 0).toString(36);
}

export function baseName(path: string): string {
  const parts = path.split(/[\\/]/).filter(Boolean);
  return parts[parts.length - 1] ?? path;
}
