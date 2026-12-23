import { chmodSync, mkdirSync, mkdtempSync, writeFileSync } from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";
import { parseChanges, parseLog } from "../src/claude/git";
import { findClaude } from "../src/claude/programs";
import { Registry } from "../src/claude/registry";
import { EventStore } from "../src/claude/store";
import { atLeast, findSzpflow } from "../src/claude/szpflow";
import { resolveHome } from "../src/home";
import { Storage } from "../src/storage";
import * as check from "../src/validate";
import { MAC } from "../src/os";

const base = path.resolve(__dirname, "../../.tmp/unit");
mkdirSync(base, { recursive: true });
const fresh = () => mkdtempSync(path.join(base, "claude-"));
const write = (file: string, text = "") => {
  mkdirSync(path.dirname(file), { recursive: true });
  writeFileSync(file, text);
  return file;
};

describe("validation of what the window asks", () => {
  const options = { folder: MAC ? "/p" : "C:\\p", model: "haiku", effort: "high", mode: "auto", name: "n", prompt: "p" };
  it("accepts a well-formed session", () => {
    expect(check.sessionOptions({ ...options, resumeId: "abc", fork: true, night: true })).toMatchObject({ mode: "auto", resumeId: "abc", night: true });
  });
  it.each([
    { mode: "bypassPermissions" },
    { model: "--dangerously-skip-permissions" },
    { model: "a b" },
    { effort: "extreme" },
    { folder: "\\\\server\\share" },
    { folder: "relative" },
    { resumeId: "-x" },
    { resumeId: "..\\..\\x" },
    { night: "yes" },
  ])("refuses %o", (patch) => {
    expect(() => check.sessionOptions({ ...options, ...patch })).toThrow();
  });
  it("checks ids, answers and pages", () => {
    for (const bad of ["", ".hidden", "a/b", "con", "nul.x", 3]) expect(() => check.sessionId(bad)).toThrow();
    expect(() => check.permissionAnswer({ behavior: "always" })).toThrow();
    expect(check.permissionAnswer({ behavior: "deny", message: "" })).toEqual({ behavior: "deny" });
    expect(check.permissionAnswer({ behavior: "allow", extra: 1 })).toEqual({ behavior: "allow" });
    expect(() => check.settingsPage("sound")).toThrow();
    expect(() => check.claudeRequestId("a b")).toThrow();
  });
});

describe("home override", () => {
  it("replaces the home everywhere", () => {
    const [own, other, real] = MAC ? ["/t/home", "/other", "/real"] : ["C:\\t\\home", "C:\\other", "C:\\real"];
    const home = resolveHome({ SZPSHELL_HOME: own, CLAUDE_CONFIG_DIR: other }, real!);
    expect(home).toMatchObject({ home: own, claude: path.join(own!, ".claude"), claudeJson: path.join(own!, ".claude.json") });
  });
  it("never reads the real ~/.claude in a test without its own home", () => {
    expect(resolveHome({ SZPSHELL_TEST: "1" }, "C:\\real")).toMatchObject({ claude: null, claudeJson: null });
    expect(resolveHome({}, "C:\\real").claude).toBe(path.join("C:\\real", ".claude"));
  });
});

// Launchers as npm writes them on Windows.
describe.runIf(!MAC)("finding claude", () => {
  it("reads a launcher instead of running a shell, and ignores the current folder", () => {
    const folder = fresh();
    const node = write(path.join(folder, "node.exe"));
    const script = write(path.join(folder, "node_modules", "pkg", "cli.js"));
    write(path.join(folder, "claude.cmd"), '@ECHO off\r\n"%_prog%"  "%dp0%\\node_modules\\pkg\\cli.js" %*\r\n');
    expect(findClaude({ PATH: `.;relative;${folder}` })).toEqual({ file: node, args: [script] });
    const exe = write(path.join(folder, "node_modules", "@anthropic-ai", "claude-code", "bin", "claude.exe"));
    expect(findClaude({ PATH: folder })).toEqual({ file: exe, args: [] });
    expect(findClaude({ PATH: "." })).toBeNull();
  });
  it("uses only the override in a test", () => {
    const folder = fresh();
    write(path.join(folder, "claude.exe"));
    expect(findClaude({ PATH: folder, SZPSHELL_TEST: "1" })).toBeNull();
    const bin = write(path.join(folder, "other.exe"));
    expect(findClaude({ PATH: folder, SZPSHELL_TEST: "1", SZPSHELL_CLAUDE_BIN: bin })).toEqual({ file: bin, args: [] });
  });
});

describe.runIf(MAC)("finding claude on macOS", () => {
  it("takes an executable on PATH, never one of the current folder, and only the override in a test", () => {
    const folder = fresh();
    const program = write(path.join(folder, "claude"), "#!/bin/sh\n");
    expect(findClaude({ PATH: folder })).toBeNull();
    chmodSync(program, 0o755);
    expect(findClaude({ PATH: `.:relative:${folder}` })).toEqual({ file: program, args: [] });
    expect(findClaude({ PATH: "." })).toBeNull();
    expect(findClaude({ PATH: folder, SZPSHELL_TEST: "1" })).toBeNull();
    expect(findClaude({ PATH: folder, SZPSHELL_TEST: "1", SZPSHELL_CLAUDE_BIN: program })).toEqual({ file: program, args: [] });
  });
});

describe("SZPFlow", () => {
  it("needs version 1.2.0", async () => {
    expect([atLeast("1.2.0", [1, 2, 0]), atLeast("1.10.0", [1, 2, 0]), atLeast("1.1.9", [1, 2, 0]), atLeast("x", [1, 2, 0])]).toEqual([true, true, false, false]);
    const local = fresh();
    expect(await findSzpflow(local)).toBeNull();
    const app = path.join(local, "Programs", "SZPFlow");
    const exe = write(path.join(app, "SZPFlow.exe"));
    write(path.join(app, "resources", "app.asar", "package.json"), '{"version":"1.1.0"}');
    expect(await findSzpflow(local)).toBeNull();
    write(path.join(app, "resources", "app.asar", "package.json"), '{"version":"1.2.0"}');
    expect(await findSzpflow(local)).toBe(exe);
  });
});

describe("git output", () => {
  it("joins names, counts and untracked files", () => {
    expect(parseChanges("M\0a.ts\0A\0b é.ts\0D\0c\0", "3\t1\ta.ts\x00-\t-\tb é.ts\x000\t9\tc\0", "?? new.txt\0 M a.ts\0")).toEqual([
      { path: "a.ts", added: 3, removed: 1, status: "modified" },
      { path: "b é.ts", added: null, removed: null, status: "added" },
      { path: "c", added: 0, removed: 9, status: "deleted" },
      { path: "new.txt", added: null, removed: null, status: "untracked" },
    ]);
    const hash = "a".repeat(40);
    expect(parseLog(`${hash}\0Fix it\x0012\0\n${hash}\0Two\x0013\0`).map((c) => [c.subject, c.time])).toEqual([["Fix it", 12000], ["Two", 13000]]);
  });
});

describe("sessions across restarts", () => {
  const make = (folder: string) => {
    const released: string[] = [];
    const store = new EventStore(folder);
    const registry = new Registry(store, new Storage(folder), { session: () => undefined, event: () => undefined, limits: () => undefined, discovered: () => undefined, release: (id) => released.push(id) });
    return { registry, store, released };
  };
  const hook = (name: string, more: object = {}) => ({ session_id: "s1", cwd: "C:\\p", hook_event_name: name, ...more });

  it("keeps history, masks secrets and marks a vanished session failed", async () => {
    const folder = fresh();
    const first = make(folder);
    first.registry.hook(hook("UserPromptSubmit", { prompt: "use token=ghp_abcdefghijklmnop1234" }), null, null);
    await first.registry.flush();
    const second = make(folder);
    await second.registry.load(90);
    expect(second.registry.get("s1")!.tracked.session.state.value).toBe("error");
    const events = await second.store.read("s1");
    expect(events.map((e) => e.type)).toEqual(["prompt", "error"]);
    expect(JSON.stringify(events) + JSON.stringify(second.registry.list())).not.toContain("ghp_abcdefghijklmnop1234");
    await second.registry.remove("s1");
    expect(await second.store.read("s1")).toEqual([]);
    expect(second.registry.list()).toEqual([]);
  });

  it("releases a held request nobody can see, and one the session moved past", async () => {
    const { registry, released } = make(fresh());
    registry.hook({ nonsense: true }, null, "r-1");
    expect(released).toEqual(["r-1"]);
    const tool = { tool_name: "Bash", tool_input: { command: "npm i" } };
    registry.hook(hook("PermissionRequest", tool), null, "r-2");
    expect(released).toEqual(["r-1"]);
    registry.hook(hook("PostToolUse", { ...tool, tool_use_id: "u" }), null, null);
    expect(released).toEqual(["r-1", "r-2"]);
    await registry.flush();
  });
});
