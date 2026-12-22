// History in the input box: walking back with the arrows, and the grey completion.
export interface HistoryWalk {
  /** Newest first. */
  entries: string[];
  /** -1 while on what was being typed. */
  index: number;
  draft: string;
}

export interface Step {
  walk: HistoryWalk;
  value: string;
}

/** This folder's commands first, then the others, each text once. Both lists are newest first. */
export function mergeHistory(here: Array<{ text: string }>, all: Array<{ text: string }>): string[] {
  return [...new Set([...here, ...all].map((e) => e.text))];
}

export function startWalk(entries: string[], draft: string): HistoryWalk {
  return { entries, draft, index: -1 };
}

export function older(walk: HistoryWalk): Step | null {
  let index = walk.index + 1;
  // Going up must change something: what is already on the line is skipped.
  while (index < walk.entries.length && walk.index < 0 && walk.entries[index] === walk.draft) index++;
  const value = walk.entries[index];
  return value === undefined ? null : { walk: { ...walk, index }, value };
}

export function newer(walk: HistoryWalk): Step | null {
  if (walk.index < 0) return null;
  const index = walk.index - 1;
  return { walk: { ...walk, index }, value: index < 0 ? walk.draft : walk.entries[index]! };
}

export function onFirstLine(text: string, caret: number): boolean {
  return !text.slice(0, caret).includes("\n");
}

export function onLastLine(text: string, caret: number): boolean {
  return !text.slice(caret).includes("\n");
}

/** What the grey text proposes after the draft, or "". */
export function completionOf(draft: string, entries: string[]): string {
  if (!draft.trim()) return "";
  const found = entries.find((e) => e.length > draft.length && e.startsWith(draft));
  return found ? found.slice(draft.length) : "";
}

export function searchHistory(entries: string[], query: string, limit: number): string[] {
  const words = query.toLowerCase().split(/\s+/).filter(Boolean);
  return entries.filter((e) => words.every((w) => e.toLowerCase().includes(w))).slice(0, limit);
}
