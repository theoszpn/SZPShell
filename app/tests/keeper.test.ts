// Blocks of the window on a headless xterm: marks in, lines out, folded and restored.
import { SerializeAddon } from "@xterm/addon-serialize";
import headless from "@xterm/headless";
import type { Terminal as XtermTerminal } from "@xterm/xterm";
import type { TerminalInfo } from "@szpshell/core/types";
import { describe, expect, it } from "vitest";
import { BlockKeeper } from "../src/terminal/blocks/keeper";

const NONCE = "abc123";
const mark = (body: string) => `\x1b]133;${body};szp=${NONCE}\x07`;
const own = (type: string, value: string) => `\x1b]7717;${NONCE};${type};${value}\x07`;
const prompt = own("W", "C:\\p") + mark("A") + "PS C:\\p> " + mark("B");
const command = (text: string, output: string[], code: number) => `${text}\r\n${own("E", `esc:${text}`)}${mark("C")}${output.map((l) => `${l}\r\n`).join("")}${mark(`D;${code}`)}${prompt}`;

function make() {
  const term = new headless.Terminal({ cols: 60, rows: 8, scrollback: 1000, allowProposedApi: true });
  const serializer = new SerializeAddon();
  term.loadAddon(serializer as never);
  // The headless terminal has no decorations.
  Object.assign(term, { registerDecoration: () => undefined });
  const keeper = new BlockKeeper(term as unknown as XtermTerminal, NONCE, { terminalId: "t1", kind: "powershell" }, { changed: () => {} });
  for (const code of ["133", "7717"] as const) {
    term.parser.registerOscHandler(Number(code), (body) => {
      keeper.osc(code, body);
      return true;
    });
  }
  const write = (data: string) => new Promise<void>((done) => term.write(data, done));
  const serialize = (start: number, end: number) => serializer.serialize({ range: { start, end } });
  return { term, keeper, write, serialize };
}

const lines = Array.from({ length: 30 }, (_, i) => `n ${i}`);

describe("blocks of a terminal", () => {
  it("knows each block's lines, state and output, and ignores forged marks", async () => {
    const t = make();
    await t.write(prompt + command("one", lines, 0));
    await t.write("\x1b]133;D;0;szp=forged\x07" + command("pyhton", ["pyhton : The term 'pyhton' is not recognized as the name of a cmdlet"], 1));
    expect(t.keeper.blocks().map((b) => [b.command, b.state, b.line, b.outputLine, b.endLine])).toEqual([
      ["one", "ok", 0, 1, 31],
      // The message is 72 characters long: two rows of 60 columns.
      ["pyhton", "failed", 31, 32, 34],
    ]);
    const [first, second] = t.keeper.blocks();
    expect(t.keeper.outputText(first!.id)).toBe(lines.join("\n"));
    expect(t.keeper.errors.get(second!.id)?.rule).toBe("command-not-found");
  });

  it("folds and unfolds, moving the later blocks", async () => {
    const t = make();
    await t.write(prompt + command("one", lines, 0) + command("two", lines.slice(0, 10), 0));
    const [first] = t.keeper.blocks();
    // As the window does: at once only when the block has left the screen.
    expect(t.keeper.inScrollback(first!.id)).toBe(true);
    await t.keeper.fold(first!.id, t.serialize);
    expect(t.keeper.foldedIds()).toEqual([first!.id]);
    expect(t.keeper.blocks().map((b) => [b.line, b.outputLine, b.endLine])).toEqual([[0, 1, 2], [2, 3, 13]]);
    expect(t.keeper.outputText(first!.id)).toBe(lines.join("\n"));
    await t.keeper.unfold(first!.id, t.serialize);
    expect(t.keeper.blocks().map((b) => [b.line, b.outputLine, b.endLine])).toEqual([[0, 1, 31], [31, 32, 42]]);
    expect(t.keeper.foldedIds()).toEqual([]);
  });

  it("takes over the blocks of a snapshot", async () => {
    const t = make();
    await t.write("PS C:\\p> one\r\na\r\nb\r\nPS C:\\p> ");
    const block = { id: "h1", terminalId: "t1", command: "one", cwd: "C:\\p", start: 1, end: 2, exitCode: 0, state: "ok" as const, line: 0, outputLine: 1, endLine: 3 };
    const info = { state: "prompt", integration: "full", exactInput: true, bracketedPaste: true, cwd: "C:\\p", shellCwd: null, lastCommand: "one", exitCode: 0, runningSince: null } as TerminalInfo;
    t.keeper.restore(info, [block]);
    expect(t.keeper.blocks()).toEqual([block]);
    expect(t.keeper.outputText("h1")).toBe("a\nb");
  });

  it("forgets blocks that a clear removed", async () => {
    const t = make();
    await t.write(prompt + command("one", ["a"], 0));
    await t.write("cls\r\n" + own("E", "esc:cls") + mark("C") + "\x1b[H\x1b[2J\x1b[3J" + mark("D;0") + prompt);
    expect(t.keeper.blocks().map((b) => b.command)).not.toContain("one");
  });

  it("takes out the empty prompt that the shell's clear key left behind, so folding adds none", async () => {
    const t = make();
    await t.write(prompt + command("one", ["a", "b", "c"], 0));
    // As xterm does with scrollOnEraseInDisplay: the screen, old prompt included, goes to the scrollback.
    await t.write("\r\n".repeat(8) + "\x1b[H\x1b[2J" + prompt);
    const before = t.keeper.blocks()[0]!;
    await t.keeper.dropStalePrompt(t.serialize);
    const buffer = t.term.buffer.normal;
    const shown = Array.from({ length: buffer.length }, (_, i) => buffer.getLine(i)!.translateToString(true));
    expect(shown.filter((line) => line.startsWith("PS C:\\p>") && !line.includes("one"))).toHaveLength(1);
    expect(t.keeper.blocks().map((b) => [b.line, b.endLine])).toEqual([[before.line, before.endLine]]);
    expect(t.keeper.outputText(before.id)).toBe("a\nb\nc");
  });

  it("knows where a folded line is, and when unfolding would lose lines", async () => {
    const t = make();
    await t.write(prompt + command("one", lines, 0) + command("two", lines.slice(0, 10), 0));
    const [first] = t.keeper.blocks();
    await t.keeper.fold(first!.id, t.serialize);
    expect(t.keeper.foldedAt(first!.outputLine)).toBe(first!.id);
    expect(t.keeper.foldedAt(first!.line)).toBeNull();
    expect(t.keeper.unfoldsSafely(first!.id)).toBe(true);
    // The scrollback is now too small for all the lines: the block's own would be pushed out.
    t.term.options.scrollback = 20;
    expect(t.keeper.unfoldsSafely(first!.id)).toBe(false);
    t.term.options.scrollback = 1000;
    // Something drawn under the cursor would not survive the rebuild.
    await t.write("\r\nbelow\x1b[A");
    expect(t.keeper.unfoldsSafely(first!.id)).toBe(false);
  });

  it("does not take the second row of a long command line for output", async () => {
    const t = make();
    const long = "x".repeat(80);
    await t.write(prompt);
    t.keeper.submitted(long);
    await t.write(`${long}\r\na\r\nb\r\n${mark("D;0")}${prompt}`);
    const [block] = t.keeper.blocks();
    expect(t.keeper.outputText(block!.id)).toBe("a\nb");
  });
});
