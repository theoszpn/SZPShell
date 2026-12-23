// These tests only read the packs: no command is ever run.
import { describe, expect, it } from "vitest";
import { dangerLevel } from "../src/commands/danger";
import { allPackCommands, familyOf, PACKS, textFor } from "../src/commands";
import { findParts } from "../src/commands/parts";
import type { Bilingual, SavedCommand } from "../src/types";

const DOMAINS = [
  "git-scm.com",
  "docs.python.org",
  "pip.pypa.io",
  "docs.conda.io",
  "code.claude.com",
  "docs.npmjs.com",
  "nodejs.org",
  "learn.microsoft.com",
  "docs.platformio.org",
  "arduino.github.io",
  "docs.espressif.com",
  "www.raspberrypi.com",
  "man7.org",
  "www.gnu.org",
  "www.openssh.com",
  "docs.brew.sh",
  "support.apple.com",
];

const FORBIDDEN = [
  /executionpolicy/i,
  /\breg(\.exe)?\s+(add|delete|import)\b/i,
  /\b(set|new|remove)-itemproperty\b/i,
  /\bhk(lm|cu):/i,
  /set-mppreference|add-mppreference/i,
  /netsh\s+(advfirewall|firewall)/i,
  /set-netfirewall/i,
  /\bbcdedit\b/i,
  /\btakeown\b/i,
  /icacls\b.*\/grant/i,
  /\b(curl|wget|iwr|irm)\b.*\|\s*(sh|bash|iex)\b/i,
  /\biex\b|invoke-expression/i,
];

const commands = allPackCommands();
const recipes = PACKS.flatMap((pack) => pack.recipes);
const variants = (text: SavedCommand["text"]) => Object.values(text) as string[];
const everyText = [...commands.map((c) => c.text), ...recipes.flatMap((r) => r.steps.map((s) => s.text))];

const sentences: Bilingual[] = [
  ...PACKS.flatMap((p) => [p.title, p.about]),
  ...commands.flatMap((c) => [c.title, c.explanation, ...(c.options ?? []).map((o) => o.about)]),
  ...recipes.flatMap((r) => [r.title, r.explanation, ...r.steps.map((s) => s.title)]),
];
const SAME_IN_BOTH = new Set(["Git", "Claude Code", "Raspberry Pi"]);

/** Option words of a line, outside quotes: `-x`, `--long`, or a Windows `/x`. */
const flagsOf = (line: string) =>
  line
    .replace(/"[^"]*"/g, '""')
    .split(/\s+/)
    .filter((word) => /^--?[A-Za-z]/.test(word) || /^\/-?[a-z]+(-[a-z])?(:|$)/.test(word))
    .map((word) => word.replace(/[:=].*$/, ""));

describe("packs", () => {
  it("are the nine packs, each with 12 to 25 commands", () => {
    expect(PACKS.map((p) => p.id)).toEqual(["git", "python", "claude-code", "raspberry-pi", "esp32-arduino", "npm-node", "windows-fixes", "files-folders", "macos"]);
    for (const pack of PACKS) {
      expect(pack.commands.length, pack.id).toBeGreaterThanOrEqual(12);
      expect(pack.commands.length, pack.id).toBeLessThanOrEqual(25);
    }
  });

  it("have unique ids, the pack as source and untouched usage", () => {
    const ids = [...commands, ...recipes].map((c) => c.id);
    expect(new Set(ids).size).toBe(ids.length);
    for (const pack of PACKS) {
      for (const item of [...pack.commands, ...pack.recipes]) {
        expect(item.id.startsWith(`${pack.id}.`), item.id).toBe(true);
        expect(item.source, item.id).toBe(`pack:${pack.id}`);
      }
    }
    for (const c of commands) expect([c.pinned, c.useCount, c.lastUsed], c.id).toEqual([false, 0, null]);
  });

  it("say everything in French and in English, soberly", () => {
    for (const s of sentences) {
      expect(s.fr.trim(), s.en).not.toBe("");
      expect(s.en.trim(), s.fr).not.toBe("");
      if (!SAME_IN_BOTH.has(s.en)) expect(s.fr, s.en).not.toBe(s.en);
      for (const line of [s.fr, s.en]) expect(line).not.toMatch(/!|\p{Extended_Pictographic}/u);
    }
  });

  it("cite official documentation", () => {
    for (const c of commands) {
      const url = new URL(c.sourceUrl ?? "");
      expect(url.protocol, c.id).toBe("https:");
      expect(DOMAINS, c.id).toContain(url.hostname);
    }
  });

  it("declare the danger level that the rules find, in every shell", () => {
    for (const c of commands) for (const line of variants(c.text)) expect(dangerLevel(line), `${c.id}: ${line}`).toBe(c.danger);
    const rank = { normal: 0, caution: 1, destructive: 2 };
    for (const r of recipes) {
      const worst = Math.max(...r.steps.flatMap((s) => variants(s.text)).map((line) => rank[dangerLevel(line)]));
      expect(rank[r.danger], r.id).toBe(worst);
    }
  });

  it("never weaken Windows security or run downloaded code", () => {
    for (const text of everyText) for (const line of variants(text)) for (const rule of FORBIDDEN) expect(line).not.toMatch(rule);
  });

  it("name the same parts in every shell, always inside quotes", () => {
    for (const text of everyText) {
      // The user fills in the same things whatever the shell.
      const names = variants(text).map((line) => findParts(line).map((p) => p.name).join(","));
      expect(new Set(names).size, variants(text).join(" | ")).toBe(1);
      for (const line of variants(text)) {
        const unquoted = line.replace(/"[^"]*"/g, '""');
        expect(findParts(unquoted), line).toEqual([]);
      }
    }
  });

  it("explain each option they use, and no option they do not use", () => {
    for (const c of commands) {
      const used = new Set(variants(c.text).flatMap(flagsOf));
      const explained = (c.options ?? []).map((o) => o.flag);
      expect([...used].filter((flag) => !explained.includes(flag)), c.id).toEqual([]);
      expect(explained.filter((flag) => !used.has(flag)), c.id).toEqual([]);
    }
  });

  it("offer recipes of at least two steps, each available in the shells it lists", () => {
    expect(recipes.length).toBeGreaterThanOrEqual(5);
    for (const r of recipes) {
      expect(r.steps.length, r.id).toBeGreaterThanOrEqual(2);
      for (const family of ["powershell", "cmd", "bash"] as const) for (const s of r.steps) expect(textFor(s, family), r.id).not.toBeNull();
    }
  });
});

describe("textFor and familyOf", () => {
  it("prefers the shell's own text, then the common one", () => {
    const item = { text: { all: "a", cmd: "c" } };
    expect(textFor(item, "cmd")).toBe("c");
    expect(textFor(item, "bash")).toBe("a");
    expect(textFor({ text: { bash: "b" } }, "powershell")).toBeNull();
  });

  it("maps every kind of terminal", () => {
    const kinds = ["powershell", "pwsh", "cmd", "gitbash", "wsl", "ssh", "claude", "serial"] as const;
    expect(kinds.map(familyOf)).toEqual(["powershell", "powershell", "cmd", "bash", "bash", "bash", "powershell", "powershell"]);
  });
});
