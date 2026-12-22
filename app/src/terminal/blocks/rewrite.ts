// Rebuilds a terminal's buffer with some lines replaced (docs/PROOFS.md (d)). It works with the xterm of
// the window and with the headless one of the tests.
import { cursorFix, shiftLine } from "./foldMath";

export interface RewriteTerminal {
  readonly rows: number;
  readonly buffer: { readonly normal: { readonly baseY: number; readonly cursorY: number; readonly cursorX: number; readonly length: number } };
  write(data: string, callback?: () => void): void;
  registerMarker(cursorYOffset?: number): { readonly line: number; dispose(): void } | undefined;
}

/** The buffer lines `start` to `end` (inclusive) as escape sequences. */
export type SerializeLines = (start: number, end: number) => string;

export interface Rewritten {
  /** What was in the replaced lines, to put back later. */
  removed: string;
  /** New place of a line of the old buffer. */
  map(line: number): number;
}

const RESET = "\x1b[0m";

export async function replaceLines(term: RewriteTerminal, serialize: SerializeLines, from: number, to: number, replacement: string | null): Promise<Rewritten> {
  const write = (data: string) => new Promise<void>((done) => term.write(data, done));
  const buffer = term.buffer.normal;
  const cursor = buffer.baseY + buffer.cursorY;
  const row = buffer.cursorY;
  const column = buffer.cursorX;
  const before = from > 0 ? serialize(0, from - 1) : "";
  const removed = serialize(from, to - 1);
  const after = to <= cursor ? serialize(to, cursor) : "";

  const build = async (pad: number) => {
    // Erasing screen and scrollback keeps the terminal's modes, which a reset would lose.
    await write(`${RESET}\x1b[H\x1b[2J\x1b[3J${"\r\n".repeat(pad)}`);
    let above: ReturnType<RewriteTerminal["registerMarker"]>;
    if (from > 0) {
      await write(before + RESET);
      above = term.registerMarker(0);
      await write("\r\n");
    }
    // `null` takes the lines out: what followed them starts where they did.
    if (replacement !== null) await write(replacement + RESET);
    const last = term.registerMarker(0);
    if (to <= cursor) await write(`${replacement === null ? "" : "\r\n"}${after}${RESET}`);
    const trimmed = above ? from - 1 + pad - above.line : 0;
    const newTo = (last?.line ?? 0) + (replacement === null ? 0 : 1);
    above?.dispose();
    last?.dispose();
    return { trimmed: trimmed - pad, newTo };
  };

  let pad = 0;
  let placed = await build(0);
  const lines = buffer.baseY + buffer.cursorY + 1;
  const fix = cursorFix(lines, row, term.rows);
  if (fix.pad) {
    pad = fix.pad;
    placed = await build(pad);
  } else if (fix.feed > 0) {
    const marker = term.registerMarker(0);
    await write(`${"\n".repeat(fix.feed)}\x1b[${fix.feed}A`);
    // Feeding lines can push the oldest ones out of a full scrollback.
    if (marker) {
      const lost = lines - 1 - marker.line;
      placed = { trimmed: placed.trimmed + lost, newTo: placed.newTo - lost };
      marker.dispose();
    }
  }
  await write(`\x1b[${column + 1}G`);
  const rewrite = { from, to, newTo: placed.newTo, trimmed: placed.trimmed };
  return { removed, map: (line) => shiftLine(line, rewrite) };
}
