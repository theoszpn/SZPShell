// Walks the chosen roots, level by level, and lists folders. Read-only. Links and junctions are
// never followed, network paths never opened, and the walk stops at a cap.
import { execFile } from "node:child_process";
import { readdir } from "node:fs/promises";
import path from "node:path";
import { isSkippedFolder } from "@szpshell/core/folders/rank.ts";
import { isLocalPath } from "@szpshell/core/os";
import { MAC, OS } from "../os";

export interface Root {
  path: string;
  /** Levels below the root that are listed. */
  depth: number;
}

export interface ScanRequest {
  roots: Root[];
  cap: number;
  /** Folders left out with everything inside (SZPShell's own data). */
  exclude: string[];
}

/**
 * Folders macOS asks a permission question for, or that hold no work: the background index leaves
 * them alone, so that nothing is asked before the user did anything. A folder he goes to is recorded
 * with the visits, whatever its place.
 */
export const GUARDED = ["Desktop", "Documents", "Downloads", "Library", "Pictures", "Music", "Movies", "Applications"];

/** Names with the Hidden or System attribute, which Node cannot read. Asked for the roots only. */
function hiddenNames(folder: string): Promise<Set<string>> {
  // macOS: what starts with a dot, and the folders it guards with a permission question of their own.
  if (MAC) return readdir(folder).then((names) => new Set([...names.filter((n) => n.startsWith(".")), ...GUARDED].map((n) => n.toLowerCase())), () => new Set<string>());
  const cmd = path.join(process.env.SystemRoot || "C:\\Windows", "System32", "cmd.exe");
  const ask = (attribute: string) =>
    new Promise<string[]>((resolve) => {
      // A fixed line: the folder is the working folder, never part of the command.
      execFile(cmd, ["/d", "/u", "/c", `dir /b /a:${attribute}`], { cwd: folder, encoding: "buffer", timeout: 5000, windowsHide: true }, (error, stdout) =>
        resolve(error ? [] : stdout.toString("utf16le").split(/\r?\n/).filter(Boolean)),
      );
    });
  return Promise.all([ask("hd"), ask("sd")]).then((lists) => new Set(lists.flat().map((n) => n.toLowerCase())));
}

/** Local drive folders only. */
export const onDrive = (folder: string): boolean => isLocalPath(OS, folder);

export async function scanFolders(request: ScanRequest): Promise<string[]> {
  const found = new Map<string, string>();
  const excluded = new Set(request.exclude.map((p) => path.resolve(p).toLowerCase()));
  const add = (folder: string) => {
    if (found.size < request.cap) found.set(folder.toLowerCase(), folder);
  };
  // Every root's first level before any second level: the cap keeps the shallow folders.
  let level: Array<{ folder: string; left: number; root: boolean }> = [];
  for (const root of request.roots) {
    if (!onDrive(root.path)) continue;
    const folder = path.resolve(root.path);
    add(folder);
    level.push({ folder, left: root.depth, root: true });
  }
  const listed = new Map<string, number>();
  while (level.length > 0 && found.size < request.cap) {
    const next: typeof level = [];
    for (let i = 0; i < level.length && found.size < request.cap; i += 16) {
      await Promise.all(
        level.slice(i, i + 16).map(async ({ folder, left, root }) => {
          // Roots overlap (home is under C:\): the deeper request wins, once.
          if (left <= 0 || (listed.get(folder.toLowerCase()) ?? 0) >= left) return;
          listed.set(folder.toLowerCase(), left);
          const entries = await readdir(folder, { withFileTypes: true }).catch(() => []);
          const hidden = root ? await hiddenNames(folder) : null;
          for (const entry of entries) {
            // A junction or symbolic link reports itself as a link, not as a folder.
            if (!entry.isDirectory() || entry.isSymbolicLink() || isSkippedFolder(entry.name) || hidden?.has(entry.name.toLowerCase())) continue;
            const child = path.join(folder, entry.name);
            if (excluded.has(child.toLowerCase())) continue;
            add(child);
            if (left > 1) next.push({ folder: child, left: left - 1, root: false });
          }
        }),
      );
    }
    level = next;
  }
  return [...found.values()];
}
