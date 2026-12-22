// `<parts>` are the places of a command that the user fills in.

export interface Part {
  /** Position of `<`. */
  start: number;
  /** Position just after `>`. */
  end: number;
  name: string;
}

// At most 30 characters, starting with a letter and not ending with a space, so that `a < b > c`,
// `sort < in > out` and `2>&1` are never parts. `<<` is a here-document, not a part.
const PART = /(?<!<)<(\p{Ll}(?:[\p{Ll}0-9 .-]{0,28}[\p{Ll}0-9.-])?)>/gu;

export function findParts(text: string): Part[] {
  return [...text.matchAll(PART)].map((m) => ({ start: m.index, end: m.index + m[0].length, name: m[1]! }));
}

/**
 * The part `Tab` goes to: the first one starting at or after `caret`, else the first of the text, else null.
 * With a part selected, pass the end of the selection.
 */
export function nextPart(text: string, caret: number): Part | null {
  const parts = findParts(text);
  return parts.find((part) => part.start >= caret) ?? parts[0] ?? null;
}
