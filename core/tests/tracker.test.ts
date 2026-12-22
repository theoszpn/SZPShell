import { describe, expect, it } from "vitest";
import { StreamScanner } from "../src/shell/stream";
import { BlockTracker } from "../src/shell/tracker";
import type { Mark, TerminalKind } from "../src/types";
import { NONCE, bashStream, powershellStream } from "./streams";

const make = (kind: TerminalKind) => new BlockTracker({ terminalId: "t1", kind, paths: { gitRoot: "C:\\Git", temp: "C:\\Temp" } });
const marks = (tracker: BlockTracker, list: Array<Mark | [Mark, number]>, now = 1000) => {
  for (const item of list) {
    const [mark, line] = Array.isArray(item) ? item : [item, 0];
    tracker.apply(mark, line, now);
  }
};
const A: Mark = { type: "prompt-start" };
const B: Mark = { type: "prompt-end" };
const C: Mark = { type: "output-start" };
const D = (exitCode: number | null): Mark => ({ type: "command-end", exitCode });
const E = (text: string): Mark => ({ type: "command-text", text });
const box: Mark = { type: "capability", name: "box" };

function feed(tracker: BlockTracker, stream: string): void {
  for (const event of new StreamScanner(NONCE).push(stream)) {
    if (event.type === "mark") tracker.apply(event.mark, 0, 5);
    else if (event.type === "alt-screen") tracker.altScreen(event.on);
    else tracker.bracketedPaste = event.on;
  }
}

describe("PowerShell", () => {
  it("follows a recorded stream", () => {
    const t = make("powershell");
    feed(t, powershellStream);
    expect(t.state).toBe("prompt");
    expect(t.integration).toBe("full");
    expect(t.exactInput).toBe(true);
    expect(t.blocks).toHaveLength(1);
    expect(t.blocks[0]).toMatchObject({ command: "Write-Output 'éàç €'\n\"two ; lines\"", state: "failed", exitCode: 3 });
    expect(t.cwd).toBe("C:\\Users\\ada\\projects\\café démo");
  });

  it("makes no block for an empty line or Ctrl+C at the prompt", () => {
    const t = make("powershell");
    marks(t, [box, A, B]);
    t.typed("\r", 1);
    expect(t.state).toBe("running");
    marks(t, [E(""), C, D(null), A, B]);
    marks(t, [D(null), A, B]);
    expect(t.blocks).toHaveLength(0);
    expect(t.state).toBe("prompt");
  });

  it("marks ok, stopped and unknown", () => {
    const t = make("powershell");
    marks(t, [box, A, B]);
    marks(t, [E("a"), C, D(0), A, B, E("b"), C], 1000);
    t.typed("\x03", 1100);
    marks(t, [D(1), A, B, E("c"), C, D(null)], 1200);
    expect(t.blocks.map((b) => b.state)).toEqual(["ok", "stopped", "unknown"]);
    marks(t, [A, B, E("d"), C, D(-1073741510)], 99_000);
    expect(t.blocks.at(-1)!.state).toBe("stopped");
  });

  it("without PSReadLine is basic, and a block starts at Enter", () => {
    const t = make("powershell");
    marks(t, [A, [B, 4]]);
    expect(t.integration).toBe("basic");
    expect(t.exactInput).toBe(false);
    t.typed("d", 1);
    t.typed("ir\r", 2, () => "dir");
    marks(t, [[D(0), 9], A, B]);
    expect(t.blocks).toMatchObject([{ command: "dir", state: "ok", line: 4, outputLine: 5, endLine: 9 }]);
  });
});

describe("bash", () => {
  it("follows a recorded stream with a full-screen program", () => {
    const t = make("gitbash");
    feed(t, bashStream);
    expect(t.state).toBe("prompt");
    expect(t.blocks).toMatchObject([{ command: "less notes.txt\necho a\\b", state: "stopped", exitCode: 130, cwd: "C:\\Users\\ada\\notes; with semicolon" }]);
    expect(t.cwd).toBe("C:\\Temp");
    expect(t.shellCwd).toBe("/tmp");
    expect(t.bracketedPaste).toBe(true);
  });

  it("keeps one block for several lines, with the text the box sent", () => {
    const t = make("wsl");
    marks(t, [A, B]);
    t.submitted("a=1\nb=2\necho $a$b", 1);
    marks(t, [E("a=1"), C, E("b=2"), C, E("echo $a$b"), C, D(0)]);
    expect(t.blocks).toMatchObject([{ command: "a=1\nb=2\necho $a$b", state: "ok" }]);
  });

  // Marks as recorded in WSL: the prompt is redrawn after the submit, and the first line has no text.
  it("keeps the whole box text when the prompt is redrawn before the output starts", () => {
    const t = make("wsl");
    marks(t, [A, B]);
    t.submitted("a=20\nb=22\necho sum=$((a+b))", 1);
    expect(t.apply(A, 0, 2)).toBe(true);
    expect(t.apply(B, 0, 2)).toBe(false);
    expect(t.state).toBe("running");
    marks(t, [C, E("b=22"), C, E("echo sum=$((a+b))"), C, D(0), { type: "cwd", path: "/tmp" }, A]);
    expect(t.apply(B, 0, 3)).toBe(true);
    expect(t.state).toBe("prompt");
    expect(t.blocks).toMatchObject([{ command: "a=20\nb=22\necho sum=$((a+b))", state: "ok" }]);
  });

  it("takes the prompt after a box text that started nothing", () => {
    const t = make("gitbash");
    marks(t, [A, B]);
    t.submitted("# a comment", 1);
    marks(t, [D(null), { type: "cwd", path: "/tmp" }, A, B]);
    expect(t.state).toBe("prompt");
    expect(t.blocks).toHaveLength(0);
  });

  it("returns from full screen to what it was before", () => {
    const t = make("gitbash");
    marks(t, [A, B]);
    t.altScreen(true);
    expect(t.state).toBe("fullscreen");
    t.altScreen(false);
    expect(t.state).toBe("prompt");
    marks(t, [E("vim"), C]);
    t.altScreen(true);
    t.altScreen(false);
    expect(t.state).toBe("running");
  });
});

describe("cmd", () => {
  it("is basic: a block from submit to the next prompt, never green", () => {
    const t = make("cmd");
    marks(t, [D(null), { type: "cwd", path: "C:\\x" }, A, [B, 2]]);
    expect(t.integration).toBe("basic");
    t.submitted("echo hi", 10);
    expect(t.state).toBe("running");
    marks(t, [[D(null), 5], A, B]);
    expect(t.blocks).toMatchObject([{ command: "echo hi", state: "unknown", exitCode: null, outputLine: 3, endLine: 5 }]);
  });

  it("shows nothing for an empty Enter", () => {
    const t = make("cmd");
    marks(t, [A, B]);
    t.typed("\r", 1, () => "");
    marks(t, [D(null), A, B]);
    expect(t.blocks).toHaveLength(0);
  });
});

describe("edges", () => {
  it("ignores a command end with nothing started", () => {
    const t = make("gitbash");
    marks(t, [A, B, D(1)]);
    expect(t.blocks).toHaveLength(0);
  });

  it("falls back to plain when no mark comes, and recovers if one does", () => {
    const t = make("powershell");
    expect(t.state).toBe("starting");
    t.noMarks();
    expect([t.state, t.integration, t.exactInput]).toEqual(["running", "none", false]);
    marks(t, [box, A, B]);
    expect([t.state, t.integration]).toEqual(["prompt", "full"]);
    t.noMarks();
    expect(t.state).toBe("prompt");
  });

  it("a refused submit leaves the shell at its prompt", () => {
    const t = make("powershell");
    marks(t, [box, A, B]);
    t.submitted("x", 1);
    t.cancelSubmit();
    expect([t.state, t.blocks.length]).toEqual(["prompt", 0]);
  });

  it("closes the open block when the program ends", () => {
    const t = make("gitbash");
    marks(t, [A, B, E("exit"), C]);
    t.exited(0, 9);
    expect(t.state).toBe("exited");
    expect(t.blocks[0]!.state).toBe("unknown");
    t.altScreen(true);
    expect(t.state).toBe("exited");
  });

  it("continues from a snapshot in the middle of a command", () => {
    const first = make("powershell");
    marks(first, [box, A, B, E("long"), C]);
    const second = BlockTracker.restore({ terminalId: "t1", kind: "powershell" }, { ...first, state: first.state, exactInput: first.exactInput, blocks: first.blocks, cwd: first.cwd, shellCwd: null, integration: first.integration, bracketedPaste: false, lastCommand: "long", exitCode: null, runningSince: 1 });
    marks(second, [D(0), A, B]);
    expect(second.blocks).toMatchObject([{ command: "long", state: "ok" }]);
    expect(second.state).toBe("prompt");
    expect(second.exactInput).toBe(true);
  });
});

describe("what was typed at a prompt", () => {
  const atPrompt = () => {
    const tracker = make("gitbash");
    marks(tracker, [A, B]);
    return tracker;
  };

  it("is still known when the shell draws the same prompt again, as after a resize", () => {
    const tracker = atPrompt();
    tracker.typed("\x12", 1100);
    marks(tracker, [A, B]);
    expect([tracker.state, tracker.dirty]).toEqual(["prompt", true]);
  });

  it("is forgotten on Ctrl+C and at the next prompt", () => {
    const tracker = atPrompt();
    tracker.typed("abc", 1100);
    tracker.typed("\x03", 1200);
    expect(tracker.dirty).toBe(false);
    tracker.typed("abc", 1300);
    tracker.typed("\r", 1400);
    marks(tracker, [E("abc"), C, D(0), A, B]);
    expect(tracker.dirty).toBe(false);
  });
});
