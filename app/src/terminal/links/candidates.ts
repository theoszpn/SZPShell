// What in a line of output looks like a file or a folder. Only candidates: they become links after the
// disk says they exist.
export interface Candidate {
  /** Offsets in the line. */
  start: number;
  end: number;
  path: string;
  line: number | null;
  column: number | null;
}

const PYTHON = /File "([^"\n]+)", line (\d+)/g;
const QUOTED = /(["'])((?:[A-Za-z]:[\\/]|\.{1,2}[\\/]|[\\/])[^"'<>|*?\n]+?)\1/g;
const URL = /\b[a-z][a-z0-9+.-]*:\/\/\S+/gi;
const TOKEN = /(?<![\p{L}\p{N}_@.\-\\/:])((?:[A-Za-z]:[\\/]|\.{1,2}[\\/]|~[\\/]|[\\/])?(?:[\p{L}\p{N}_.@+-]+[\\/])*[\p{L}\p{N}_.@+-]*[\p{L}\p{N}_@+\-\\/])(?:\((\d{1,7})(?:,\s?(\d{1,5}))?\)|:(\d{1,7})(?::(\d{1,5}))?)?/gu;
const EXTENSION = /\.[A-Za-z][A-Za-z0-9]{0,7}$/;
const MAX_LINE = 2000;
const MAX_FOUND = 20;

export function findCandidates(text: string): Candidate[] {
  if (text.length > MAX_LINE) return [];
  const found: Candidate[] = [];
  const taken: Array<[number, number]> = [...text.matchAll(URL)].map((m) => [m.index, m.index + m[0].length]);
  const add = (start: number, end: number, path: string, line?: string, column?: string) => {
    if (found.length >= MAX_FOUND || taken.some(([a, b]) => start < b && end > a)) return;
    taken.push([start, end]);
    found.push({ start, end, path, line: line ? Number(line) : null, column: column ? Number(column) : null });
  };
  for (const m of text.matchAll(PYTHON)) add(m.index + 6, m.index + 6 + m[1]!.length, m[1]!, m[2]);
  for (const m of text.matchAll(QUOTED)) add(m.index + 1, m.index + 1 + m[2]!.length, m[2]!);
  for (const m of text.matchAll(TOKEN)) {
    const path = m[1]!;
    const located = m[2] ?? m[4];
    if (!/[\\/]/.test(path) && !EXTENSION.test(path)) continue;
    if (/^[\\/]+$/.test(path)) continue;
    add(m.index, m.index + m[0].length, path, located, m[3] ?? m[5]);
  }
  return found.sort((a, b) => a.start - b.start);
}
