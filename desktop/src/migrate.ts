// The first builds kept their data in %APPDATA%\@szpshell\desktop, later ones in %APPDATA%\SZPShell.
// Once, what SZPShell itself stored is copied across. The old folder is only read, so going back to
// the earlier build, or copying again by hand, stays possible.
import { constants } from "node:fs";
import { copyFile, mkdir, readdir, rename, rm, stat, writeFile } from "node:fs/promises";
import path from "node:path";

/** Written in the new folder once a copy was tried: it is never tried again. */
export const MARKER = "copied-from-earlier-version.json";

/** The files of the storage layer. Chromium's caches and the bridge's generated files are not ours to carry. */
const FILES = ["ssh-hosts", "history", "commands", "prompts", "folders", "folder-index", "projects", "workspaces", "snapshot"].map((name) => `${name}.json`);
const FOLDERS = ["claude-events", "images"];
/** Last, like the marker: a copy cut off before the end is tried again. */
const SETTINGS = "settings.json";

export interface Copied {
  files: number;
  /** Paths, relative to the data folder, that could not be copied. */
  failed: string[];
}

const exists = (file: string) =>
  stat(file).then(
    () => true,
    (error: NodeJS.ErrnoException) => {
      if (error.code === "ENOENT") return false;
      throw error;
    },
  );

/** Returns what was copied, or null when there was nothing to do. */
export async function copyEarlierData(from: string, to: string): Promise<Copied | null> {
  // A new folder already in use (a build between the two kept no marker) still gets what it lacks:
  // nothing it holds is ever replaced.
  if ((await exists(path.join(to, MARKER))) || !(await exists(from))) return null;
  const result: Copied = { files: 0, failed: [] };

  /** Whole or not at all, and never over a file the new folder already has. */
  const copy = async (name: string) => {
    const target = path.join(to, name);
    const temporary = `${target}.copying`;
    try {
      if (!(await exists(path.join(from, name))) || (await exists(target))) return;
      await mkdir(path.dirname(target), { recursive: true });
      await rm(temporary, { force: true });
      await copyFile(path.join(from, name), temporary, constants.COPYFILE_EXCL);
      await rename(temporary, target);
      result.files++;
    } catch {
      result.failed.push(name);
      await rm(temporary, { force: true }).catch(() => undefined);
    }
  };

  for (const name of FILES) await copy(name);
  for (const folder of FOLDERS) {
    try {
      for (const entry of await readdir(path.join(from, folder), { withFileTypes: true })) if (entry.isFile()) await copy(path.join(folder, entry.name));
    } catch (error) {
      if ((error as NodeJS.ErrnoException).code !== "ENOENT") result.failed.push(folder);
    }
  }
  await copy(SETTINGS);

  await mkdir(to, { recursive: true });
  await writeFile(path.join(to, MARKER), JSON.stringify(result));
  return result;
}
