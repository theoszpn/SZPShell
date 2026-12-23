// Small facts about one folder, read without starting any program, and the one thing that writes
// there: a new empty folder.
import { mkdir, readFile, readdir, stat } from "node:fs/promises";
import path from "node:path";
import { isLocalPath } from "@szpshell/core/os";
import { OS } from "../os";

const MAX_BRANCHES = 500;
const RESERVED = /^(con|prn|aux|nul|com[0-9¹²³]|lpt[0-9¹²³])(\..*)?$/i;

/** A single folder name Windows accepts and that means what it says. */
export function folderName(value: string): boolean {
  return value.length > 0 && value.length <= 200 && !/[\u0000-\u001f\\/:*?"<>|]/.test(value) && !/[. ]$/.test(value) && !/^\.{1,2}$/.test(value) && !RESERVED.test(value);
}

export async function createFolder(parent: string, name: string): Promise<string | null> {
  if (!folderName(name) || !(await stat(parent).catch(() => null))?.isDirectory()) return null;
  const made = path.join(parent, name);
  try {
    // Not recursive: an existing folder is not reported as made.
    await mkdir(made);
    return made;
  } catch {
    return null;
  }
}

async function small(file: string, max = 1_000_000): Promise<string | null> {
  const info = await stat(file).catch(() => null);
  if (!info?.isFile() || info.size > max) return null;
  return readFile(file, "utf8").catch(() => null);
}

const local = (folder: string) => isLocalPath(OS, folder);

/** The repository's common git folder, or null. */
async function gitFolder(folder: string): Promise<string | null> {
  if (!local(folder)) return null;
  let current = path.resolve(folder);
  for (;;) {
    const dot = path.join(current, ".git");
    const found = await stat(dot).catch(() => null);
    if (found) {
      let dir = dot;
      if (found.isFile()) {
        const link = /^gitdir:\s*(.+?)\s*$/m.exec((await small(dot, 4096)) ?? "");
        if (!link) return null;
        dir = path.resolve(current, link[1]!);
      }
      // A worktree keeps its branches in the main repository.
      const common = (await small(path.join(dir, "commondir"), 4096))?.trim();
      if (common) dir = path.resolve(dir, common);
      return local(dir) ? dir : null;
    }
    const parent = path.dirname(current);
    if (parent === current) return null;
    current = parent;
  }
}

export async function gitBranches(folder: string): Promise<string[]> {
  const git = await gitFolder(folder);
  if (!git) return [];
  const branches = new Set<string>();
  const walk = async (dir: string, prefix: string, depth: number): Promise<void> => {
    for (const entry of await readdir(dir, { withFileTypes: true }).catch(() => [])) {
      if (branches.size >= MAX_BRANCHES) return;
      if (entry.isDirectory() && depth < 6) await walk(path.join(dir, entry.name), `${prefix}${entry.name}/`, depth + 1);
      else if (entry.isFile() && !entry.name.endsWith(".lock")) branches.add(`${prefix}${entry.name}`);
    }
  };
  await walk(path.join(git, "refs", "heads"), "", 0);
  for (const line of ((await small(path.join(git, "packed-refs"), 4_000_000)) ?? "").split("\n")) {
    const match = /^[0-9a-f]{40,64} refs\/heads\/(.+?)\r?$/.exec(line);
    if (match && branches.size < MAX_BRANCHES) branches.add(match[1]!);
  }
  return [...branches].filter((b) => b.length <= 200 && !/[\u0000-\u0020]/.test(b)).sort((a, b) => a.localeCompare(b));
}

export async function npmScripts(folder: string): Promise<string[]> {
  const text = await small(path.join(folder, "package.json"), 256_000);
  if (text === null) return [];
  try {
    const scripts = (JSON.parse(text.replace(/^\uFEFF/, "")) as { scripts?: unknown } | null)?.scripts;
    if (typeof scripts !== "object" || scripts === null) return [];
    // Only names that are safe on a command line without quotes: they are offered for insertion.
    return Object.keys(scripts).filter((s) => /^[A-Za-z0-9][A-Za-z0-9._:-]{0,80}$/.test(s)).slice(0, 200);
  } catch {
    return [];
  }
}
