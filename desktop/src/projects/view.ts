// What project detection may see of a folder: its own entries, and small files at most one level
// down. Nothing is run.
import { existsSync, readFileSync, readdirSync, statSync } from "node:fs";
import path from "node:path";
import type { FolderView } from "@szpshell/core/projects/detect.ts";

const MAX_ENTRIES = 2000;
const MAX_FILE = 256_000;

/** `relative` inside `folder`, at most `depth` folders down, or null. */
function inside(folder: string, relative: string, depth: number): string | null {
  const parts = relative.split(/[\\/]/);
  if (parts.length > depth + 1 || parts.some((p) => p === "" || p === "." || p === ".." || p.includes(":"))) return null;
  return path.join(folder, ...parts);
}

export function folderView(folder: string): FolderView | null {
  let entries: FolderView["entries"];
  try {
    entries = readdirSync(folder, { withFileTypes: true })
      .slice(0, MAX_ENTRIES)
      .map((e) => ({ name: e.name, dir: e.isDirectory() }));
  } catch {
    return null;
  }
  return {
    entries,
    read(relative) {
      const file = inside(folder, relative, 1);
      if (!file) return null;
      try {
        const info = statSync(file);
        return info.isFile() && info.size <= MAX_FILE ? readFileSync(file, "utf8").replace(/^\uFEFF/, "") : null;
      } catch {
        return null;
      }
    },
    exists(relative) {
      // `.venv/Scripts/python.exe` is two levels down, and only asked whether it is there.
      const file = inside(folder, relative, 2);
      return file !== null && existsSync(file);
    },
  };
}
