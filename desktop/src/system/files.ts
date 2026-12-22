// The files SZPShell itself writes for the user: pasted images, saved output, exported commands.
import { randomBytes } from "node:crypto";
import { mkdir, readFile, readdir, rm, stat, writeFile } from "node:fs/promises";
import path from "node:path";
import { BrowserWindow, dialog, type FileFilter } from "electron";
import type { SavedCommand } from "@szpshell/core/types";
import { isRunnable } from "../runnable";
import * as check from "../validate";

export const MAX_IMAGE = 20 * 1024 * 1024;
const MAX_IMPORT = 2 * 1024 * 1024;

/** The kind of picture, from its first bytes; anything else is not one. */
export function imageKind(data: Uint8Array): "png" | "jpg" | "gif" | "webp" | null {
  const at = (offset: number, ...bytes: number[]) => bytes.every((b, i) => data[offset + i] === b);
  if (at(0, 0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a)) return "png";
  if (at(0, 0xff, 0xd8, 0xff)) return "jpg";
  if (at(0, 0x47, 0x49, 0x46, 0x38) && (data[4] === 0x37 || data[4] === 0x39) && data[5] === 0x61) return "gif";
  if (at(0, 0x52, 0x49, 0x46, 0x46) && at(8, 0x57, 0x45, 0x42, 0x50)) return "webp";
  return null;
}

export const imagesFolder = (userData: string) => path.join(userData, "images");

/** The name is ours: what the page suggests is never used. */
export async function saveImage(userData: string, data: ArrayBuffer): Promise<string | null> {
  const bytes = new Uint8Array(data);
  const kind = bytes.length <= MAX_IMAGE ? imageKind(bytes) : null;
  if (!kind) return null;
  const file = path.join(imagesFolder(userData), `image-${Date.now()}-${randomBytes(4).toString("hex")}.${kind}`);
  await mkdir(path.dirname(file), { recursive: true });
  await writeFile(file, bytes, { flag: "wx" });
  return file;
}

export async function imagesSize(userData: string): Promise<{ bytes: number; items: number }> {
  const folder = imagesFolder(userData);
  let bytes = 0;
  const names = await readdir(folder).catch(() => []);
  for (const name of names) bytes += (await stat(path.join(folder, name)).catch(() => null))?.size ?? 0;
  return { bytes, items: names.length };
}

export const clearImages = (userData: string) => rm(imagesFolder(userData), { recursive: true, force: true });

/** Tests answer the file questions with a path instead of a window nobody could click. */
const testAnswer = () => (process.env.SZPSHELL_TEST === "1" ? process.env.SZPSHELL_TEST_DIALOG : undefined);

const parentWindow = () => BrowserWindow.getFocusedWindow() ?? BrowserWindow.getAllWindows()[0];

async function askToSave(defaultPath: string, filters: FileFilter[]): Promise<string | null> {
  const test = testAnswer();
  if (test) return path.join(test, defaultPath);
  const window = parentWindow();
  if (!window) return null;
  const result = await dialog.showSaveDialog(window, { defaultPath, filters });
  return result.canceled || !result.filePath ? null : result.filePath;
}

export async function saveText(suggestedName: string, text: string): Promise<boolean> {
  // The text may come from a terminal: it is never offered as something Windows would run.
  let name = path.win32.basename(suggestedName).replace(/[\u0000-\u001f<>:"/\\|?*]/g, "_").replace(/[. ]+$/, "") || "output.txt";
  if (isRunnable(name)) name = `${name}.txt`;
  const file = await askToSave(name, [{ name: "Text", extensions: ["txt", "log", "csv"] }]);
  if (!file || isRunnable(file)) return false;
  await writeFile(file, text, "utf8");
  return true;
}

export async function exportCommands(commands: SavedCommand[]): Promise<boolean> {
  const file = await askToSave("szpshell-commands.json", [{ name: "JSON", extensions: ["json"] }]);
  if (!file || isRunnable(file)) return false;
  await writeFile(file, `${JSON.stringify({ schema: 1, commands }, null, 2)}\n`, "utf8");
  return true;
}

/** Commands of a file the user chose, checked one by one, and marked as his own. */
export function parseCommands(text: string): SavedCommand[] | null {
  try {
    const value = JSON.parse(text.replace(/^\uFEFF/, "")) as { commands?: unknown } | unknown[] | null;
    const items = Array.isArray(value) ? value : value?.commands;
    return check.savedCommands(items).map((c) => ({ ...c, source: "user" }));
  } catch {
    return null;
  }
}

export async function importCommands(): Promise<SavedCommand[] | null> {
  const test = testAnswer();
  let file: string | undefined = test ? path.join(test, "szpshell-commands.json") : undefined;
  if (!test) {
    const window = parentWindow();
    if (!window) return null;
    const result = await dialog.showOpenDialog(window, { properties: ["openFile"], filters: [{ name: "JSON", extensions: ["json"] }] });
    file = result.canceled ? undefined : result.filePaths[0];
  }
  if (!file) return null;
  const info = await stat(file).catch(() => null);
  if (!info?.isFile() || info.size > MAX_IMPORT) return null;
  return parseCommands(await readFile(file, "utf8"));
}
