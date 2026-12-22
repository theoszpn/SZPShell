import { describe, expect, it } from "vitest";
import { highlight } from "../src/terminal/box/highlight";

const kinds = (text: string, family: "powershell" | "cmd" | "bash" = "powershell") => highlight(text, family).filter((s) => s.kind !== "plain").map((s) => [s.kind, s.text]);

describe("syntax colours", () => {
  it("never changes the text", () => {
    const awkward = ['git commit -m "été `"x`" $env:USER', "echo 'unclosed", "a|b && c ; d > e 2>&1", "  \n\t<p> # c", 'echo "@#{}[]|\\~€"\nSelect-String <pattern>', "%PATH% & dir /b", "${x} $? $_", ""];
    for (const family of ["powershell", "cmd", "bash"] as const) {
      for (const text of awkward) expect(highlight(text, family).map((s) => s.text).join("")).toBe(text);
    }
  });

  it("names command, flags, strings, variables, paths and operators", () => {
    expect(kinds('git commit -m "fix $env:USER" .\\src\\app.ts | more')).toEqual([
      ["command", "git"],
      ["flag", "-m"],
      ["string", '"fix '],
      ["variable", "$env:USER"],
      ["string", '"'],
      ["path", ".\\src\\app.ts"],
      ["operator", "|"],
      ["command", "more"],
    ]);
  });

  it("follows each shell", () => {
    expect(kinds("dir /b %TEMP%", "cmd")).toEqual([["command", "dir"], ["flag", "/b"], ["variable", "%TEMP%"]]);
    expect(kinds("ls /b # no", "bash")).toEqual([["command", "ls"], ["path", "/b"], ["comment", "# no"]]);
    // In single quotes nothing is a variable.
    expect(kinds("echo '$HOME'", "bash")).toEqual([["command", "echo"], ["string", "'$HOME'"]]);
  });

  it("marks the parts to fill, not comparisons", () => {
    expect(kinds("cp <source> <target folder>").filter(([k]) => k === "part")).toEqual([["part", "<source>"], ["part", "<target folder>"]]);
    expect(kinds("test a < b > c").some(([k]) => k === "part")).toBe(false);
  });
});
