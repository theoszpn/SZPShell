// The one contract between the interface (app/) and whatever runs it: Electron (desktop/) or a
// plain browser with recorded terminals and a simulated Claude (app/src/platform/browser).
// Owned by the orchestrator. Every method must be safe to call with hostile arguments:
// the desktop side validates all of them.
import type {
  Block,
  ClaudeEvent,
  ClaudeGitFacts,
  ClaudeLimits,
  ClaudeSession,
  DirEntry,
  FolderHit,
  NewSessionOptions,
  NightCheck,
  NightSummary,
  PastSession,
  PortUser,
  Project,
  SavedCommand,
  SavedPrompt,
  SerialOptions,
  SerialPortInfo,
  SessionSnapshot,
  Settings,
  ShellProfile,
  SshHost,
  StoredDataInfo,
  TerminalInfo,
  TerminalMode,
  Timed,
  Workspace,
} from "./types";

export type Unsubscribe = () => void;

export interface AppInfo {
  version: string;
  platform: "desktop" | "browser";
  os: "windows" | "macos";
  /** What this system offers. Absent means everything. */
  capabilities?: { serial: boolean; quickTerminal: boolean };
  systemLanguage: string;
  home: string;
  /** True when SZPFlow 1.2.0 or later is installed (enables "Open in SZPFlow"). */
  szpflow: boolean;
  vscode: boolean;
  gitBash: boolean;
  /** Windows build number (for xterm's windowsPty option), null outside Windows. */
  windowsBuild: number | null;
  /** Set by tests (SZPSHELL_TEST=1, or ?test in the browser): the interface exposes read-only helpers on window.__szpTest. */
  testMode: boolean;
}

export interface CreateTerminalOptions {
  profileId: string;
  cwd?: string | null;
  cols: number;
  rows: number;
  mode?: TerminalMode;
  paneId?: string | null;
  title?: string | null;
  /** `ssh` terminals. */
  sshHostId?: string;
  /** `serial` terminals. */
  serial?: SerialOptions;
}

/** Everything a window needs to show a terminal that already runs (first show, or after a reload). */
export interface TerminalSnapshot {
  info: TerminalInfo;
  /** Screen and scrollback as escape sequences (xterm serialize). Written into a fresh xterm. */
  screen: string;
  blocks: Block[];
  /** Random value of this terminal's marks. The window needs it to place blocks; it never leaves the app. */
  nonce: string;
}

export type SubmitResult =
  | { ok: true; method: "pipe" | "paste" | "typed" }
  | { ok: false; reason: "not-at-prompt" | "exited" | "unknown-terminal" };

export interface TerminalsApi {
  profiles(): Promise<ShellProfile[]>;
  create(options: CreateTerminalOptions): Promise<TerminalInfo>;
  list(): Promise<TerminalInfo[]>;
  /** Starts the data flow for this window and returns the current screen. */
  attach(id: string): Promise<TerminalSnapshot | null>;
  /** Keys typed directly (plain mode, running programs). */
  write(id: string, data: string): void;
  /** Text of the input box. Runs exactly as given, or is refused: never half typed. */
  submit(id: string, text: string): Promise<SubmitResult>;
  /** Text inserted at the prompt without running it (fallback when the box is not shown). */
  paste(id: string, text: string): void;
  resize(id: string, cols: number, rows: number): void;
  /** Flow control: the window confirms how many characters it has drawn. */
  ack(id: string, chars: number): void;
  setMode(id: string, mode: TerminalMode): void;
  setNotifications(id: string, on: boolean): void;
  rename(id: string, title: string): void;
  /** Forgets the screen and scrollback the host keeps (the window clears its own), keeping the line being typed. */
  clear(id: string): void;
  /** Ends the terminal. With `force` false, a terminal with a running command is not closed and `false` is returned. */
  close(id: string, force: boolean): Promise<boolean>;
  /** Serial only: let go of the port for an upload, or take it back. */
  serialRelease(id: string, release: boolean): Promise<boolean>;
  onData(listener: (id: string, data: string) => void): Unsubscribe;
  onInfo(listener: (info: TerminalInfo) => void): Unsubscribe;
  onClosed(listener: (id: string) => void): Unsubscribe;
}

export interface StateApi {
  settings(): Promise<Settings>;
  saveSettings(patch: Partial<Settings>): Promise<Settings>;
  workspaces(): Promise<{ saved: Workspace[]; last: SessionSnapshot | null }>;
  /** Named, saved workspaces. */
  saveWorkspaces(saved: Workspace[]): Promise<void>;
  /** The running layout, written often, used by "Resume where I left off". */
  saveSnapshot(snapshot: SessionSnapshot): Promise<void>;
  history(cwd: string | null, limit: number): Promise<Array<{ text: string; cwd: string | null; time: number }>>;
  addHistory(text: string, cwd: string | null): Promise<void>;
  commands(): Promise<SavedCommand[]>;
  saveCommands(commands: SavedCommand[]): Promise<void>;
  prompts(): Promise<SavedPrompt[]>;
  savePrompts(prompts: SavedPrompt[]): Promise<void>;
  sshHosts(): Promise<SshHost[]>;
  saveSshHosts(hosts: SshHost[]): Promise<void>;
  stored(): Promise<StoredDataInfo[]>;
  /** Deletes one kind of stored data. */
  clear(kind: StoredDataInfo["kind"]): Promise<void>;
  exportCommands(): Promise<boolean>;
  importCommands(): Promise<SavedCommand[] | null>;
}

export interface FilesApi {
  /** Folders and files directly inside `path`. Never follows anything outside it. */
  list(path: string): Promise<DirEntry[] | null>;
  /** Which of these paths exist, and what they are. Used for clickable output. */
  stat(paths: string[]): Promise<Array<{ path: string; exists: boolean; dir: boolean }>>;
  findFolders(query: string, limit: number): Promise<FolderHit[]>;
  recentFolders(limit: number): Promise<FolderHit[]>;
  visited(path: string): void;
  pickFolder(): Promise<string | null>;
  createFolder(parent: string, name: string): Promise<string | null>;
  /** Opens with the system's default program. Refused for anything that could run (scripts, programs, shortcuts). */
  open(path: string): Promise<boolean>;
  openInEditor(path: string, line?: number, column?: number): Promise<boolean>;
  showInFolder(path: string): Promise<boolean>;
  /** Only http and https. */
  openLink(url: string): Promise<boolean>;
  gitBranch(path: string): Promise<string | null>;
  gitBranches(path: string): Promise<string[]>;
  npmScripts(path: string): Promise<string[]>;
  /** Saves pasted or dropped image bytes in the app's own folder and returns the path. */
  saveImage(name: string, data: ArrayBuffer): Promise<string | null>;
  saveText(suggestedName: string, text: string): Promise<boolean>;
}

export interface ProjectsApi {
  list(): Promise<Project[]>;
  /** Detects and adds a folder. */
  add(path: string): Promise<Project | null>;
  /** Detects again, keeping the user's choices. */
  refresh(id: string): Promise<Project | null>;
  save(project: Project): Promise<void>;
  remove(id: string): Promise<void>;
  /** Projects found in the chosen roots that are not added yet. */
  discover(): Promise<Array<{ path: string; name: string; types: string[] }>>;
  portUser(port: number): Promise<PortUser | null>;
  /** True when something answers on the address (for "Open in browser"). */
  probe(url: string): Promise<boolean>;
  /** Ends a process tree that SZPShell itself started in this terminal. */
  endTree(terminalId: string): Promise<boolean>;
  /** Ends another program holding a port, after the user confirmed. Refused for system processes. */
  endPortUser(port: number, pid: number): Promise<boolean>;
}

export type PermissionAnswer = { behavior: "allow" } | { behavior: "deny"; message?: string };

export interface ClaudeApi {
  available(): Promise<{ installed: boolean; version: string | null }>;
  sessions(): Promise<ClaudeSession[]>;
  limits(): Promise<Timed<ClaudeLimits> | null>;
  /** The exact command line that `start` would run, for display. */
  commandLine(options: NewSessionOptions): Promise<string>;
  /** Creates a `claude` terminal. Returns its info, or null when Claude Code is missing. */
  start(options: NewSessionOptions, cols: number, rows: number, paneId?: string | null): Promise<TerminalInfo | null>;
  events(sessionId: string, from?: number, to?: number): Promise<ClaudeEvent[]>;
  git(sessionId: string): Promise<ClaudeGitFacts>;
  answerPermission(sessionId: string, requestId: string, answer: PermissionAnswer): Promise<boolean>;
  answerQuestion(sessionId: string, requestId: string, answers: Record<string, string>): Promise<boolean>;
  /** Sends Esc to the session's terminal. */
  stop(sessionId: string): Promise<boolean>;
  /** Types a prompt into the session's terminal and presses Enter. Only on a click or Ctrl+Enter. */
  sendPrompt(sessionId: string, text: string): Promise<boolean>;
  rename(sessionId: string, name: string): Promise<void>;
  /** Removes an ended session from the list, with its stored events. Refused while it is alive. */
  remove(sessionId: string): Promise<boolean>;
  past(query: string, limit: number): Promise<{ sessions: PastSession[]; cleanupDays: number | null }>;
  preview(sessionId: string): Promise<Array<{ role: "user" | "assistant"; text: string; time: number | null }> | null>;
  nightChecks(folder: string, mode: NewSessionOptions["mode"]): Promise<NightCheck[]>;
  /** Keeps the computer awake while night sessions work (powerSaveBlocker). */
  keepAwake(on: boolean): Promise<boolean>;
  summary(sessionId: string): Promise<NightSummary | null>;
  /** Removes a session's stored events, or all of them. */
  deleteEvents(sessionId: string | null): Promise<void>;
  openInSzpflow(folder: string): Promise<boolean>;
  onSession(listener: (session: ClaudeSession) => void): Unsubscribe;
  onEvent(listener: (event: ClaudeEvent) => void): Unsubscribe;
  onLimits(listener: (limits: Timed<ClaudeLimits>) => void): Unsubscribe;
}

export interface SystemApi {
  info(): Promise<AppInfo>;
  /** Shows a Windows notification. `target` comes back through `onNotificationClick`. */
  notify(title: string, body: string, target: { terminalId?: string; sessionId?: string }): void;
  onNotificationClick(listener: (target: { terminalId?: string; sessionId?: string }) => void): Unsubscribe;
  copy(text: string): Promise<void>;
  readClipboard(): Promise<string>;
  serialPorts(): Promise<SerialPortInfo[]>;
  /** Opens one page of Windows Settings (`ms-settings:` addresses from a fixed list). */
  openWindowsSettings(page: "power" | "windows-update"): Promise<boolean>;
  setQuickTerminal(enabled: boolean, chord: string): Promise<{ ok: boolean; reason?: "taken" | "invalid" }>;
  onQuickTerminal(listener: () => void): Unsubscribe;
  /** The window is about to close with commands running: the interface must ask. */
  onCloseRequest(listener: (running: { terminals: number; nightSessions: number }) => void): Unsubscribe;
  answerClose(choice: "stop" | "keep-in-tray" | "cancel"): void;
  setTitleBarTheme(dark: boolean): void;
}

export interface PlatformApi {
  terminals: TerminalsApi;
  state: StateApi;
  files: FilesApi;
  projects: ProjectsApi;
  claude: ClaudeApi;
  system: SystemApi;
}

/** Name of the object the preload script exposes on `window`. */
export const BRIDGE_NAME = "szpshell";
