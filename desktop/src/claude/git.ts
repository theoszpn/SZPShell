// Read-only facts from git about a session's folder. Git is started from an empty folder of our own,
// pointed at the project with -C, with what a repository could use to run programs switched off:
// hooks, the file monitor, log signature checks, external diff and textconv, and every content
// filter the configuration defines (each is overridden by its name). Submodules are not entered:
// their own configuration would not be covered.
import { lstat, mkdir } from "node:fs/promises";
import path from "node:path";
import type { ClaudeCommit, ClaudeFileChange } from "@szpshell/core/types";
import { isLocalPath } from "@szpshell/core/os";
import { MAC, OS } from "../os";
import { run } from "./run";

/** The hash git gives a tree with nothing in it: the start of a repository without commits. */
const EMPTY_TREE = "4b825dc642cb6eb9a060e54bf8d69288fbee4904";
const HASH = /^[0-9a-f]{40,64}$/;
const MAX_FILES = 2000;

export interface Changes {
  files: ClaudeFileChange[];
  commits: ClaudeCommit[];
}

/** What was already not committed when a session started: path to what the file looked like. */
export type DirtyFiles = Record<string, string>;

export interface Start {
  head: string;
  dirty: DirtyFiles;
}

export function parseStatus(output: string): Array<{ code: string; path: string }> {
  const parts = output.split("\0");
  const out: Array<{ code: string; path: string }> = [];
  for (let i = 0; i < parts.length; i++) {
    const part = parts[i]!;
    if (part.length < 4) continue;
    out.push({ code: part.slice(0, 2), path: part.slice(3) });
    // A rename or copy is followed by the old name.
    if (/[RC]/.test(part.slice(0, 2))) i++;
  }
  return out;
}

export function parseChanges(nameStatus: string, numstat: string, status: string): ClaudeFileChange[] {
  const files = new Map<string, ClaudeFileChange>();
  const names = nameStatus.split("\0");
  for (let i = 0; i + 1 < names.length; i += 2) {
    const code = names[i]![0];
    files.set(names[i + 1]!, { path: names[i + 1]!, added: null, removed: null, status: code === "A" ? "added" : code === "D" ? "deleted" : "modified" });
  }
  for (const line of numstat.split("\0")) {
    const match = /^(\d+|-)\t(\d+|-)\t([\s\S]+)$/.exec(line);
    const file = match && files.get(match[3]!);
    if (!file) continue;
    file.added = match[1] === "-" ? null : Number(match[1]);
    file.removed = match[2] === "-" ? null : Number(match[2]);
  }
  for (const entry of parseStatus(status)) {
    if (entry.code === "??") files.set(entry.path, { path: entry.path, added: null, removed: null, status: "untracked" });
  }
  return [...files.values()].slice(0, MAX_FILES);
}

export function parseLog(output: string): ClaudeCommit[] {
  const parts = output.split("\0");
  const out: ClaudeCommit[] = [];
  for (let i = 0; i + 2 < parts.length; i += 3) {
    const hash = parts[i]!.trim();
    if (HASH.test(hash)) out.push({ hash, subject: parts[i + 1]!.slice(0, 300), time: Number(parts[i + 2]) * 1000 });
  }
  return out;
}

export class Git {
  constructor(
    private readonly executable: () => string | null,
    private readonly emptyFolder: string,
  ) {}

  private async spawn(folder: string, config: string[], args: string[]): Promise<{ code: number; stdout: string } | null> {
    const git = this.executable();
    // A network folder can be slow or hand the Windows login to a server: left alone.
    if (!git || !isLocalPath(OS, folder)) return null;
    await mkdir(this.emptyFolder, { recursive: true });
    const env: Record<string, string | undefined> = { ...process.env, GIT_TERMINAL_PROMPT: "0", GIT_OPTIONAL_LOCKS: "0" };
    for (const key of Object.keys(env)) if (/^GIT_(DIR|WORK_TREE|INDEX_FILE|EXTERNAL_DIFF|CONFIG_PARAMETERS)$/i.test(key)) delete env[key];
    const nowhere = MAC ? "/dev/null" : "NUL";
    const fixed = ["core.fsmonitor=false", "core.excludesFile=", `core.hooksPath=${nowhere}`, "core.quotePath=false", `core.attributesFile=${nowhere}`, "log.showSignature=false"];
    const safe = ["--no-optional-locks", "-C", folder, ...[...fixed, ...config].flatMap((c) => ["-c", c])];
    return run(git, [...safe, ...args], { cwd: this.emptyFolder, env, timeoutMs: 5000 });
  }

  /**
   * Overrides for every filter the configuration names, so that comparing files runs nothing.
   * Reading the configuration runs nothing itself. Null when a name cannot be overridden.
   */
  private async filters(folder: string): Promise<string[] | null> {
    const result = await this.spawn(folder, [], ["config", "-z", "--name-only", "--get-regexp", "^filter\\..*\\.(clean|smudge|process|required)$"]);
    // 1: nothing matches.
    if (!result || (result.code !== 0 && result.code !== 1)) return null;
    const names = new Set(result.stdout.split("\0").flatMap((key) => (key ? [key.slice("filter.".length, key.lastIndexOf("."))] : [])));
    if ([...names].some((name) => name.includes("=") || name.includes("\n"))) return null;
    return [...names].flatMap((name) => [`filter.${name}.clean=`, `filter.${name}.smudge=`, `filter.${name}.process=`, `filter.${name}.required=false`]);
  }

  private async call(folder: string, args: string[]): Promise<{ code: number; stdout: string } | null> {
    const filters = await this.filters(folder);
    return filters === null ? null : this.spawn(folder, filters, args);
  }

  private async output(folder: string, args: string[]): Promise<string | null> {
    const result = await this.call(folder, args);
    return result && result.code === 0 ? result.stdout : null;
  }

  private status(folder: string): Promise<string | null> {
    return this.output(folder, ["status", "--porcelain=v1", "-z", "-uall", "--no-renames", "--ignore-submodules=all"]);
  }

  /** The current commit, "empty" for a repository without one, null outside a repository. */
  async head(folder: string): Promise<string | null> {
    if ((await this.output(folder, ["rev-parse", "--is-inside-work-tree"]))?.trim() !== "true") return null;
    const hash = (await this.output(folder, ["rev-parse", "--verify", "-q", "HEAD"]))?.trim();
    return hash && HASH.test(hash) ? hash : "empty";
  }

  /** The repository's root, to read the files status names. */
  private async root(folder: string): Promise<{ top: string; prefix: string } | null> {
    const text = await this.output(folder, ["rev-parse", "--show-toplevel", "--show-prefix"]);
    const [top, prefix = ""] = text?.split("\n") ?? [];
    return top ? { top, prefix: prefix.trim() } : null;
  }

  /** What a file looked like: its status, size and time. Enough to tell it was not touched again. */
  private async marks(top: string, entries: Array<{ code: string; path: string }>): Promise<DirtyFiles> {
    const out: DirtyFiles = {};
    await Promise.all(
      entries.slice(0, MAX_FILES).map(async (entry) => {
        const info = await lstat(path.join(top, entry.path)).catch(() => null);
        out[entry.path] = `${entry.code}:${info ? `${info.size}:${Math.round(info.mtimeMs)}` : "gone"}`;
      }),
    );
    return out;
  }

  /** Where a session starts from: the commit, and what is already not committed. */
  async start(folder: string): Promise<Start | null> {
    const head = await this.head(folder);
    if (head === null) return null;
    const [root, status] = await Promise.all([this.root(folder), this.status(folder)]);
    return { head, dirty: root && status !== null ? await this.marks(root.top, parseStatus(status)) : {} };
  }

  /** Whether this is a repository and how many files are not committed; null when git cannot say. */
  async pending(folder: string): Promise<{ repository: boolean | null; changes: number | null }> {
    const answer = await this.call(folder, ["rev-parse", "--is-inside-work-tree"]);
    if (!answer) return { repository: null, changes: null };
    // 128: not a repository.
    if (answer.code !== 0 || answer.stdout.trim() !== "true") return { repository: false, changes: null };
    const status = await this.status(folder);
    return { repository: true, changes: status === null ? null : parseStatus(status).length };
  }

  /** What changed since `start`, paths relative to the session's folder. */
  async changes(folder: string, start: string | null, dirty: DirtyFiles = {}): Promise<Changes | null> {
    const now = await this.head(folder);
    if (now === null) return null;
    // Without a remembered start only what is not committed can be told.
    const base = start === "empty" ? EMPTY_TREE : start && HASH.test(start) ? start : now === "empty" ? EMPTY_TREE : now;
    const diff = ["diff", "--no-ext-diff", "--no-textconv", "--no-renames", "--ignore-submodules=all", "-z"];
    const [status, names, numbers, root] = await Promise.all([
      this.status(folder),
      this.output(folder, [...diff, "--name-status", base, "--"]),
      this.output(folder, [...diff, "--numstat", base, "--"]),
      this.root(folder),
    ]);
    if (status === null || !root) return null;
    let commits: ClaudeCommit[] = [];
    if (now !== "empty" && base !== now) {
      const range = base === EMPTY_TREE ? "HEAD" : `${base}..HEAD`;
      commits = parseLog((await this.output(folder, ["log", "-n", "200", "--format=%H%x00%s%x00%ct%x00", range, "--"])) ?? "");
    }
    const current = await this.marks(root.top, parseStatus(status));
    const files = parseChanges(names ?? "", numbers ?? "", status)
      // Exactly as it was when the session started: not the session's doing.
      .filter((file) => dirty[file.path] === undefined || dirty[file.path] !== current[file.path])
      .map((file) => ({ ...file, path: root.prefix ? path.posix.relative(root.prefix, file.path) : file.path }));
    return { files, commits };
  }
}

export const emptyFolderIn = (userData: string) => path.join(userData, "bridge", "empty");
