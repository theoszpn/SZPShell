// The new desktop parts that need no window: git facts, big event files, folders, processes.
import { execFileSync } from "node:child_process";
import { existsSync, mkdirSync, mkdtempSync, writeFileSync } from "node:fs";
import { devNull } from "node:os";
import path from "node:path";
import { describe, expect, it } from "vitest";
import { Git } from "../src/claude/git";
import { EventStore } from "../src/claude/store";
import { createFolder, folderName, gitBranches, npmScripts } from "../src/folders/info";
import { scanFolders } from "../src/folders/scan";
import { NIGHT_FACTS } from "@szpshell/core/types";
import { nightChecks } from "../src/claude/night";
import { isRunnable } from "../src/runnable";
import * as check from "../src/validate";
import { MAC } from "../src/os";
import { commandProcesses } from "../src/projects/processes";
import { folderView } from "../src/projects/view";

const base = path.resolve(__dirname, "..", "..", ".tmp", "desktop-unit");
mkdirSync(base, { recursive: true });
const fresh = () => mkdtempSync(path.join(base, "t-"));

// Git (for Windows, or Apple's) is part of what is tested: without it these tests fail.
const gitExe = MAC ? "/usr/bin/git" : [process.env.ProgramFiles, process.env["ProgramFiles(x86)"]].map((root) => path.join(root ?? "", "Git", "cmd", "git.exe")).find((f) => existsSync(f));

describe("git facts", () => {
  const git = new Git(() => gitExe!, path.join(base, "empty"));
  const env = { ...process.env, GIT_CONFIG_GLOBAL: MAC ? devNull : "NUL", GIT_CONFIG_NOSYSTEM: "1" };
  const run = (cwd: string, ...args: string[]) => execFileSync(gitExe!, ["-c", "user.name=Ada", "-c", "user.email=ada@example.invalid", ...args], { cwd, env, stdio: "pipe" });

  it("leaves out what was already not committed, and names files from the session's folder", { timeout: 30_000 }, async () => {
    const repo = fresh();
    const folder = path.join(repo, "sous");
    mkdirSync(folder);
    for (const name of ["a.txt", "b.txt"]) writeFileSync(path.join(folder, name), "one\n");
    run(repo, "init", "-q");
    run(repo, "add", "-A");
    run(repo, "commit", "-qm", "first");
    writeFileSync(path.join(folder, "a.txt"), "changed before the session\n");
    writeFileSync(path.join(folder, "old-note.txt"), "there before\n");
    const start = (await git.start(folder))!;
    writeFileSync(path.join(folder, "b.txt"), "changed by the session\n");
    writeFileSync(path.join(repo, "new.txt"), "new\n");
    const changes = (await git.changes(folder, start.head, start.dirty))!;
    expect(changes.files.map((f) => [f.path, f.status]).sort()).toEqual([["../new.txt", "untracked"], ["b.txt", "modified"]]);
  });

  it("runs no content filter of the repository", { timeout: 30_000 }, async () => {
    const repo = fresh();
    const marker = path.join(repo, "..", `${path.basename(repo)}-ran`).replace(/\\/g, "/");
    writeFileSync(path.join(repo, "a.txt"), "one\n");
    run(repo, "init", "-q");
    run(repo, "add", "-A");
    run(repo, "commit", "-qm", "first");
    writeFileSync(path.join(repo, ".gitattributes"), "*.txt filter=trap\n");
    run(repo, "config", "filter.trap.clean", `echo ran > "${marker}"; cat`);
    // The same length, so that git has to read the content to know.
    writeFileSync(path.join(repo, "a.txt"), "two\n");
    const changes = await git.changes(repo, null);
    expect(changes?.files.map((f) => f.path)).toContain("a.txt");
    expect(existsSync(marker)).toBe(false);
  });
});

describe("a very large event file", () => {
  it("is streamed, keeping the last events and every rare one", { timeout: 60_000 }, async () => {
    const folder = fresh();
    const event = (time: number, type: string) => JSON.stringify({ time, sessionId: "s", subagentId: null, type, label: "x".repeat(600), details: {} });
    const lines = [event(1, "commit")];
    for (let i = 2; i <= 60_000; i++) lines.push(event(i, "tool"));
    writeFileSync(path.join(folder, "s.jsonl"), `${lines.join("\n")}\nnot json\n`);
    const events = await new EventStore(folder).read("s");
    expect(events.length).toBe(50_001);
    expect(events[0]?.type).toBe("commit");
    expect(events.at(-1)?.time).toBe(60_000);
  });
});

describe("folders", () => {
  it("walks to the asked depth, skipping what is never worth it", async () => {
    const root = fresh();
    for (const made of ["alpha/beta/gamma", "node_modules/dep", ".cache/x"]) mkdirSync(path.join(root, made), { recursive: true });
    const found = await scanFolders({ roots: [{ path: root, depth: 2 }, { path: "\\\\server\\share", depth: 2 }], cap: 100, exclude: [] });
    expect(found.map((f) => path.relative(root, f)).sort()).toEqual(["", "alpha", path.join("alpha", "beta")]);
    expect(await scanFolders({ roots: [{ path: root, depth: 4 }], cap: 2, exclude: [] })).toHaveLength(2);
  });

  it("creates only a plain new folder", async () => {
    const root = fresh();
    expect(await createFolder(root, "nouveau é")).toBe(path.join(root, "nouveau é"));
    expect(await createFolder(root, "nouveau é")).toBeNull();
    for (const bad of ["..", "a\\b", "a/b", "CON", "nul.txt", "fin.", "x:y", ""]) expect(folderName(bad)).toBe(false);
  });

  it("reads branches and scripts without running anything", async () => {
    const root = fresh();
    mkdirSync(path.join(root, ".git", "refs", "heads", "essai"), { recursive: true });
    writeFileSync(path.join(root, ".git", "refs", "heads", "main"), "");
    writeFileSync(path.join(root, ".git", "refs", "heads", "essai", "un"), "");
    writeFileSync(path.join(root, ".git", "packed-refs"), `${"a".repeat(40)} refs/heads/ancien\n${"b".repeat(40)} refs/tags/v1\n`);
    writeFileSync(path.join(root, "package.json"), JSON.stringify({ scripts: { dev: "x", "a b": "y" } }));
    expect(await gitBranches(root)).toEqual(["ancien", "essai/un", "main"]);
    expect(await npmScripts(root)).toEqual(["dev"]);
    const view = folderView(root)!;
    expect(view.read("package.json")).toContain("scripts");
    expect(view.read("..\\package.json")).toBeNull();
    expect(view.read("a/b/c")).toBeNull();
  });
});

describe("commandProcesses", () => {
  const row = (pid: number, parent: number, name: string, started: number) => ({ pid, parent, name, started });
  it("takes what the terminal runs, never its shell", () => {
    const rows = [row(10, 1, "powershell.exe", 100), row(11, 10, "node.exe", 110), row(12, 10, "old.exe", 50), row(13, 99, "conhost.exe", 120), row(14, 99, "other.exe", 120)];
    expect(commandProcesses(rows, 10, [10, 11, 13])).toEqual([11]);
  });
  it("sees through Git's launcher", () => {
    const rows = [row(10, 1, "bash.exe", 100), row(11, 10, "bash.exe", 101), row(12, 11, "node.exe", 110), row(13, 77, "sleep.exe", 111)];
    expect(commandProcesses(rows, 10, [10, 11, 12, 13]).sort()).toEqual([12, 13]);
  });
});


describe("night checks", () => {
  it("send exactly the facts the interface reads", { timeout: 30_000 }, async () => {
    const checks = await nightChecks(fresh(), "auto", {
      onBattery: () => false,
      keptAwake: () => false,
      gitPending: async () => ({ repository: true, changes: 0 }),
      userSettings: async () => null,
      claudeJson: null,
    });
    // Windows Update is asked only on Windows.
    expect(checks.map((c) => c.id).sort()).toEqual(Object.keys(NIGHT_FACTS).filter((id) => !MAC || id !== "windows-update").sort());
    for (const check of checks) expect([check.id, Object.keys(check.facts).sort()]).toEqual([check.id, [...NIGHT_FACTS[check.id]].sort()]);
  });
});

describe("what is written with a layout", () => {
  it("keeps no command that carries a secret", () => {
    const pane = { id: "p", profileId: "powershell", kind: "powershell", cwd: null, title: null, claudeSessionId: null, mode: null };
    const snapshot = (lastCommand: string) => check.snapshot({ savedAt: 1, activeWorkspaceId: null, workspaces: [{ id: "w", name: "", activePaneId: null, maximizedPaneId: null, root: { type: "pane", pane: { ...pane, lastCommand } } }] });
    const kept = (command: string) => (snapshot(command).workspaces[0]!.root as { pane: { lastCommand: string | null } }).pane.lastCommand;
    expect(kept("npm run dev")).toBe("npm run dev");
    expect(kept("curl -H \"Authorization: Bearer abcdefghijklmnop1234567890\" x")).toBeNull();
  });
  it("sends a saved Claude pane to claude.start", () => {
    expect(() => check.createOptions({ profileId: "claude", cols: 80, rows: 24 })).toThrow(/claude\.start/);
    expect(isRunnable("a.vsix")).toBe(true);
  });
});
