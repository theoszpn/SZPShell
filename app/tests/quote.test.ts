// Whatever a file is called, what is inserted is one literal argument (or nothing).
import type { ShellFamily } from "@szpshell/core/types";
import { describe, expect, it } from "vitest";
import { quoteArg, scan } from "../src/lib/quote";
import { contextOf, pathValue } from "../src/lib/suggest";

const HOSTILE = ["$(calc).txt", "a`b.txt", "it's.txt", "x\u2019y.txt", "\u2018$(calc)\u201a\u201b.txt", "%PATH%.txt", 'a"b', "a;b&c|d.txt", "Mes notes été.txt", "-rf", "a(1)^<2>.txt", "C:\\Projets\\$env\\l'été.txt"];

/** Each shell's one literal form, and what the shell reads from it. Written apart from the code. */
function read(written: string, family: ShellFamily): string | null {
  const plain = /^[\p{L}\p{M}\p{N}_.:\\/][\p{L}\p{M}\p{N}_.:\\/@-]*$/u;
  if (plain.test(written) && !(family === "bash" && written.includes("\\"))) return written;
  if (family === "powershell") return /^'(?:[^'\u2018\u2019\u201a\u201b]|['\u2018\u2019\u201a\u201b]{2})*'$/.test(written) ? written.slice(1, -1).replace(/(['\u2018\u2019\u201a\u201b])['\u2018\u2019\u201a\u201b]/g, "$1") : null;
  if (family === "bash") return /^(?:'[^']*'|\\')+$/.test(written) ? written.replace(/'([^']*)'|\\(')/g, "$1$2") : null;
  return /^"[^"%\r\n]*"$/.test(written) ? written.slice(1, -1) : null;
}

describe.each(["powershell", "bash", "cmd"] as const)("quoting for %s", (family) => {
  it("writes a hostile name as one literal argument, or refuses", () => {
    for (const name of HOSTILE) {
      const written = quoteArg(name, family);
      if (family === "cmd" && /["%]/.test(name)) expect(written, name).toBeNull();
      else {
        expect(written, name).not.toBeNull();
        expect(read(written!, family), written!).toBe(name);
        expect(scan(`cat ${written}`, family).word, written!).toBe(4);
      }
    }
  });
  it("never lets a line break or a control character through", () => {
    for (const name of ["a\nb", "a\rb", "a\u001bb", "a\u2028b", ""]) expect(quoteArg(name, family)).toBeNull();
  });
});

describe("completing a path", () => {
  it("replaces a quoted word whole, so that no quote is left open", () => {
    for (const line of ["cat 'Mes notes\\'", "cat 'a;b\\'", 'cat "Mes notes\\"', "cat 'l''été\\'"]) {
      const context = contextOf(line, line.length, "powershell")!;
      expect(context, line).toMatchObject({ kind: "path", start: 4 });
      const written = pathValue(context.word, "$(calc).txt", false, "powershell")!;
      expect(read(written, "powershell"), written).toMatch(/^[^$]*\\\$\(calc\)\.txt$/);
    }
  });
  it("keeps the home folder shorthand working in bash", () => {
    expect(pathValue("~/", "mes notes", false, "bash")).toBe("~/'mes notes'");
  });
});
