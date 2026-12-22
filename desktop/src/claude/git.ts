// Read-only facts from git about a session's folder. Git is started from an empty folder of our own,
// pointed at the project with -C, with what a repository could use to run programs switched off.
import { mkdir } from "node:fs/promises";
import path from "node:path";
import type { ClaudeCommit, ClaudeFileChange } from "@szpshell/core/types";
import { run } from "./run";

/** The hash git gives a tree with nothing in it: the start of a repository without commits. */
const EMPTY_TREE = "4b825dc642cb6eb9a060e54bf8d69288fbee4904";
const HASH = /^[0-9a-f]{40,64}$/;
const MAX_FILES = 2000;

export interface Changes {
  files: ClaudeFileChange[];
  commits: ClaudeCommit[];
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

  private async call(folder: string, args: string[]): Promise<{ code: number; stdout: string } | null> {
    const git = this.executable();
    // A network folder can be slow or hand the Windows login to a server: left alone.
    if (!git || !/^[A-Za-z]:[\\/]/.test(folder)) return null;
    await mkdir(this.emptyFolder, { recursive: true });
    const env: Record<string, string | undefined> = { ...process.env, GIT_TERMINAL_PROMPT: "0", GIT_OPTIONAL_LOCKS: "0" };
    for (const key of Object.keys(env)) if (/^GIT_(DIR|WORK_TREE|INDEX_FILE|EXTERNAL_DIFF|CONFIG_PARAMETERS)$/i.test(key)) delete env[key];
    const safe = ["-C", folder, "-c", "core.fsmonitor=false", "-c", "core.excludesFile=", "-c", "core.hooksPath=NUL", "-c", "core.quotePath=false"];
    return run(git, [...safe, ...args], { cwd: this.emptyFolder, env, timeoutMs: 5000 });
  }

  private async output(folder: string, args: string[]): Promise<string | null> {
    const result = await this.call(folder, args);
    return result && result.code === 0 ? result.stdout : null;
  }

  /** The current commit, "empty" for a repository without one, null outside a repository. */
  async head(folder: string): Promise<string | null> {
    if ((await this.output(folder, ["rev-parse", "--is-inside-work-tree"]))?.trim() !== "true") return null;
    const hash = (await this.output(folder, ["rev-parse", "--verify", "-q", "HEAD"]))?.trim();
    return hash && HASH.test(hash) ? hash : "empty";
  }

  /** True with nothing to commit, null when git cannot say. */
  async clean(folder: string): Promise<boolean | null> {
    const status = await this.output(folder, ["status", "--porcelain=v1", "-z"]);
    return status === null ? null : status === "";
  }

  /** What changed since `start`, paths relative to the repository's root. */
  async changes(folder: string, start: string | null): Promise<Changes | null> {
    const now = await this.head(folder);
    if (now === null) return null;
    // Without a remembered start only what is not committed can be told.
    const base = start === "empty" ? EMPTY_TREE : start && HASH.test(start) ? start : now === "empty" ? EMPTY_TREE : now;
    const diff = ["diff", "--no-ext-diff", "--no-textconv", "--no-renames", "-z"];
    const [status, names, numbers] = await Promise.all([
      this.output(folder, ["status", "--porcelain=v1", "-z", "-uall"]),
      this.output(folder, [...diff, "--name-status", base, "--"]),
      this.output(folder, [...diff, "--numstat", base, "--"]),
    ]);
    if (status === null) return null;
    let commits: ClaudeCommit[] = [];
    if (now !== "empty" && base !== now) {
      const range = base === EMPTY_TREE ? "HEAD" : `${base}..HEAD`;
      commits = parseLog((await this.output(folder, ["log", "-n", "200", "--format=%H%x00%s%x00%ct%x00", range, "--"])) ?? "");
    }
    return { files: parseChanges(names ?? "", numbers ?? "", status), commits };
  }
}

export const emptyFolderIn = (userData: string) => path.join(userData, "bridge", "empty");
