// The simulated computer: the whole PlatformApi in a normal browser. State lives in memory and in
// localStorage; nothing on the real computer is read or run.
import type { FilesApi, PlatformApi, StateApi, SystemApi } from "@szpshell/core/api";
import type { SavedCommand, SavedPrompt, SessionSnapshot, Settings, SshHost, StoredDataInfo, Workspace } from "@szpshell/core/types";
import { DEFAULT_SETTINGS } from "../../state/defaults";
import { HOME, branchOf, entryKind, list } from "./disk";
import { createClaude } from "./claude";
import { folderSearch, projects, serialPorts } from "./later";
import { readJson, removeKey, storedBytes, writeJson } from "./storage";
import { createTerminals } from "./terminals";

type History = Array<{ text: string; cwd: string | null; time: number }>;

/** Lines that look as if they hold a secret are never kept. */
const SECRET = /(password|passwd|token|secret|api[_-]?key|authorization)\s*[=: ]/i;

function addHistory(text: string, cwd: string | null): void {
  if (SECRET.test(text)) return;
  writeJson("history", [...readJson<History>("history", []), { text, cwd, time: Date.now() }].slice(-1000));
}

const STORED: StoredDataInfo["kind"][] = ["settings", "workspaces", "history", "commands"];

const state: StateApi = {
  settings: async () => ({ ...DEFAULT_SETTINGS, ...readJson<Partial<Settings>>("settings", {}) }),
  async saveSettings(patch) {
    const next = { ...DEFAULT_SETTINGS, ...readJson<Partial<Settings>>("settings", {}), ...patch };
    writeJson("settings", next);
    return next;
  },
  async workspaces() {
    const stored = readJson<{ saved: Workspace[]; last: SessionSnapshot | null }>("workspaces", { saved: [], last: null });
    return { saved: stored.saved ?? [], last: stored.last ?? null };
  },
  async saveWorkspaces(saved) {
    writeJson("workspaces", { ...(await state.workspaces()), saved });
  },
  async saveSnapshot(last) {
    writeJson("workspaces", { ...(await state.workspaces()), last });
  },
  history: async (cwd, limit) =>
    readJson<History>("history", [])
      .filter((entry) => cwd === null || entry.cwd === cwd)
      .slice(-limit)
      .reverse(),
  addHistory: async (text, cwd) => addHistory(text, cwd),
  commands: async () => readJson<SavedCommand[]>("commands", []),
  saveCommands: async (commands) => writeJson("commands", commands),
  prompts: async () => readJson<SavedPrompt[]>("prompts", []),
  savePrompts: async (prompts) => writeJson("prompts", prompts),
  sshHosts: async () => readJson<SshHost[]>("ssh", []),
  saveSshHosts: async (hosts) => writeJson("ssh", hosts),
  stored: async () => STORED.filter((kind) => storedBytes(kind) > 0).map((kind) => ({ kind, bytes: storedBytes(kind), items: kind === "history" ? readJson<History>("history", []).length : null })),
  clear: async (kind) => removeKey(kind),
  exportCommands: async () => false,
  importCommands: async () => null,
};

const files: FilesApi = {
  list: async (path) => list(path),
  stat: async (paths) => paths.map((path) => ({ path, exists: entryKind(path) !== null, dir: entryKind(path) === "folder" })),
  ...folderSearch,
  // A browser cannot pick a folder of the simulated disk: it answers as if this one had been chosen.
  pickFolder: async () => "C:\\Projets\\carnet",
  createFolder: async () => null,
  // Nothing to open in a browser: answer as the desktop would, refusing what could run.
  open: async (path) => entryKind(path) !== null && !/\.(exe|com|bat|cmd|ps1|vbs|js|py|sh|lnk|msi)$/i.test(path),
  openInEditor: async () => false,
  showInFolder: async (path) => entryKind(path) !== null,
  async openLink(url) {
    if (!/^https?:\/\//i.test(url)) return false;
    window.open(url, "_blank", "noopener,noreferrer");
    return true;
  },
  gitBranch: async (path) => branchOf(path),
  gitBranches: async (path) => (branchOf(path) ? [branchOf(path)!] : []),
  npmScripts: async () => [],
  // Nothing is written: the path is where the desktop would have put the image.
  saveImage: async (name) => `${HOME}\\AppData\\Roaming\\SZPShell\\images\\${name.replace(/[^\w.-]+/g, "-")}`,
  saveText: async () => false,
};

const system: SystemApi = {
  info: async () => ({
    version: __APP_VERSION__,
    platform: "browser",
    systemLanguage: navigator.language,
    home: HOME,
    szpflow: false,
    vscode: false,
    gitBash: true,
    windowsBuild: null,
    testMode: new URLSearchParams(location.search).has("test"),
  }),
  notify: () => {},
  onNotificationClick: () => () => {},
  copy: (text) => navigator.clipboard.writeText(text),
  readClipboard: () => navigator.clipboard.readText(),
  serialPorts,
  openWindowsSettings: async () => false,
  setQuickTerminal: async () => ({ ok: true }),
  onQuickTerminal: () => () => {},
  onCloseRequest: () => () => {},
  answerClose: () => {},
  setTitleBarTheme: () => {},
};

export function createBrowserPlatform(): PlatformApi {
  const terminals = createTerminals();
  const { api: claude } = createClaude(terminals, new URLSearchParams(location.search).get("claude"));
  return { terminals, state, files, projects, claude, system };
}
