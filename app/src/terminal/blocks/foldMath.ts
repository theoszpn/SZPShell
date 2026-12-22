// The line arithmetic of folding: lines [from, to) are replaced, everything below moves, and the cursor
// must stay on the same row of the screen because ConPTY only knows that row.

export interface Rewrite {
  from: number;
  to: number;
  /** Where the line that was at `to` is now. */
  newTo: number;
  /** Lines lost from the top of the scrollback while writing. */
  trimmed: number;
}

export function shiftLine(line: number, r: Rewrite): number {
  if (line >= r.to) return line - r.to + r.newTo;
  return Math.min(line, r.from) - r.trimmed;
}

/**
 * After writing `lines` lines into an empty buffer: `pad` blank lines to add on top, or `feed` line
 * feeds (followed by as many steps back up), so that the last line sits on row `oldRow` of the screen.
 */
export function cursorFix(lines: number, oldRow: number, rows: number): { pad: number; feed: number } {
  if (lines - 1 < oldRow) return { pad: oldRow - (lines - 1), feed: 0 };
  return { pad: 0, feed: rows - 1 - oldRow };
}
