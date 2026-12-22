import { describe, expect, it } from "vitest";
import { cleanPaste, cleanTitle, lineCount, needsPasteConfirm } from "../src/lib/sanitize";

describe("paste", () => {
  it("keeps text, tabs and new lines, and normalises line endings", () => {
    expect(cleanPaste("a\tb\r\nc\rd\né @#{}[]|\\~€")).toBe("a\tb\nc\nd\né @#{}[]|\\~€");
  });

  it("removes control characters, so bracketed paste cannot be closed from inside", () => {
    expect(cleanPaste("ls\x1b[201~\rrm\x03\x00\x7f\x9b")).toBe("ls[201~\nrm");
  });

  it("counts lines without the trailing ones", () => {
    expect(lineCount("a\nb\n\n")).toBe(2);
  });

  it("asks before several lines that could run one by one", () => {
    const at = (mode: "improved" | "plain", bracketedPaste: boolean, state = "prompt") => ({ mode, bracketedPaste, state });
    expect(needsPasteConfirm("one line", at("plain", false))).toBe(false);
    expect(needsPasteConfirm("a\nb", at("plain", true))).toBe(true);
    expect(needsPasteConfirm("a\nb", at("improved", false, "running"))).toBe(true);
    expect(needsPasteConfirm("a\nb", at("improved", true, "running"))).toBe(false);
    expect(needsPasteConfirm("a\nb", at("plain", true, "fullscreen"))).toBe(false);
  });
});

describe("titles", () => {
  it("strips control and direction characters and limits the length", () => {
    expect(cleanTitle("a\x1b]0;evil\x07\u202egnp.exe")).toBe("a]0;evilgnp.exe");
    expect(cleanTitle("x".repeat(500))).toHaveLength(80);
  });
});
