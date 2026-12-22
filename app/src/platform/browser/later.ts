// NOT SIMULATED YET: projects, folder search and serial ports. Later tasks build their
// views and fill these in. Until then every answer is an honest "nothing".
import type { FilesApi, ProjectsApi, SystemApi } from "@szpshell/core/api";

export const projects: ProjectsApi = {
  list: async () => [],
  add: async () => null,
  refresh: async () => null,
  save: async () => {},
  remove: async () => {},
  discover: async () => [],
  portUser: async () => null,
  probe: async () => false,
  endTree: async () => false,
  endPortUser: async () => false,
};

export const folderSearch: Pick<FilesApi, "findFolders" | "recentFolders" | "visited"> = {
  findFolders: async () => [],
  // The invented projects, so that a new Claude Code session has folders to offer.
  recentFolders: async (limit) => ["meteo", "carnet", "jardin-connecte"].slice(0, limit).map((name, i) => ({ path: `C:\\Projets\\${name}`, name, source: "visited" as const, score: 3 - i })),
  visited: () => {},
};

export const serialPorts: SystemApi["serialPorts"] = async () => [];
