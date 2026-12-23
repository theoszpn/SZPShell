// The simulated computer: the whole PlatformApi in a normal browser. State lives in memory and in
// localStorage; nothing on the real computer is read or run.
import type { FilesApi, PlatformApi, StateApi, SystemApi } from "@szpshell/core/api";
import type { SavedCommand, SavedPrompt, SessionSnapshot, Settings, SshHost, StoredDataInfo, Workspace } from "@szpshell/core/types";
import { DEFAULT_SETTINGS } from "../../state/defaults";
import { HOME, branchOf, createFolder, entryKind, list, readText } from "./disk";
import { createClaude } from "./claude";
import { folderSearch } from "./folders";
import { asMac, isSimulatedMac, MAC_PROFILES } from "./macos";
import { createProjects } from "./projects";
import { SERIAL_PORTS } from "./serial";
import { readJson, removeKey, storedBytes, writeJson } from "./storage";
import { createTerminals } from "./terminals";

type History = Array<{ text: string; cwd: string | null; time: number }>;

/** Lines that look as if they hold a secret are never kept. */
const SECRET = /(password|passwd|token|secret|api[_-]?key|authorization)\s*[=: ]/i;

function addHistory(text: string, cwd: string | null): void {
  if (SECRET.test(text)) return;
  writeJson("history", [...readJson<History>("history", []), { text, cwd, time: Date.now() }].slice(-1000));
}

/** The default shell is the computer's own. */
const defaults = (): Settings => (isSimulatedMac() ? { ...DEFAULT_SETTINGS, defaultProfileId: "zsh" } : DEFAULT_SETTINGS);

const STORED: StoredDataInfo["kind"][] = ["settings", "workspaces", "history", "commands", "projects", "folders"];

const state: StateApi = {
  settings: async () => ({ ...defaults(), ...readJson<Partial<Settings>>("settings", {}) }),
  async saveSettings(patch) {
    const next = { ...defaults(), ...readJson<Partial<Settings>>("settings", {}), ...patch };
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
  createFolder: async (parent, name) => createFolder(parent, name),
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
  gitBranches: async (path) => (branchOf(path) ? [...new Set([branchOf(path)!, "main", "essai-capteurs"])] : []),
  npmScripts: async (path) => {
    const manifest = readText(`${path.replace(/\\+$/, "")}\\package.json`);
    return manifest ? Object.keys((JSON.parse(manifest) as { scripts?: object }).scripts ?? {}) : [];
  },
  // Nothing is written: the path is where the desktop would have put the image.
  saveImage: async (name) => `${HOME}\\AppData\\Roaming\\SZPShell\\images\\${name.replace(/[^\w.-]+/g, "-")}`,
  // The browser's own download.
  async saveText(suggestedName, text) {
    const link = document.createElement("a");
    link.href = URL.createObjectURL(new Blob([text], { type: "text/plain" }));
    link.download = suggestedName.replace(/[^\w.-]+/g, "-");
    link.click();
    URL.revokeObjectURL(link.href);
    return true;
  },
};

const system: SystemApi = {
  info: async () => ({
    version: __APP_VERSION__,
    platform: "browser",
    os: "windows",
    systemLanguage: navigator.language,
    home: HOME,
    szpflow: false,
    vscode: false,
    gitBash: true,
    windowsBuild: null,
    os: isSimulatedMac() ? "macos" : "windows",
    capabilities: { serial: !isSimulatedMac(), quickTerminal: !isSimulatedMac() },
    testMode: new URLSearchParams(location.search).has("test"),
  }),
  notify: () => {},
  onNotificationClick: () => () => {},
  copy: (text) => navigator.clipboard.writeText(text),
  readClipboard: () => navigator.clipboard.readText(),
  serialPorts: async () => SERIAL_PORTS,
  openWindowsSettings: async () => false,
  setQuickTerminal: async () => ({ ok: true }),
  onQuickTerminal: () => () => {},
  onCloseRequest: () => () => {},
  answerClose: () => {},
  setTitleBarTheme: () => {},
};

export function createBrowserPlatform(): PlatformApi {
  const terminals = createTerminals(isSimulatedMac() ? MAC_PROFILES : undefined);
  const { api: claude } = createClaude(terminals, new URLSearchParams(location.search).get("claude"));
  const simulated = { terminals, state, files, projects: createProjects((id) => terminals.endRunning(id)), claude, system };
  return isSimulatedMac() ? asMac(simulated) : simulated;
}
