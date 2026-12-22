// The invented folders of the simulated computer (user `sam`, machine `atelier`).
import type { DirEntry } from "@szpshell/core/types";

export const HOME = "C:\\Users\\sam";

interface Folder {
  dirs: string[];
  files: string[];
  branch?: string;
}

const TREE: Record<string, Folder> = {
  "C:\\": { dirs: ["Projets", "Users"], files: [] },
  "C:\\Users": { dirs: ["sam"], files: [] },
  [HOME]: { dirs: ["Documents", "Downloads"], files: [] },
  [`${HOME}\\Documents`]: { dirs: [], files: ["notes.txt"] },
  [`${HOME}\\Downloads`]: { dirs: [], files: [] },
  "C:\\Projets": { dirs: ["brouillon", "carnet", "jardin-connecte", "meteo"], files: [] },
  "C:\\Projets\\brouillon": { dirs: [], files: ["idees.txt"] },
  "C:\\Projets\\carnet": { dirs: [".venv", "src", "tests"], files: ["app.py", "requirements.txt"], branch: "main" },
  "C:\\Projets\\carnet\\.venv": { dirs: ["Scripts"], files: [], branch: "main" },
  "C:\\Projets\\carnet\\.venv\\Scripts": { dirs: [], files: ["python.exe"], branch: "main" },
  "C:\\Projets\\carnet\\src": { dirs: [], files: ["notes.py"], branch: "main" },
  "C:\\Projets\\carnet\\tests": { dirs: [], files: ["test_notes.py"], branch: "main" },
  "C:\\Projets\\jardin-connecte": { dirs: ["firmware"], files: ["README.md"], branch: "capteurs" },
  "C:\\Projets\\jardin-connecte\\firmware": { dirs: [], files: ["platformio.ini"], branch: "capteurs" },
  "C:\\Projets\\meteo": { dirs: ["public", "src", "tests"], files: ["package.json", "README.md", "vite.config.ts"], branch: "releves" },
  "C:\\Projets\\meteo\\public": { dirs: [], files: ["icon.svg"], branch: "releves" },
  "C:\\Projets\\meteo\\src": { dirs: ["pages"], files: ["app.ts", "stations.ts"], branch: "releves" },
  "C:\\Projets\\meteo\\src\\pages": { dirs: [], files: ["home.ts"], branch: "releves" },
  "C:\\Projets\\meteo\\tests": { dirs: [], files: ["stations.test.ts"], branch: "releves" },
};

/** The few files whose text matters: what project detection reads. */
const TEXT: Record<string, string> = {
  "C:\\Projets\\meteo\\package.json": JSON.stringify({ name: "meteo", scripts: { dev: "vite", build: "tsc && vite build", test: "vitest run" }, devDependencies: { vite: "^8.4.2" } }),
  "C:\\Projets\\carnet\\app.py": "from flask import Flask\n\napp = Flask(__name__)\n",
  "C:\\Projets\\carnet\\requirements.txt": "flask\npytest\n",
  "C:\\Projets\\jardin-connecte\\firmware\\platformio.ini": "[env:esp32dev]\nboard = esp32dev\n",
};

export const readText = (path: string): string | null => TEXT[path] ?? null;

export const allFolders = (): string[] => Object.keys(TREE);

/** The known spelling of a folder, or null when it does not exist. */
export function folder(path: string): string | null {
  const wanted = path.replace(/\\+$/, "").replace(/^([A-Za-z]:)$/, "$1\\").toLowerCase();
  return Object.keys(TREE).find((key) => key.toLowerCase() === wanted || key.toLowerCase() === `${wanted}\\`) ?? null;
}

/** A path typed in any of the shells' styles, made absolute from `from`. */
export function resolve(from: string, typed: string): string | null {
  let target = typed.trim().replace(/^['"]|['"]$/g, "");
  if (!target || target === "~") return HOME;
  if (target.startsWith("~")) target = HOME + target.slice(1);
  target = target.replace(/^\/mnt\/([a-z])(\/|$)/i, "$1:\\").replace(/^\/([a-z])(\/|$)/i, "$1:\\").replace(/\//g, "\\");
  const parts = /^[A-Za-z]:/.test(target) ? [] : from.split("\\").filter(Boolean);
  for (const part of target.split("\\").filter(Boolean)) {
    if (part === "..") parts.length > 1 && parts.pop();
    else if (part !== ".") parts.push(part);
  }
  return folder(parts.join("\\"));
}

export function list(path: string): DirEntry[] | null {
  const key = folder(path);
  if (!key) return null;
  const entry = TREE[key]!;
  const join = (name: string) => `${key.replace(/\\$/, "")}\\${name}`;
  return [...entry.dirs.map((name) => ({ name, path: join(name), dir: true })), ...entry.files.map((name) => ({ name, path: join(name), dir: false }))];
}

export function createFolder(parent: string, name: string): string | null {
  const key = folder(parent);
  if (!key || !name || /[\\/:*?"<>|]/.test(name) || /^\.+$/.test(name)) return null;
  const path = `${key.replace(/\\$/, "")}\\${name}`;
  if (folder(path)) return null;
  TREE[key]!.dirs.push(name);
  TREE[path] = { dirs: [], files: [], ...(TREE[key]!.branch ? { branch: TREE[key]!.branch } : {}) };
  return path;
}

export function entryKind(path: string): "folder" | "file" | null {
  if (folder(path)) return "folder";
  const cut = path.lastIndexOf("\\");
  const name = path.slice(cut + 1).toLowerCase();
  const key = folder(path.slice(0, cut));
  return key && TREE[key]!.files.some((file) => file.toLowerCase() === name) ? "file" : null;
}

export function branchOf(path: string): string | null {
  const key = folder(path);
  return (key && TREE[key]!.branch) || null;
}
