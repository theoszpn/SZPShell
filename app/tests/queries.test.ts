// @vitest-environment node
// The window's xterm must never answer a terminal query: the host's headless terminal does.
import { Terminal } from "@xterm/xterm";
import { describe, expect, it } from "vitest";
import { swallowQueries } from "../src/lib/queries";

const QUERIES = {
  DA1: "\x1b[c",
  "DA1 with 0": "\x1b[0c",
  DA2: "\x1b[>c",
  DA3: "\x1b[=c",
  "DSR status": "\x1b[5n",
  "DSR cursor": "\x1b[6n",
  "DSR private": "\x1b[?6n",
  DECRQM: "\x1b[4$p",
  "DECRQM private": "\x1b[?2004$p",
  XTVERSION: "\x1b[>q",
  "window size": "\x1b[18t",
  "cell size": "\x1b[16t",
  "palette colour": "\x1b]4;1;?\x07",
  foreground: "\x1b]10;?\x07",
  background: "\x1b]11;?\x1b\\",
  cursor: "\x1b]12;?\x07",
  DECRQSS: "\x1bP$qm\x1b\\",
  XTGETTCAP: "\x1bP+q544e\x1b\\",
  keyboard: "\x1b[?u",
};

async function answersTo(input: string, swallow: boolean): Promise<string> {
  const terminal = new Terminal({ allowProposedApi: true, windowOptions: { getWinSizeChars: true, getCellSizePixels: true } });
  if (swallow) swallowQueries(terminal.parser);
  let sent = "";
  terminal.onData((data) => (sent += data));
  terminal.onBinary((data) => (sent += data));
  await new Promise<void>((done) => terminal.write(input, done));
  terminal.dispose();
  return sent;
}

describe("terminal queries", () => {
  it("would be answered by a plain xterm (the test can fail)", async () => {
    expect(await answersTo(QUERIES.DA1, false)).not.toBe("");
    expect(await answersTo(QUERIES["DSR cursor"], false)).not.toBe("");
    expect(await answersTo(QUERIES.DECRQSS, false)).not.toBe("");
  });

  it.each(Object.entries(QUERIES))("sends nothing back for %s", async (_name, query) => {
    expect(await answersTo(query, true)).toBe("");
  });

  it("still draws ordinary output around them", async () => {
    const terminal = new Terminal({ allowProposedApi: true });
    swallowQueries(terminal.parser);
    await new Promise<void>((done) => terminal.write("before \x1b[c\x1b]11;?\x07after", done));
    expect(terminal.buffer.active.getLine(0)?.translateToString(true)).toBe("before after");
  });
});
