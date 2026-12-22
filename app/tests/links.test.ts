import { describe, expect, it } from "vitest";
import { findCandidates } from "../src/terminal/links/candidates";
import { resolvePath } from "../src/terminal/pathResolve";

const found = (line: string) => findCandidates(line).map((c) => [c.path, c.line, c.column]);

describe("paths in output", () => {
  it("reads line and column in the usual forms", () => {
    expect(found("    at src/app.ts:12:5")).toEqual([["src/app.ts", 12, 5]]);
    expect(found("src\\app.ts(12,5): error TS2322")).toEqual([["src\\app.ts", 12, 5]]);
    expect(found('  File "x.py", line 3, in <module>')).toEqual([["x.py", 3, null]]);
    expect(found('at "C:\\Program Files\\a b\\c.txt" now')).toEqual([["C:\\Program Files\\a b\\c.txt", null, null]]);
  });

  it("takes files and folders, leaves addresses and versions", () => {
    expect(found("see README.md, src/pages and ./out/.")).toEqual([["README.md", null, null], ["src/pages", null, null], ["./out/", null, null]]);
    expect(found("Local: http://localhost:5190/src/a.ts (vite 8.4.2)")).toEqual([]);
    expect(found("x".repeat(5000))).toEqual([]);
  });

  const at = (cwd: string | null, kind: "powershell" | "gitbash" | "wsl" = "powershell") => ({ kind, cwd, home: "C:\\Users\\sam" });

  it("resolves them from the block's folder", () => {
    expect(resolvePath("src/app.ts", at("C:\\Projets\\meteo"))).toBe("C:\\Projets\\meteo\\src\\app.ts");
    expect(resolvePath("..\\a", at("C:\\Projets\\meteo"))).toBe("C:\\Projets\\a");
    expect(resolvePath("\\Windows", at("D:\\x"))).toBe("D:\\Windows");
    expect(resolvePath("~/notes.txt", at(null))).toBe("C:\\Users\\sam\\notes.txt");
    expect(resolvePath("/c/Projets", at(null, "gitbash"))).toBe("C:\\Projets");
    expect(resolvePath("/mnt/d/x", at(null, "wsl"))).toBe("D:\\x");
  });

  it("does not guess", () => {
    expect(resolvePath("src", at(null))).toBeNull();
    expect(resolvePath("$HOME/x", at("C:\\a"))).toBeNull();
  });
});
