// SZPFlow can receive a folder from version 1.2.0 on. Only its per-user install is looked for.
import { spawn } from "node:child_process";
import { existsSync } from "node:fs";
import path from "node:path";
import { readJson } from "./past";

export function atLeast(version: string, wanted: [number, number, number]): boolean {
  const match = /^(\d+)\.(\d+)\.(\d+)/.exec(version);
  if (!match) return false;
  for (let i = 0; i < 3; i++) {
    const part = Number(match[i + 1]);
    if (part !== wanted[i]) return part > wanted[i]!;
  }
  return true;
}

/** The program to start, or null when it is absent or too old. */
export async function findSzpflow(localAppData: string | null): Promise<string | null> {
  if (!localAppData) return null;
  const folder = path.join(localAppData, "Programs", "SZPFlow");
  const exe = path.join(folder, "SZPFlow.exe");
  if (!existsSync(exe)) return null;
  // Electron reads inside an asar archive like inside a folder.
  const manifest = await readJson(path.join(folder, "resources", "app.asar", "package.json"), 200_000);
  return typeof manifest?.version === "string" && atLeast(manifest.version, [1, 2, 0]) ? exe : null;
}

export function startSzpflow(exe: string, folder: string): void {
  const env = { ...process.env };
  delete env.ELECTRON_RUN_AS_NODE;
  const child = spawn(exe, ["--open", folder], { detached: true, stdio: "ignore", env });
  child.on("error", () => undefined);
  child.unref();
}
