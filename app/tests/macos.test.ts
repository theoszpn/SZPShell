// The Mac side of the interface: its keys, how they are written, its paths, quoting and fonts.
import { allPackCommands } from "@szpshell/core/commands/index";
import type { TerminalKind } from "@szpshell/core/types";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { setLanguage, t } from "../src/i18n";
import { fontStack } from "../src/lib/fonts";
import { commandFamily, setOs } from "../src/lib/os";
import { appliesHere, visiblePacks } from "../src/lib/packs";
import { actionFolder, actionShell, paneChoice } from "../src/lib/projectRun";
import { baseName, joinPath, lastParts, middlePath, segments } from "../src/lib/paths";
import { quoteArg, scan } from "../src/lib/quote";
import { chordOf, chordsOf, chordText, isValidChord, shortcutFor, shortcutList } from "../src/shortcuts";
import { routeKey } from "../src/terminal/keys";
import { resolvePath } from "../src/terminal/pathResolve";

const key = (k: string, mods: Partial<{ ctrlKey: boolean; shiftKey: boolean; altKey: boolean; metaKey: boolean; code: string }> = {}) => ({ key: k, ctrlKey: false, shiftKey: false, altKey: false, metaKey: false, ...mods });
const cmd = { metaKey: true };
const cmdShift = { metaKey: true, shiftKey: true };

describe("on Windows", () => {
  it("has no Mac shortcut, key or word", () => {
    expect(shortcutList().map((s) => s.id)).not.toContain("clear");
    expect(shortcutFor(key("t", cmd), {})).toBeNull();
    expect(shortcutFor(key("k", { ctrlKey: true }), {})).toBeNull();
    expect(chordText("Ctrl+Shift+T")).toBe("Ctrl+Shift+T");
    setLanguage("en");
    expect(t("welcome.theme.hint")).toContain("Windows");
  });
});

describe("on a Mac", () => {
  beforeAll(() => {
    setOs("macos");
    setLanguage("en");
  });
  afterAll(() => setOs("windows"));

  it("takes Command for the app and never Control, which is the shell's", () => {
    for (const k of ["c", "d", "z", "l", "r", "v", "a", "e", "k", "u", "w", "t"]) {
      expect(shortcutFor(key(k, { ctrlKey: true }), {}), k).toBeNull();
      expect(shortcutFor(key(k, { ctrlKey: true, shiftKey: true }), {}), k).toBeNull();
    }
    expect(shortcutFor(key("t", cmd), {})).toBe("new-terminal");
    expect(shortcutFor(key("w", cmd), {})).toBe("close-pane");
    expect(shortcutFor(key("c", cmd), {})).toBe("copy");
    expect(shortcutFor(key("v", cmd), {})).toBe("paste");
    expect(shortcutFor(key("k", cmd), {})).toBe("clear");
    expect(shortcutFor(key("f", cmd), {})).toBe("find");
    expect(shortcutFor(key(",", cmd), {})).toBe("settings");
    expect(shortcutFor(key("d", cmd), {})).toBe("split-right");
    expect(shortcutFor(key("D", cmdShift), {})).toBe("split-down");
    expect(shortcutFor(key("P", cmdShift), {})).toBe("palette");
    expect(shortcutFor(key("ArrowUp", cmd), {})).toBe("previous-block");
  });

  it("finds the bracket keys by their place on an AZERTY keyboard", () => {
    expect(shortcutFor(key("]", { ...cmd, code: "BracketRight" }), {})).toBe("next-pane");
    expect(shortcutFor(key("$", { ...cmd, code: "BracketRight" }), {})).toBe("next-pane");
    expect(shortcutFor(key("Dead", { ...cmd, code: "BracketLeft" }), {})).toBe("previous-pane");
    expect(shortcutFor(key("}", { ...cmdShift, code: "BracketRight" }), {})).toBe("next-workspace");
  });

  it("leaves to macOS what is its own", () => {
    for (const k of ["q", "h", "m", "a", "x", "z", " ", "Tab"]) expect(shortcutFor(key(k, cmd), {}), k).toBeNull();
    for (const chord of ["Ctrl+Q", "Ctrl+Shift+4", "Ctrl+Alt+T"]) expect(isValidChord(chord), chord).toBe(false);
    expect(chordOf(key("t", { metaKey: true, altKey: true }))).toBeNull();
    expect(chordOf(key("t", { metaKey: true, ctrlKey: true }))).toBeNull();
  });

  it("keeps the stored format: a choice made as Ctrl is made with Command", () => {
    expect(shortcutFor(key("Y", cmdShift), { "toggle-mode": "Ctrl+Shift+Y" })).toBe("toggle-mode");
    expect(chordsOf({})["new-terminal"]).toBe("Ctrl+T");
    // A chord the user chose wins over another action's default.
    expect(shortcutFor(key("t", cmd), { find: "Ctrl+T" })).toBe("find");
  });

  it("has no duplicate and only valid defaults", () => {
    const chords = shortcutList().map((s) => s.chord);
    expect(new Set(chords).size).toBe(chords.length);
    expect(chords.filter((chord) => !isValidChord(chord))).toEqual([]);
  });

  it("writes chords with the Mac's symbols", () => {
    expect(chordText("Ctrl+T")).toBe("⌘T");
    expect(chordText("Ctrl+Shift+D")).toBe("⇧⌘D");
    expect(chordText("Ctrl+Shift+Enter")).toBe("⇧⌘↩");
    expect(chordText("Ctrl+ArrowUp")).toBe("⌘↑");
    expect(chordText("Ctrl+,")).toBe("⌘,");
    expect(chordText("F1")).toBe("F1");
  });

  it("gives Control+C and Control+V to the program", () => {
    const press = { key: "c", ctrlKey: true, altKey: false, shiftKey: false, metaKey: false, altGraph: false };
    for (const boxActive of [false, true]) {
      expect(routeKey(press, { boxActive, hasSelection: true, isClaude: false, mac: true })).toBe("terminal");
      for (const k of ["v", "d", "z", "l"]) expect(routeKey({ ...press, key: k }, { boxActive, hasSelection: false, isClaude: false, mac: true })).toBe("terminal");
    }
  });

  it("speaks its own words", () => {
    expect(t("welcome.theme.hint")).toContain("macOS");
    expect(t("link.action.folder")).toBe("Reveal in Finder");
    setLanguage("fr");
    expect(t("welcome.theme.hint")).toContain("macOS");
    setLanguage("en");
  });

  it("names every kind of terminal", () => {
    // Typed so that a new kind cannot be forgotten here.
    const kinds: Record<TerminalKind, true> = { powershell: true, pwsh: true, cmd: true, gitbash: true, wsl: true, zsh: true, bash: true, ssh: true, serial: true, claude: true };
    for (const kind of Object.keys(kinds)) expect(t(`pane.kind.${kind}`), kind).not.toContain("⟦");
  });

  it("cuts POSIX paths into parts, from ~ inside the home folder", () => {
    expect(segments("/Users/sam/dev").map((s) => s.path)).toEqual(["/", "/Users", "/Users/sam", "/Users/sam/dev"]);
    expect(segments("/Users/sam/dev", "/Users/sam")).toEqual([
      { label: "~", path: "/Users/sam" },
      { label: "dev", path: "/Users/sam/dev" },
    ]);
    expect(segments("/Users/samuel", "/Users/sam")[0]).toEqual({ label: "/", path: "/" });
    expect(segments("~/dev/a b").map((s) => s.path)).toEqual(["~", "~/dev", "~/dev/a b"]);
    expect(segments("/tmp/a\\b").map((s) => s.label)).toEqual(["/", "tmp", "a\\b"]);
    expect(segments("/")).toEqual([{ label: "/", path: "/" }]);
  });

  it("shortens, joins and resolves them", () => {
    const long = "/Users/sam/Documents/projets/meteo/src/pages/releves.ts";
    expect(middlePath(long, 30)).toMatch(/^\/Users.*…\/releves\.ts$/);
    expect(middlePath("~/dev", 30)).toBe("~/dev");
    expect(baseName("/Users/sam/dev/")).toBe("dev");
    expect(lastParts("/Users/sam/dev/app.ts")).toBe("dev/app.ts");
    expect(joinPath("/Users/sam/", "src/app.ts")).toBe("/Users/sam/src/app.ts");
    expect(joinPath("C:\\Projets", "src/app.ts")).toBe("C:\\Projets\\src\\app.ts");
    const context = { kind: "zsh" as const, cwd: "/Users/sam/dev", home: "/Users/sam" };
    expect(resolvePath("src/app.ts", context)).toBe("/Users/sam/dev/src/app.ts");
    expect(resolvePath("../x", context)).toBe("/Users/sam/x");
    expect(resolvePath("~/notes", context)).toBe("/Users/sam/notes");
    expect(resolvePath("/etc/hosts", context)).toBe("/etc/hosts");
    expect(resolvePath("$HOME/x", context)).toBeNull();
  });

  it("runs project actions in the user's shell, in POSIX folders", () => {
    expect(actionShell("zsh")).toBe("zsh");
    expect(actionShell("bash")).toBe("bash");
    const folder = actionFolder("/Users/sam/meteo", "web/app");
    expect(folder).toBe("/Users/sam/meteo/web/app");
    expect(paneChoice({ kind: "zsh", state: "prompt", cwd: `${folder}/` }, folder)).toBe("reuse");
    expect(paneChoice({ kind: "zsh", state: "prompt", cwd: "/Users/sam" }, folder)).toBe("move");
    expect(paneChoice({ kind: "powershell", state: "prompt", cwd: folder }, folder)).toBe("new");
  });

  it("quotes for zsh and bash", () => {
    for (const name of ["Mes notes.txt", "l'été.txt", 'a "b"', "$HOME.txt", "a!b.txt", "!!", "=ls", "~moi", "a*?[1].txt", "#x", "été déjà.md"]) {
      const written = quoteArg(name, "bash")!;
      // Single quotes hold everything; a quote itself is written outside them.
      expect(written.replace(/'([^']*)'|\\(')/g, "$1$2"), written).toBe(name);
      expect(written, name).toMatch(/^(?:'[^']*'|\\')+$|^[\p{L}\p{N}_.:/@-]+$/u);
      expect(scan(`cat ${written}`, "bash").word).toBe(4);
    }
    expect(quoteArg("été.txt", "bash")).toBe("été.txt");
    expect(quoteArg("!x", "bash")).toBe("'!x'");
  });

  it("treats every shell as of the bash family and hides what is for Windows", () => {
    expect(commandFamily("zsh")).toBe("bash");
    expect(commandFamily("claude")).toBe("bash");
    expect(visiblePacks().map((p) => p.id)).not.toContain("windows-fixes");
    const shown = allPackCommands().filter((c) => appliesHere(c, "zsh"));
    expect(shown.some((c) => c.id === "files-folders.explorer" || c.source === "pack:windows-fixes")).toBe(false);
    expect(shown.some((c) => c.source === "pack:raspberry-pi" && !c.text.all)).toBe(false);
    expect(allPackCommands().filter((c) => appliesHere(c, "ssh")).some((c) => c.source === "pack:raspberry-pi" && !c.text.all)).toBe(true);
  });

  it("falls back to the Mac's fonts when the stored one is the Windows default", () => {
    expect(fontStack("Cascadia Mono")).toBe('"SF Mono", Menlo, monospace');
    expect(fontStack("Fira Code")).toBe('"Fira Code", "SF Mono", Menlo, monospace');
  });
});
