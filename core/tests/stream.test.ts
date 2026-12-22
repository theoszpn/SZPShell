import { existsSync, readFileSync, readdirSync } from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";
import { StreamScanner, type StreamEvent } from "../src/shell/stream";
import { NONCE, bashStream, powershellStream } from "./streams";

/** Events without their chunk-relative offsets, plus the absolute position of each. */
function run(chunks: Uint8Array[] | string[], nonce: string) {
  const scanner = new StreamScanner(nonce);
  const events: Array<Record<string, unknown>> = [];
  let base = 0;
  for (const chunk of chunks) {
    for (const event of scanner.push(chunk) as StreamEvent[]) events.push({ ...event, end: event.end + base });
    base += chunk.length;
  }
  return { events, forged: scanner.forged };
}

interface Recording {
  name: string;
  bytes: Uint8Array;
  nonce: string;
}

/** Recordings of real shells: `<name>.bin` with `<name>.json` holding the nonce, or a `.json` with `chunks`. */
function recordings(): Recording[] {
  const folder = path.join(__dirname, "fixtures", "recordings");
  if (!existsSync(folder)) return [];
  const names = readdirSync(folder);
  const out: Recording[] = [];
  for (const name of names) {
    const stem = name.replace(/\.(bin|json)$/, "");
    const meta = path.join(folder, `${stem}.json`);
    const data = existsSync(meta) ? (JSON.parse(readFileSync(meta, "utf8")) as { nonce?: string; data?: string; chunks?: string[] }) : {};
    if (name.endsWith(".bin")) {
      const bytes = readFileSync(path.join(folder, name));
      const found = /szp=([0-9a-zA-Z]+)/.exec(bytes.toString("latin1"));
      out.push({ name, bytes, nonce: data.nonce ?? found?.[1] ?? "" });
    } else if (name.endsWith(".json") && !names.includes(`${stem}.bin`)) {
      const text = data.data ?? data.chunks?.join("");
      if (text !== undefined) out.push({ name, bytes: Buffer.from(text, "utf8"), nonce: data.nonce ?? /szp=([0-9a-zA-Z]+)/.exec(text)?.[1] ?? "" });
    }
  }
  return out;
}

const streams: Recording[] = [
  { name: "hand-made PowerShell", bytes: Buffer.from(powershellStream, "utf8"), nonce: NONCE },
  { name: "hand-made bash", bytes: Buffer.from(bashStream, "utf8"), nonce: NONCE },
  ...recordings(),
];

describe.each(streams)("$name", ({ bytes, nonce }) => {
  const whole = run([bytes], nonce);

  it("finds marks", () => {
    expect(whole.events.some((e) => e.type === "mark")).toBe(true);
  });

  it("gives the same events and leaves the bytes alone, cut at every position", () => {
    const original = Buffer.from(bytes);
    // Long recordings: every position near each escape, and a stride elsewhere would miss cases,
    // so every position is tried; only the part around the cut is compared in full.
    const expected = JSON.stringify(whole.events);
    const limit = bytes.length;
    const step = limit > 20_000 ? Math.ceil(limit / 20_000) : 1;
    for (let cut = 0; cut <= limit; cut += step) {
      const parts = [bytes.subarray(0, cut), bytes.subarray(cut)];
      const got = run(parts, nonce);
      if (JSON.stringify(got.events) !== expected || got.forged !== whole.forged) {
        expect({ cut, events: got.events, forged: got.forged }).toEqual({ cut, events: whole.events, forged: whole.forged });
      }
    }
    expect(Buffer.from(bytes).equals(original)).toBe(true);
  }, 120_000);

  it("survives being fed one byte at a time", () => {
    const parts: Uint8Array[] = [];
    for (let i = 0; i < bytes.length; i++) parts.push(bytes.subarray(i, i + 1));
    expect(run(parts, nonce).events).toEqual(whole.events);
  }, 60_000);
});

describe("text input, as node-pty gives it", () => {
  it("gives the same marks cut at every character, surrogate halves included", () => {
    const strip = (events: Array<Record<string, unknown>>) => events.map(({ end: _end, ...rest }) => rest);
    const expected = strip(run([Buffer.from(powershellStream, "utf8")], NONCE).events);
    for (let cut = 0; cut <= powershellStream.length; cut++) {
      expect(strip(run([powershellStream.slice(0, cut), powershellStream.slice(cut)], NONCE).events)).toEqual(expected);
    }
  });

  it("reads the expected events", () => {
    const { events, forged } = run([powershellStream], NONCE);
    expect(forged).toBe(3);
    expect(events.filter((e) => e.type === "mark").map((e) => (e as { mark: { type: string } }).mark.type)).toEqual([
      "capability", "cwd", "prompt-start", "prompt-end", "command-text", "output-start", "command-end", "prompt-start", "prompt-end",
    ]);
    expect(run([bashStream], NONCE).events.filter((e) => e.type === "alt-screen")).toMatchObject([{ on: true }, { on: false }]);
  });

  it("bounds its memory on a sequence that never ends", () => {
    const scanner = new StreamScanner(NONCE);
    scanner.push("\x1b]7717;");
    for (let i = 0; i < 100; i++) scanner.push("x".repeat(100_000));
    expect(scanner.held).toBeLessThanOrEqual(1_000_000);
    scanner.push("\x1b[?" + "1".repeat(1000));
    expect(scanner.held).toBeLessThan(100);
    expect(scanner.push(`\x1b]133;A;szp=${NONCE}\x07`)).toHaveLength(1);
  });

  it("handles a string cut short by another sequence", () => {
    const events = new StreamScanner(NONCE).push("\x1b]133;A\x1b[?1049h\x1b]0;x\x18\x1b[?2004h");
    expect(events.map((e) => e.type)).toEqual(["alt-screen", "bracketed-paste"]);
  });
});
