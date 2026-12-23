// The branch of a folder, read from .git/HEAD: cheap enough for every prompt, and no program runs.
import { readFile, stat } from "node:fs/promises";
import path from "node:path";
import { isLocalPath } from "@szpshell/core/os";
import { OS } from "./os";

export async function gitBranch(folder: string): Promise<string | null> {
  // Network folders (WSL included) are left alone: reading them can be slow or start a machine.
  if (!isLocalPath(OS, folder)) return null;
  let current = path.resolve(folder);
  for (;;) {
    const dot = path.join(current, ".git");
    const found = await stat(dot).catch(() => null);
    if (found) {
      let gitDir = dot;
      if (found.isFile()) {
        // A worktree or submodule: the file names the real folder.
        const link = /^gitdir:\s*(.+?)\s*$/m.exec(await readSmall(dot));
        if (!link) return null;
        gitDir = path.resolve(current, link[1]!);
        if (!isLocalPath(OS, gitDir)) return null;
      }
      const head = (await readSmall(path.join(gitDir, "HEAD"))).trim();
      const ref = /^ref:\s*refs\/(?:heads\/)?(.+)$/.exec(head);
      if (ref) return ref[1]!.slice(0, 200);
      return /^[0-9a-f]{40,64}$/.test(head) ? head.slice(0, 7) : null;
    }
    const parent = path.dirname(current);
    if (parent === current) return null;
    current = parent;
  }
}

async function readSmall(file: string): Promise<string> {
  const info = await stat(file).catch(() => null);
  if (!info?.isFile() || info.size > 4096) return "";
  return readFile(file, "utf8").catch(() => "");
}
