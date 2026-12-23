// Looking at the user's files. Opening never runs anything: programs and scripts are refused.
import { shell } from "electron";
import { spawn } from "node:child_process";
import { existsSync } from "node:fs";
import { readdir, realpath, stat } from "node:fs/promises";
import path from "node:path";
import type { DirEntry } from "@szpshell/core/types";
import { MAC } from "./os";
import { isRunnable } from "./runnable";
import { localPath } from "./validate";

const MAX_ENTRIES = 5000;

export async function list(folder: string): Promise<DirEntry[] | null> {
  const entries = await readdir(folder, { withFileTypes: true }).catch(() => null);
  return (
    entries
      ?.slice(0, MAX_ENTRIES)
      // Links are listed by name; what they point to is not followed here.
      .map((e) => ({ name: e.name, path: path.join(folder, e.name), dir: e.isDirectory() }))
      .sort((a, b) => Number(b.dir) - Number(a.dir) || a.name.localeCompare(b.name)) ?? null
  );
}

export async function exists(paths: string[]): Promise<Array<{ path: string; exists: boolean; dir: boolean }>> {
  return Promise.all(
    paths.map(async (p) => {
      let found = null;
      try {
        found = await stat(localPath(p));
      } catch {
        /* not a local path, or not there */
      }
      return { path: p, exists: found !== null, dir: found?.isDirectory() ?? false };
    }),
  );
}

export async function open(target: string): Promise<boolean> {
  if (isRunnable(target)) return false;
  // A link may lead to a program: what would really be opened is checked too.
  const real = await realpath(target).catch(() => null);
  if (!real) return false;
  try {
    if (isRunnable(localPath(real))) return false;
    // macOS runs a file that has permission to, whatever its name.
    if (MAC) {
      const info = await stat(real);
      if (info.isFile() && (info.mode & 0o111) !== 0) return false;
    }
  } catch {
    return false;
  }
  return (await shell.openPath(real)) === "";
}

export const fileExists = (file: string): boolean => existsSync(file);

export function findVsCode(): string | null {
  if (MAC) {
    const inside = ["Visual Studio Code.app", "Contents", "Resources", "app", "bin", "code"];
    const folders = ["/Applications", ...(process.env.HOME ? [path.join(process.env.HOME, "Applications")] : [])];
    return folders.map((folder) => path.join(folder, ...inside)).find((file) => existsSync(file)) ?? null;
  }
  const roots = [process.env.LOCALAPPDATA && path.join(process.env.LOCALAPPDATA, "Programs"), process.env.ProgramFiles];
  for (const root of roots) {
    if (!root) continue;
    const exe = path.join(root, "Microsoft VS Code", "Code.exe");
    if (existsSync(exe)) return exe;
  }
  return null;
}

export async function openInEditor(target: string, line?: number, column?: number): Promise<boolean> {
  const code = findVsCode();
  const found = await stat(target).catch(() => null);
  if (!code || !found) return false;
  const args = found.isDirectory() || line === undefined ? [target] : ["--goto", `${target}:${line}:${column ?? 1}`];
  const env = { ...process.env };
  delete env.ELECTRON_RUN_AS_NODE;
  const child = spawn(code, args, { detached: true, stdio: "ignore", env });
  child.on("error", () => undefined);
  child.unref();
  return true;
}

export async function showInFolder(target: string): Promise<boolean> {
  if (!(await stat(target).catch(() => null))) return false;
  shell.showItemInFolder(target);
  return true;
}
