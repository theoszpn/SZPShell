import { describe, expect, it } from "vitest";
import { completionOf, mergeHistory, newer, older, onFirstLine, onLastLine, searchHistory, startWalk } from "../src/terminal/box/history";
import { findParts, nextPart } from "../src/terminal/box/parts";

describe("history", () => {
  const entries = ["npm test", "git status", "git commit"];

  it("puts this folder first, each command once", () => {
    expect(mergeHistory([{ text: "b" }], [{ text: "a" }, { text: "b" }])).toEqual(["b", "a"]);
  });

  it("walks back and returns to what was being typed", () => {
    const one = older(startWalk(entries, "ec"))!;
    const two = older(one.walk)!;
    expect([one.value, two.value]).toEqual(["npm test", "git status"]);
    const back = newer(newer(two.walk)!.walk)!;
    expect(back.value).toBe("ec");
    expect(newer(back.walk)).toBeNull();
    expect(older(older(two.walk)!.walk)).toBeNull();
  });

  it("skips an entry equal to what is already there", () => {
    expect(older(startWalk(entries, "npm test"))!.value).toBe("git status");
  });

  it("knows the first and last line", () => {
    expect([onFirstLine("a\nb", 1), onFirstLine("a\nb", 2), onLastLine("a\nb", 1), onLastLine("a\nb", 3)]).toEqual([true, false, false, true]);
  });

  it("completes and searches", () => {
    expect(completionOf("git ", entries)).toBe("status");
    expect(completionOf("git status", entries)).toBe("");
    expect(completionOf("", entries)).toBe("");
    expect(searchHistory(entries, "COM git", 10)).toEqual(["git commit"]);
  });
});

describe("parts of a command", () => {
  const text = "git commit -m <message> <file>";
  it("finds them in order and goes round", () => {
    expect(findParts(text).map((r) => text.slice(r.start, r.end))).toEqual(["<message>", "<file>"]);
    const first = nextPart(text, 0)!;
    const second = nextPart(text, first.end)!;
    expect(text.slice(second.start, second.end)).toBe("<file>");
    expect(nextPart(text, second.end)).toEqual(first);
    expect(nextPart("plain", 0)).toBeNull();
  });
});
