// The `<parts>` of an inserted command: the first is selected, Tab goes to the next.
import { PART } from "./highlight";

export interface Range {
  start: number;
  end: number;
}

export function findParts(text: string): Range[] {
  return [...text.matchAll(new RegExp(PART.source, "gu"))].map((m) => ({ start: m.index, end: m.index + m[0].length }));
}

/** The first part at or after `from`, going round to the start; null when there is none. */
export function nextPart(text: string, from: number): Range | null {
  const parts = findParts(text);
  return parts.find((p) => p.start >= from) ?? parts[0] ?? null;
}
