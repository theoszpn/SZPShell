// NOT SIMULATED YET: projects, Claude Code, folder search and serial ports. Later tasks build their
// views and fill these in. Until then every answer is an honest "nothing".
import type { ClaudeApi, FilesApi, ProjectsApi, SystemApi } from "@szpshell/core/api";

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

const nothing = () => () => {};

export const claude: ClaudeApi = {
  available: async () => ({ installed: false, version: null }),
  sessions: async () => [],
  limits: async () => null,
  commandLine: async () => "",
  start: async () => null,
  events: async () => [],
  git: async () => ({ available: false, files: [], commits: [], shared: false, updatedAt: Date.now() }),
  answerPermission: async () => false,
  answerQuestion: async () => false,
  stop: async () => false,
  sendPrompt: async () => false,
  rename: async () => {},
  past: async () => ({ sessions: [], cleanupDays: null }),
  preview: async () => null,
  nightChecks: async () => [],
  keepAwake: async () => false,
  summary: async () => null,
  deleteEvents: async () => {},
  openInSzpflow: async () => false,
  onSession: nothing,
  onEvent: nothing,
  onLimits: nothing,
};

export const folderSearch: Pick<FilesApi, "findFolders" | "recentFolders" | "visited"> = {
  findFolders: async () => [],
  recentFolders: async () => [],
  visited: () => {},
};

export const serialPorts: SystemApi["serialPorts"] = async () => [];
