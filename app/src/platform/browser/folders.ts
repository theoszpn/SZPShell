// Folder search over the invented disk, with the same ranking as the desktop.
import type { FilesApi } from "@szpshell/core/api";
import { findFolders, prepareFolders, type FolderRecord } from "@szpshell/core/folders/rank";
import type { FolderHit, Project, Settings } from "@szpshell/core/types";
import { allFolders, folder } from "./disk";
import { readJson, writeJson } from "./storage";

type Visits = Record<string, { uses: number; lastUsed: number }>;

/** The invented history: there before anything was visited. */
const BEFORE = ["C:\\Projets\\meteo", "C:\\Projets\\carnet", "C:\\Projets\\jardin-connecte"];

function visits(): Visits {
  const stored = readJson<Visits>("folders", {});
  BEFORE.forEach((path, i) => (stored[path] ??= { uses: 1, lastUsed: Date.now() - (i + 1) * 3_600_000 }));
  return stored;
}

function records(): FolderRecord[] {
  const seen = visits();
  const pinned = readJson<Partial<Settings>>("settings", {}).pinnedFolders ?? [];
  const projects = readJson<Project[]>("projects", []).map((p) => p.path);
  const record = (path: string, source: FolderHit["source"]): FolderRecord => ({ path, source, uses: seen[path]?.uses ?? 0, lastUsed: seen[path]?.lastUsed ?? 0 });
  // The first of a path wins: the most telling source comes first.
  return [...pinned.map((p) => record(p, "pinned")), ...projects.map((p) => record(p, "project")), ...Object.keys(seen).map((p) => record(p, "visited")), ...allFolders().map((p) => record(p, "index"))];
}

export const folderSearch: Pick<FilesApi, "findFolders" | "recentFolders" | "visited"> = {
  findFolders: async (query, limit) => findFolders(prepareFolders(records()), query, limit, Date.now()),
  recentFolders: async (limit) =>
    Object.entries(visits())
      .sort((a, b) => b[1].lastUsed - a[1].lastUsed)
      .slice(0, limit)
      .map(([path, v]) => ({ path, name: path.split("\\").pop() || path, source: "visited" as const, score: v.uses })),
  visited(path) {
    const known = folder(path);
    if (!known) return;
    const stored = readJson<Visits>("folders", {});
    stored[known] = { uses: (stored[known]?.uses ?? 0) + 1, lastUsed: Date.now() };
    writeJson("folders", stored);
  },
};
