import { describe, expect, it } from "vitest";
import { decodeText, parseMark, parseOsc } from "../src/shell/marks";

const N = "abc123";

describe("marks", () => {
  it("reads each mark", () => {
    expect(parseMark(`133;A;szp=${N}`, N)).toEqual({ kind: "mark", mark: { type: "prompt-start" } });
    expect(parseMark(`133;D;-1073741510;szp=${N}`, N)).toEqual({ kind: "mark", mark: { type: "command-end", exitCode: -1073741510 } });
    expect(parseMark(`133;D;;szp=${N}`, N)).toEqual({ kind: "mark", mark: { type: "command-end", exitCode: null } });
    expect(parseMark(`7717;${N};W;C:\\a;b`, N)).toEqual({ kind: "mark", mark: { type: "cwd", path: "C:\\a;b" } });
    expect(parseMark(`7717;${N};E;b64:ZWNobyDDqQ==`, N)).toEqual({ kind: "mark", mark: { type: "command-text", text: "echo é" } });
    expect(parseMark(`7717;${N};F;box`, N)).toEqual({ kind: "mark", mark: { type: "capability", name: "box" } });
  });

  it("decodes bash escapes without confusing a written backslash-n with a new line", () => {
    expect(decodeText("esc:a\\\\nb\\nc")).toBe("a\\nb\nc");
  });

  it("refuses forged marks", () => {
    for (const payload of ["133;D;0", "133;D;0;szp=0000", `133;D;szp=${N};0`, "7717;0000;W;C:\\x", "7717;", `7717;${N}x;W;a`]) {
      expect(parseMark(payload, N).kind, payload).toBe("forged");
    }
    expect(parseMark("133;A;szp=", "").kind).toBe("forged");
  });

  it("ignores malformed and huge payloads", () => {
    for (const payload of ["", "133", "133;Z;szp=abc123", `7717;${N};Q;x`, `7717;${N};E;b64:@@@`, `7717;${N};W;`, "0;title"]) {
      expect(parseMark(payload, N).kind, payload).toBe("other");
    }
    expect(parseOsc("7717", `${N};E;${"x".repeat(2_000_000)}`, N).kind).toBe("other");
    expect(parseMark(`133;D;99999999999999999999;szp=${N}`, N)).toEqual({ kind: "mark", mark: { type: "command-end", exitCode: null } });
  });
});
