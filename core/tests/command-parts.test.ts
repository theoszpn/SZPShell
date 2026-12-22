import { describe, expect, it } from "vitest";
import { findParts, nextPart } from "../src/commands/parts";
import { searchCommands } from "../src/commands/search";
import { allPackCommands } from "../src/commands";
import type { SavedCommand } from "../src/types";

const names = (text: string) => findParts(text).map((p) => p.name);

describe("findParts", () => {
  it("gives the position and name of each part", () => {
    const text = 'ssh "<user>@<host>"';
    expect(findParts(text)).toEqual([
      { start: 5, end: 11, name: "user" },
      { start: 12, end: 18, name: "host" },
    ]);
    expect(text.slice(5, 11)).toBe("<user>");
  });

  it("accepts digits, dots, dashes, spaces and accents", () => {
    expect(names('a "<key-file>" "<new name>" "<v1.2>" "<requête>"')).toEqual(["key-file", "new name", "v1.2", "requête"]);
  });

  it("ignores redirections, comparisons and here-documents", () => {
    for (const text of ["a < b", "if (a < b && c > d)", "sort < in > out", "cmd 2>&1", "cat <in >out", "cat <<eof>log", "echo hi > file.txt", "a <> b", '"<Project>"', "<!-- x -->", `<${"a".repeat(31)}>`]) {
      expect(names(text), text).toEqual([]);
    }
  });
});

describe("nextPart", () => {
  const text = 'scp "<file>" "<user>@<host>:"';

  it("walks the parts and comes back to the first", () => {
    const seen: string[] = [];
    let caret = 0;
    for (let i = 0; i < 4; i++) {
      const part = nextPart(text, caret)!;
      seen.push(part.name);
      caret = part.end;
    }
    expect(seen).toEqual(["file", "user", "host", "file"]);
  });

  it("returns null without parts", () => {
    expect(nextPart("git status", 0)).toBeNull();
  });
});

const command = (id: string, over: Partial<SavedCommand> = {}): SavedCommand => ({
  id,
  title: { fr: "Éteindre la machine", en: "Shut the machine down" },
  explanation: { fr: "Arrête tout.", en: "Stops everything." },
  text: { all: "halt" },
  tags: ["power"],
  danger: "normal",
  source: "user",
  pinned: false,
  useCount: 0,
  lastUsed: null,
  ...over,
});

describe("searchCommands", () => {
  const ids = (list: SavedCommand[]) => list.map((c) => c.id);

  it("ignores accents and case, in the chosen language", () => {
    const list = [command("a")];
    expect(ids(searchCommands(list, "ETEINDRE", "fr", "bash"))).toEqual(["a"]);
    expect(ids(searchCommands(list, "eteindre", "en", "bash"))).toEqual([]);
  });

  it("looks in explanation, tags and text, and needs every word", () => {
    const list = [command("a")];
    for (const q of ["everything", "power", "halt", "power halt", ""]) expect(ids(searchCommands(list, q, "en", "cmd")), q).toEqual(["a"]);
    expect(searchCommands(list, "power zebra", "en", "cmd")).toEqual([]);
  });

  it("puts pinned first, then the most used, then the given order", () => {
    const list = [command("a"), command("b", { useCount: 2 }), command("c", { pinned: true }), command("d"), command("e", { useCount: 5 })];
    expect(ids(searchCommands(list, "", "en", "bash"))).toEqual(["c", "e", "b", "a", "d"]);
    expect(ids(list)).toEqual(["a", "b", "c", "d", "e"]);
  });

  it("keeps only what the shell can run, and searches that shell's text", () => {
    const list = [command("bash-only", { text: { bash: "df -h" } }), command("both", { text: { powershell: "Get-Volume", bash: "df -h" } })];
    expect(ids(searchCommands(list, "", "en", "powershell"))).toEqual(["both"]);
    expect(ids(searchCommands(list, "df", "en", "powershell"))).toEqual([]);
    expect(searchCommands(list, "df", "en", "cmd")).toEqual([]);
  });

  it("finds pack commands as a beginner would ask", () => {
    const found = (q: string) => ids(searchCommands(allPackCommands(), q, "fr", "powershell"));
    expect(found("port")).toContain("windows-fixes.port-user");
    expect(found("commit")).toContain("git.commit");
    expect(found("sudo apt")).toEqual([]);
  });
});
