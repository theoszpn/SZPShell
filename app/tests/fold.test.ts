/// <reference types="node" />
// The fold rebuild on a real (headless) xterm buffer.
import { SerializeAddon } from "@xterm/addon-serialize";
import headless from "@xterm/headless";
import { describe, expect, it } from "vitest";
import { cursorFix, shiftLine } from "../src/terminal/blocks/foldMath";
import { replaceLines } from "../src/terminal/blocks/rewrite";

const { Terminal } = headless;

async function make(rows: number, lines: string[]) {
  const term = new Terminal({ cols: 40, rows, scrollback: 1000, allowProposedApi: true, scrollOnEraseInDisplay: true });
  const serializer = new SerializeAddon();
  term.loadAddon(serializer as never);
  const write = (data: string) => new Promise<void>((done) => term.write(data, done));
  await write(lines.join("\r\n"));
  const serialize = (start: number, end: number) => serializer.serialize({ range: { start, end } });
  const text = () => {
    const buffer = term.buffer.normal;
    return Array.from({ length: buffer.length }, (_, i) => buffer.getLine(i)!.translateToString(true));
  };
  const trimmed = () => text().join("\n").replace(/\n+$/, "").split("\n");
  const cursor = () => [term.buffer.normal.baseY + term.buffer.normal.cursorY, term.buffer.normal.cursorY, term.buffer.normal.cursorX];
  return { term, write, serialize, text: trimmed, cursor };
}

// Enough follows the first block for it to be in the scrollback, as when the window folds at once.
const later = ["PS> two", ...Array.from({ length: 6 }, (_, i) => `out ${i + 1}`), "PS> "];
const block = ["PS> one", ...Array.from({ length: 20 }, (_, i) => `line ${i + 1}`), ...later];

describe("line arithmetic", () => {
  it("moves what is below, keeps what is above", () => {
    const r = { from: 1, to: 21, newTo: 2, trimmed: 0 };
    expect([0, 1, 10, 21, 23].map((line) => shiftLine(line, r))).toEqual([0, 1, 1, 2, 4]);
  });

  it("keeps the cursor on its row of the screen", () => {
    expect(cursorFix(100, 0, 10)).toEqual({ pad: 0, feed: 9 });
    expect(cursorFix(100, 9, 10)).toEqual({ pad: 0, feed: 0 });
    expect(cursorFix(4, 8, 10)).toEqual({ pad: 5, feed: 0 });
  });
});

describe("folding a buffer", () => {
  it("replaces the output by one line and puts it back", async () => {
    const t = await make(6, block);
    const [, row, column] = t.cursor();
    const folded = await replaceLines(t.term, t.serialize, 1, 21, "... 20 lines folded");
    expect(t.text()).toEqual(["PS> one", "... 20 lines folded", ...later]);
    expect([folded.map(0), folded.map(1), folded.map(21), folded.map(23)]).toEqual([0, 1, 2, 4]);
    // Row and column of the prompt are unchanged: that is all ConPTY knows.
    expect([t.cursor()[1], t.cursor()[2]]).toEqual([row, column]);

    const unfolded = await replaceLines(t.term, t.serialize, 1, 2, folded.removed);
    expect(t.text()).toEqual(block);
    expect(unfolded.map(2)).toBe(21);
    expect([t.cursor()[1], t.cursor()[2]]).toEqual([row, column]);
  });

  it("works after the screen was cleared, with the prompt on the first row", async () => {
    const t = await make(8, block.slice(0, -1));
    await t.write("\r\n\x1b[2J\x1b[HPS> ");
    const before = t.text();
    const [at] = t.cursor();
    const folded = await replaceLines(t.term, t.serialize, 1, 21, "folded");
    expect(t.text()).toEqual([before[0], "folded", ...before.slice(21)]);
    expect(t.cursor().slice(1)).toEqual([0, 5 - 1]);
    expect(t.cursor()[0]).toBe(folded.map(at!));
  });

  it("keeps colours and wrapped lines through a round trip", async () => {
    const long = "x".repeat(95);
    const t = await make(5, ["PS> c", `\x1b[31m${long}\x1b[0m`, "tail", ...later]);
    const before = t.text();
    const folded = await replaceLines(t.term, t.serialize, 1, 5, "folded");
    await replaceLines(t.term, t.serialize, 1, 2, folded.removed);
    expect(t.text()).toEqual(before);
    expect(t.term.buffer.normal.getLine(2)!.isWrapped).toBe(true);
    expect(t.term.buffer.normal.getLine(2)!.getCell(0)!.getFgColor()).toBe(1);
  });

  it("adds blank lines on top rather than move the prompt up the screen", async () => {
    const t = await make(6, ["PS> one", "a", "b", "c", "d", "PS> "]);
    await replaceLines(t.term, t.serialize, 1, 5, "folded");
    expect(t.text()).toEqual(["", "", "", "PS> one", "folded", "PS> "]);
    expect(t.cursor()[1]).toBe(5);
  });

  // Unfolding while the folded block is on screen (cmd has no clear key): everything from the block's
  // end down, and the cursor, must stay on the same rows, which are the ones ConPTY knows.
  it.each([
    ["a screen not yet full", 30, 1],
    ["a full screen with little scrollback", 6, 3],
  ])("unfolds on screen without moving the prompt: %s", async (_name, rows, shortLines) => {
    const after = ["PS> two", ...Array.from({ length: shortLines }, (_, i) => `out ${i}`), "PS> "];
    const t = await make(rows, ["PS> one", "... folded", ...after]);
    const screen = () => Array.from({ length: rows }, (_, i) => t.term.buffer.normal.getLine(t.term.buffer.normal.baseY + i)?.translateToString(true) ?? "");
    const before = screen();
    const [, row, column] = t.cursor();
    const removed = Array.from({ length: 20 }, (_, i) => `line ${i + 1}`).join("\r\n");
    await replaceLines(t.term, t.serialize, 1, 2, removed);
    expect(t.text()).toEqual(["PS> one", ...removed.split("\r\n"), ...after]);
    expect([t.cursor()[1], t.cursor()[2]]).toEqual([row, column]);
    // Rows from the block's end down.
    const end = before.indexOf("PS> two");
    expect(screen().slice(end)).toEqual(before.slice(end));
  });
});
