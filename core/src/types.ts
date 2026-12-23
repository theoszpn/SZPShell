// Shared model of SZPShell (SPEC section 5). Pure data: no Electron, no React, no Node.
// Names may change, meaning may not. Owned by the orchestrator: agents propose changes, they do not edit.

export type Lang = "fr" | "en";
/** A sentence in both languages. */
export interface Bilingual {
  fr: string;
  en: string;
}

// ── Terminals ───────────────────────────────────────────────────────────────

/** `zsh` and `bash` are macOS's own shells; `gitbash` is Git's on Windows. */
export type TerminalKind = "powershell" | "pwsh" | "cmd" | "gitbash" | "wsl" | "zsh" | "bash" | "ssh" | "serial" | "claude";
export type TerminalMode = "improved" | "plain";
/** `prompt`: the shell is known to wait for a command. `running`: anything else that is alive. */
export type TerminalState = "starting" | "prompt" | "running" | "fullscreen" | "exited";
/** `full`: prompt, command text and exit codes. `basic`: prompt and folder only (cmd). `none`: no marks seen. */
export type IntegrationLevel = "full" | "basic" | "none";

/** A shell that exists on this computer and can be offered. */
export interface ShellProfile {
  /** Stable id: the kind, or `wsl:<distribution>`. */
  id: string;
  kind: TerminalKind;
  label: string;
  /** WSL distribution name, for `wsl` profiles. */
  distro?: string;
}

export interface TerminalInfo {
  id: string;
  kind: TerminalKind;
  profileId: string;
  title: string;
  /** Current folder as a path of this system when known (`C:\x`, `\\wsl.localhost\…`, `/Users/x`), else null. */
  cwd: string | null;
  /** Folder as the shell itself names it (`/c/x`, `/mnt/c/x`), when different from `cwd`. */
  shellCwd: string | null;
  gitBranch: string | null;
  mode: TerminalMode;
  state: TerminalState;
  integration: IntegrationLevel;
  /** True when the box text can be handed over exactly (PSReadLine pipe, bracketed paste, or cmd single line). */
  exactInput: boolean;
  /** True once the program asked for bracketed paste (DECSET 2004). */
  bracketedPaste: boolean;
  cols: number;
  rows: number;
  startedAt: number;
  /** Start time of the command now running, or null. */
  runningSince: number | null;
  /** Text of the command now running or last run, when known. */
  lastCommand: string | null;
  exitCode: number | null;
  /** For `claude` terminals: the Claude Code session shown in it. */
  claudeSessionId: string | null;
  /** Workspace pane this terminal was created for, if any. */
  paneId: string | null;
  notifications: boolean;
}

export type BlockState = "running" | "ok" | "failed" | "stopped" | "unknown";

export interface Block {
  id: string;
  terminalId: string;
  /** Exact text when the shell reported it or the box sent it, else what could be read, else "". */
  command: string;
  cwd: string | null;
  start: number;
  end: number | null;
  exitCode: number | null;
  state: BlockState;
  /** Absolute buffer line of the command line (prompt line). Maintained by whoever owns the xterm buffer. */
  line: number;
  /** Absolute buffer line where the output starts. */
  outputLine: number;
  /** Absolute buffer line of the next prompt, or null while running. */
  endLine: number | null;
}

/** A parsed integration mark (see docs/PROOFS.md (b)). */
export type Mark =
  | { type: "prompt-start" }
  | { type: "prompt-end" }
  | { type: "output-start"; late?: boolean }
  | { type: "command-end"; exitCode: number | null }
  | { type: "cwd"; path: string }
  | { type: "command-text"; text: string }
  | { type: "capability"; name: string };

// ── Workspaces ──────────────────────────────────────────────────────────────

export interface PaneItem {
  id: string;
  profileId: string;
  kind: TerminalKind;
  cwd: string | null;
  title: string | null;
  claudeSessionId: string | null;
  /** Last command seen in this pane, offered with an Insert button after Resume. Never run again. */
  lastCommand: string | null;
  mode: TerminalMode | null;
}

export type SplitNode =
  | { type: "pane"; pane: PaneItem }
  | { type: "split"; id: string; direction: "row" | "column"; sizes: number[]; children: SplitNode[] };

export interface Workspace {
  id: string;
  name: string;
  root: SplitNode | null;
  activePaneId: string | null;
  maximizedPaneId: string | null;
}

/** What "Resume where I left off" restores. */
export interface SessionSnapshot {
  savedAt: number;
  workspaces: Workspace[];
  activeWorkspaceId: string | null;
}

// ── Commands ────────────────────────────────────────────────────────────────

export type ShellFamily = "powershell" | "cmd" | "bash";
export type DangerLevel = "normal" | "caution" | "destructive";

export interface CommandOption {
  flag: string;
  about: Bilingual;
}

export interface SavedCommand {
  id: string;
  title: Bilingual;
  explanation: Bilingual;
  /** Text per shell family. `all` applies when a family has no own text. May contain `<parts>`. */
  text: Partial<Record<ShellFamily | "all", string>>;
  options?: CommandOption[];
  tags: string[];
  danger: DangerLevel;
  /** `user`, or `pack:<id>`. */
  source: string;
  /** Official documentation the command was checked against (packs). */
  sourceUrl?: string;
  pinned: boolean;
  useCount: number;
  lastUsed: number | null;
}

export interface Recipe {
  id: string;
  title: Bilingual;
  explanation: Bilingual;
  steps: Array<{ title: Bilingual; text: Partial<Record<ShellFamily | "all", string>> }>;
  tags: string[];
  danger: DangerLevel;
  source: string;
}

export interface Pack {
  id: string;
  title: Bilingual;
  about: Bilingual;
  commands: SavedCommand[];
  recipes: Recipe[];
}

export interface DangerFinding {
  level: DangerLevel;
  /** Rule id, also the key of its translated sentence. */
  rule: string;
  /** The part of the command that matched. */
  match: string;
  /** Paths the command would touch, as written, when they can be read from it. */
  targets: string[];
}

export interface ErrorExplanation {
  rule: string;
  what: Bilingual;
  fix: Bilingual;
  /** Text to insert in the box (never run), when there is one. */
  insert?: string;
  /** Shown before the fix when applying it has a risk (changed SSH host key). */
  risk?: Bilingual;
}

// ── Projects ────────────────────────────────────────────────────────────────

export type ProjectActionRole = "start" | "test" | "build" | "install" | "other";

export interface ProjectAction {
  id: string;
  label: string;
  /** Command line as it will be inserted in a terminal. Shown before the first run. */
  command: string;
  role: ProjectActionRole;
  /** Folder relative to the project, "" for its root. */
  cwd: string;
  /** Why it was found: `package.json script "dev"`. Translated key plus detail. */
  reason: { key: string; detail: string };
  source: "detected" | "user";
  hidden: boolean;
  /** True once the user confirmed this detected command. */
  confirmed: boolean;
}

export interface ProjectGroup {
  id: string;
  name: string;
  actionIds: string[];
  /** Wait for an address in the output of each step before starting the next. */
  waitForAddress: boolean;
}

export interface Project {
  id: string;
  path: string;
  name: string;
  /** Detected kinds: `node`, `vite`, `electron`, `python`, `flask`, `fastapi`, `django`, `streamlit`, `jupyter`, `docker`, `make`, `platformio`, `arduino`, `scripts`. */
  types: string[];
  packageManager: "npm" | "pnpm" | "yarn" | "bun" | null;
  pythonEnv: { kind: "venv" | "conda" | "none"; path: string | null } | null;
  detected: ProjectAction[];
  /** Order, renames, hidden flags and user actions, by action id. */
  chosen: ProjectAction[];
  groups: ProjectGroup[];
  mainActionId: string | null;
  addedAt: number;
}

export interface PortUser {
  port: number;
  pid: number;
  name: string | null;
  startedAt: number | null;
  /** System processes can never be ended from SZPShell. */
  system: boolean;
}

// ── Claude Code ─────────────────────────────────────────────────────────────

/** SPEC 8.3, in display order. */
/** `starting`: the program was started but Claude Code has not said anything yet (it may be showing its own trust or login screen). */
export type ClaudeState = "starting" | "needs-you" | "working" | "waiting-limit" | "done" | "error" | "ended";
export type WaitingReason = "permission" | "question" | "plan" | "input" | null;
export type ClaudePermissionMode = "default" | "acceptEdits" | "plan" | "auto" | "dontAsk" | "bypassPermissions";

/** A value with the time it was last learnt, so old data is never shown as current. */
export interface Timed<T> {
  value: T;
  updatedAt: number;
}

export interface ClaudeLimit {
  usedPercent: number;
  /** Unix milliseconds. */
  resetsAt: number | null;
}

export interface ClaudeLimits {
  fiveHour: ClaudeLimit | null;
  sevenDay: ClaudeLimit | null;
}

export interface ClaudeSubagent {
  id: string;
  /** Agent that started it, null for the main session. */
  parentId: string | null;
  type: string;
  task: string;
  state: "running" | "done" | "failed" | "unknown";
  startedAt: number;
  endedAt: number | null;
  /** Null means "Not available". */
  model: string | null;
  tokens: number | null;
  /** Last tool it used, in plain words. */
  lastAction: string | null;
  finalMessage: string | null;
}

export interface ClaudeTask {
  id: string;
  subject: string;
  state: "pending" | "in_progress" | "completed";
}

export interface PendingRequest {
  id: string;
  kind: "permission" | "question" | "plan";
  toolName: string;
  /** The complete command or file path, never shortened. */
  detail: string;
  /** For questions. */
  questions?: Array<{ question: string; options: string[]; multi: boolean }>;
  askedAt: number;
  /** False when SZPShell cannot answer this one itself: the card shows "Open terminal". */
  answerable: boolean;
}

export interface ClaudeSession {
  id: string;
  folder: string;
  name: string | null;
  /** `connected`: started through SZPShell, hooks arrive. `limited`: seen from outside. */
  source: "connected" | "limited";
  terminalId: string | null;
  state: Timed<ClaudeState>;
  waitingReason: WaitingReason;
  pending: PendingRequest[];
  /** Current action in plain words (translated key plus detail). */
  now: Timed<{ key: string; detail: string }> | null;
  lastMessage: Timed<string> | null;
  model: Timed<string> | null;
  effort: Timed<string> | null;
  mode: Timed<ClaudePermissionMode> | null;
  /** Context used, 0 to 100. */
  context: Timed<number> | null;
  goal: Timed<string> | null;
  tasks: Timed<ClaudeTask[]> | null;
  subagents: ClaudeSubagent[];
  linesAdded: Timed<number> | null;
  linesRemoved: Timed<number> | null;
  startedAt: number;
  endedAt: number | null;
  /** When waiting for a usage limit: reset time if known. */
  limitResetsAt: number | null;
  lastError: string | null;
  transcriptPath: string | null;
  lastPrompt: string | null;
  /** Night mode: started with "Start the night". */
  night: boolean;
}

export type ClaudeEventType =
  | "session-start"
  | "session-end"
  | "prompt"
  | "tool"
  | "tool-failed"
  | "permission-asked"
  | "permission-answered"
  | "permission-denied"
  | "question"
  | "subagent-start"
  | "subagent-stop"
  | "task"
  | "stop"
  | "error"
  | "limit-hit"
  | "limit-resumed"
  | "compact"
  | "interrupt"
  | "notification"
  | "test-run"
  | "commit"
  | "status";

/** One stored event. Only safe details: never file contents or full tool output. */
export interface ClaudeEvent {
  time: number;
  sessionId: string;
  subagentId: string | null;
  type: ClaudeEventType;
  /** Short text for lists: "Edit tokens.css". */
  label: string;
  details: {
    tool?: string;
    path?: string;
    /** First line of a command, secrets masked. */
    command?: string;
    ok?: boolean;
    durationMs?: number;
    agentType?: string;
    message?: string;
    reason?: string;
    /** For test runs. */
    passed?: boolean;
    /** Who answered a permission: `card`, `terminal`, `hook-lost`. */
    by?: string;
    [key: string]: string | number | boolean | undefined;
  };
}

export interface ClaudeFileChange {
  path: string;
  added: number | null;
  removed: number | null;
  status: "added" | "modified" | "deleted" | "renamed" | "untracked";
}

export interface ClaudeCommit {
  hash: string;
  subject: string;
  time: number;
}

export interface ClaudeGitFacts {
  available: boolean;
  files: ClaudeFileChange[];
  commits: ClaudeCommit[];
  /** True when several sessions share the folder: changes cannot be told apart. */
  shared: boolean;
  updatedAt: number;
}

/** A past session found in Claude Code's own transcripts (internal format: every field may be missing). */
export interface PastSession {
  id: string;
  folder: string | null;
  name: string | null;
  firstPrompt: string | null;
  startedAt: number | null;
  lastActivity: number | null;
  messages: number | null;
  /** Days left before Claude Code deletes the transcript, null if unknown. */
  daysLeft: number | null;
  openElsewhere: boolean;
}

export interface NewSessionOptions {
  folder: string;
  model: string | null;
  effort: string | null;
  mode: "default" | "acceptEdits" | "plan" | "auto";
  name: string | null;
  prompt: string | null;
  resumeId?: string;
  fork?: boolean;
  night?: boolean;
}

export interface SavedPrompt {
  id: string;
  title: string;
  text: string;
  tags: string[];
  /** Project path, or null for a general prompt. */
  project: string | null;
  builtin: boolean;
}

export interface NightCheck {
  id: "power" | "disk" | "awake" | "windows-update" | "permission-mode" | "auto-continue" | "git-clean" | "trusted";
  state: "ok" | "warning" | "problem" | "unknown";
  /**
   * Facts for the translated sentence. Exactly these keys, whoever produces them:
   * power { plugged: boolean | null }, disk { freeGb: number | null }, awake { on: boolean },
   * windows-update { restartPending: boolean | null, paused: boolean | null },
   * permission-mode { mode: string, deniesQuestions: boolean | null }, auto-continue { value: boolean | null },
   * git-clean { repository: boolean, changes: number | null }, trusted { trusted: boolean | null }.
   */
  facts: Record<string, string | number | boolean | null>;
}

/** The fact keys each night check carries (see NightCheck.facts). */
export const NIGHT_FACTS: Record<NightCheck["id"], readonly string[]> = {
  power: ["plugged"],
  disk: ["freeGb"],
  awake: ["on"],
  "windows-update": ["restartPending", "paused"],
  "permission-mode": ["mode", "deniesQuestions"],
  "auto-continue": ["value"],
  "git-clean": ["repository", "changes"],
  trusted: ["trusted"],
};

/** Morning summary: only recorded facts. */
export interface NightSummary {
  sessionId: string;
  startedAt: number;
  endedAt: number | null;
  durationMs: number;
  pauses: Array<{ from: number; to: number | null; reason: "limit" | "idle" }>;
  ending: "done" | "error" | "ended" | "still-working" | "needs-you" | "waiting-limit";
  commits: ClaudeCommit[];
  files: ClaudeFileChange[];
  testRuns: { total: number; lastPassed: boolean | null; lastAt: number | null };
  subagents: { total: number; failed: number };
  refused: Array<{ time: number; label: string }>;
  openQuestions: Array<{ time: number; label: string }>;
  reports: string[];
  prompts: number;
  compactions: number;
  errors: Array<{ time: number; label: string }>;
}

// ── Machines and boards ─────────────────────────────────────────────────────

export interface SshHost {
  id: string;
  name: string;
  host: string;
  user: string;
  port: number;
  keyFile: string | null;
  /** Send the integration script for this connection (nothing is left on the machine). */
  integration: boolean;
}

export interface SerialPortInfo {
  path: string;
  name: string;
  manufacturer: string | null;
  vendorId: string | null;
  productId: string | null;
}

export interface SerialOptions {
  path: string;
  baudRate: number;
  lineEnding: "none" | "lf" | "cr" | "crlf";
  timestamps: boolean;
  reconnect: boolean;
}

// ── Settings ────────────────────────────────────────────────────────────────

export interface Settings {
  schema: number;
  theme: "system" | "light" | "dark";
  language: "system" | Lang;
  terminalFont: string;
  terminalFontSize: number;
  /** False: terminals stay near-black in both themes. */
  terminalFollowsTheme: boolean;
  defaultProfileId: string;
  startFolder: string | null;
  defaultMode: TerminalMode;
  scrollback: number;
  notifications: boolean;
  dangerWarnings: boolean;
  /** Action id → key chord ("Ctrl+Shift+P"). Missing ids use the default. */
  shortcuts: Record<string, string>;
  quickTerminal: { enabled: boolean; chord: string };
  indexedRoots: string[];
  pinnedFolders: string[];
  claudeBridge: { enabled: boolean; wrapTypedClaude: boolean; keepDays: number };
  resumeHistory: boolean;
  sidebarHidden: boolean;
  /** Remembered New session choices per folder. */
  claudeDefaults: Record<string, { model: string | null; effort: string | null; mode: NewSessionOptions["mode"] }>;
  tourSeen: boolean;
  /** The first-start welcome (language, theme, shell) was finished or skipped. */
  welcomeSeen: boolean;
}

export interface FolderHit {
  path: string;
  name: string;
  /** Why it is known. */
  source: "visited" | "pinned" | "project" | "index";
  score: number;
}

export interface DirEntry {
  name: string;
  path: string;
  dir: boolean;
}

export interface StoredDataInfo {
  kind: "settings" | "history" | "claude-events" | "commands" | "projects" | "folders" | "images" | "workspaces";
  bytes: number;
  items: number | null;
}
