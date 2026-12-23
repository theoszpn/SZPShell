// Everything that arrives from the window is untrusted: each IPC argument is checked here before
// it is used. These functions throw on anything unexpected. Stored files go through them too.
import path from "node:path";
import type { CreateTerminalOptions, PermissionAnswer } from "@szpshell/core/api";
import { defaultSettings, isLocalPath } from "@szpshell/core/os";
import { OS } from "./os";
import { looksSecret } from "@szpshell/core/shell/secrets";
import { validSshHost, validSshUser } from "@szpshell/core/shell/ssh";
import type {
  NewSessionOptions,
  PaneItem,
  Project,
  ProjectAction,
  ProjectGroup,
  SavedCommand,
  SavedPrompt,
  SerialOptions,
  SessionSnapshot,
  Settings,
  SplitNode,
  SshHost,
  StoredDataInfo,
  TerminalKind,
  TerminalMode,
  Workspace,
} from "@szpshell/core/types";

export class InvalidArgument extends Error {}

const fail = (what: string): never => {
  throw new InvalidArgument(`invalid ${what}`);
};

export const MAX_PATH = 2000;
/** One write or paste, and one box text. */
export const MAX_INPUT = 1_000_000;
export const MAX_SUBMIT = 100_000;

type Fields = Record<string, unknown>;

export function object(value: unknown, what: string): Fields {
  return typeof value === "object" && value !== null && !Array.isArray(value) ? (value as Fields) : fail(what);
}

export function text(value: unknown, what: string, max = 300, min = 1): string {
  return typeof value === "string" && value.length >= min && value.length <= max && !value.includes("\0") ? value : fail(what);
}

/** Terminal data may hold any character, NUL included (Ctrl+Space). */
export function input(value: unknown, what: string, max = MAX_INPUT): string {
  return typeof value === "string" && value.length <= max ? value : fail(what);
}

export function integer(value: unknown, what: string, min: number, max: number): number {
  return Number.isInteger(value) && (value as number) >= min && (value as number) <= max ? (value as number) : fail(what);
}

export function bool(value: unknown, what: string): boolean {
  return typeof value === "boolean" ? value : fail(what);
}

export function oneOf<T extends string>(value: unknown, what: string, allowed: readonly T[]): T {
  return allowed.includes(value as T) ? (value as T) : fail(what);
}

export const size = (value: unknown, what: string) => integer(value, what, 2, 1000);
export const terminalId = (value: unknown) => (typeof value === "string" && /^t-[0-9a-f-]{36}$/.test(value) ? value : fail("terminal id"));
export const requestId = (value: unknown) => (typeof value === "string" && /^[A-Za-z0-9-]{1,64}$/.test(value) ? value : fail("request id"));

/**
 * An absolute, normalised local path. Network paths are refused, except WSL's: merely looking at
 * `\\server\share` can send the Windows login to that server, and paths come from terminal output.
 */
export function localPath(value: unknown, what = "path"): string {
  const raw = text(value, what, MAX_PATH);
  if (/[\u0000-\u001f]/.test(raw)) fail(what);
  if (OS === "macos") {
    // Looked at as written first: normalising turns "//host" into "/host".
    const normal = path.posix.normalize(raw);
    return isLocalPath(OS, raw) && isLocalPath(OS, normal) ? normal : fail(what);
  }
  const normal = path.win32.normalize(raw);
  const drive = /^[A-Za-z]:\\/.test(normal);
  const wsl = /^\\\\(wsl\.localhost|wsl\$)\\[^\\?.][^\\]*(\\|$)/i.test(normal);
  // ":" after the drive would name an alternate data stream.
  if ((!drive && !wsl) || normal.slice(2).includes(":")) fail(what);
  return normal;
}

const nullable = <T>(value: unknown, check: (v: unknown) => T): T | null => (value === null || value === undefined ? null : check(value));

const KINDS: readonly TerminalKind[] = ["powershell", "pwsh", "cmd", "gitbash", "wsl", "zsh", "bash", "ssh", "serial", "claude"];
const MODES: readonly TerminalMode[] = ["improved", "plain"];
export const mode = (value: unknown) => oneOf(value, "mode", MODES);
export const profileId = (value: unknown) => text(value, "profile id", 100);

export function createOptions(value: unknown): CreateTerminalOptions {
  const o = object(value, "options");
  // A Claude Code pane is restored with claude.start and `resumeId`: it is not a shell.
  if (o.profileId === "claude") throw new InvalidArgument("claude-terminals-are-started-with-claude.start");
  const out: CreateTerminalOptions = { profileId: profileId(o.profileId), cols: size(o.cols, "cols"), rows: size(o.rows, "rows") };
  if (o.cwd !== undefined) out.cwd = nullable(o.cwd, (v) => localPath(v, "cwd"));
  if (o.mode !== undefined) out.mode = mode(o.mode);
  if (o.paneId !== undefined) out.paneId = nullable(o.paneId, (v) => text(v, "pane id", 100));
  if (o.title !== undefined) out.title = nullable(o.title, (v) => text(v, "title", 200));
  if (o.sshHostId !== undefined) out.sshHostId = text(o.sshHostId, "host id", 100);
  if (o.serial !== undefined) out.serial = serialOptions(o.serial);
  if ((out.profileId === "serial") !== (out.serial !== undefined) || (out.profileId === "ssh") !== (out.sshHostId !== undefined)) fail("options");
  return out;
}

export function serialOptions(value: unknown): SerialOptions {
  const o = object(value, "serial options");
  return {
    // Only a COM port: never a path that Windows would open as a file or a pipe.
    path: typeof o.path === "string" && /^COM[1-9]\d{0,2}$/.test(o.path) ? o.path : fail("port"),
    baudRate: integer(o.baudRate, "speed", 50, 4_000_000),
    lineEnding: oneOf(o.lineEnding, "line ending", ["none", "lf", "cr", "crlf"]),
    timestamps: bool(o.timestamps, "timestamps"),
    reconnect: bool(o.reconnect, "reconnect"),
  };
}

export function httpUrl(value: unknown): string {
  const raw = text(value, "address", 4000);
  let url: URL;
  try {
    url = new URL(raw);
  } catch {
    return fail("address");
  }
  return url.protocol === "http:" || url.protocol === "https:" ? url.href : fail("address");
}

export function notifyTarget(value: unknown): { terminalId?: string; sessionId?: string } {
  const o = object(value, "target");
  const out: { terminalId?: string; sessionId?: string } = {};
  if (o.terminalId !== undefined) out.terminalId = text(o.terminalId, "terminal id", 100);
  if (o.sessionId !== undefined) out.sessionId = text(o.sessionId, "session id", 100);
  return out;
}

// ── Claude Code ─────────────────────────────────────────────────────────────

const word = (value: unknown, what: string, pattern: RegExp) => (typeof value === "string" && pattern.test(value) ? value : fail(what));
export const sessionId = (value: unknown) => {
  const id = word(value, "session id", /^[A-Za-z0-9][A-Za-z0-9._-]{0,99}$/);
  return /^(con|prn|aux|nul|com\d|lpt\d)(\.|$)/i.test(id) ? fail("session id") : id;
};
export const claudeRequestId = (value: unknown) => word(value, "request id", /^[A-Za-z0-9._-]{1,150}$/);

/** A folder Claude Code can be started in: on a drive, never a network share. */
export function driveFolder(value: unknown): string {
  const folder = localPath(value, "folder");
  return isLocalPath(OS, folder) ? folder : fail("folder");
}

const SESSION_MODES = ["default", "acceptEdits", "plan", "auto"] as const;
export const sessionMode = (value: unknown) => oneOf(value, "mode", SESSION_MODES);
const EFFORTS = ["low", "medium", "high", "xhigh", "max"] as const;

export function sessionOptions(value: unknown): NewSessionOptions {
  const o = object(value, "session options");
  const out: NewSessionOptions = {
    folder: driveFolder(o.folder),
    // A leading "-" would be read by the program as an option.
    model: nullable(o.model, (v) => word(v, "model", /^[A-Za-z][A-Za-z0-9._\-[\]]{0,79}$/)),
    effort: nullable(o.effort, (v) => oneOf(v, "effort", EFFORTS)),
    // "bypassPermissions" is not in the list, so it is refused.
    mode: sessionMode(o.mode),
    name: nullable(o.name, (v) => text(v, "name", 120, 0)),
    prompt: nullable(o.prompt, (v) => text(v, "prompt", 30_000, 0)),
  };
  if (o.resumeId !== undefined) out.resumeId = sessionId(o.resumeId);
  if (o.fork !== undefined) out.fork = bool(o.fork, "fork");
  if (o.night !== undefined) out.night = bool(o.night, "night");
  return out;
}

export function permissionAnswer(value: unknown): PermissionAnswer {
  const o = object(value, "answer");
  if (o.behavior === "allow") return { behavior: "allow" };
  if (o.behavior !== "deny") return fail("answer");
  const message = o.message === undefined ? "" : text(o.message, "message", 4000, 0);
  return message ? { behavior: "deny", message } : { behavior: "deny" };
}

export const settingsPage = (value: unknown) => oneOf(value, "page", ["power", "windows-update"]);

// ── Settings ────────────────────────────────────────────────────────────────

export const DEFAULT_SETTINGS = defaultSettings(OS, process.env.SHELL);

const folders = (value: unknown): string[] => list(value, "folders", 200, (v) => localPath(v));

function record<T>(value: unknown, what: string, max: number, keyMax: number, check: (v: unknown) => T): Record<string, T> {
  const out: Record<string, T> = {};
  for (const [key, item] of Object.entries(object(value, what)).slice(0, max)) {
    if (key.length <= keyMax && key !== "__proto__") out[key] = check(item);
  }
  return out;
}

const SETTING_CHECKS: { [K in Exclude<keyof Settings, "schema">]: (value: unknown) => Settings[K] } = {
  theme: (v) => oneOf(v, "theme", ["system", "light", "dark"]),
  language: (v) => oneOf(v, "language", ["system", "fr", "en"]),
  terminalFont: (v) => (typeof v === "string" && /^[\p{L}\p{N} ._-]{1,100}$/u.test(v) ? v : fail("font")),
  terminalFontSize: (v) => integer(v, "font size", 6, 48),
  terminalFollowsTheme: (v) => bool(v, "follows theme"),
  defaultProfileId: (v) => profileId(v),
  startFolder: (v) => nullable(v, (f) => localPath(f, "start folder")),
  defaultMode: (v) => mode(v),
  scrollback: (v) => integer(v, "scrollback", 100, 100_000),
  notifications: (v) => bool(v, "notifications"),
  dangerWarnings: (v) => bool(v, "warnings"),
  shortcuts: (v) => record(v, "shortcuts", 200, 80, (chord) => text(chord, "chord", 40, 0)),
  quickTerminal: (v) => {
    const o = object(v, "quick terminal");
    return { enabled: bool(o.enabled, "enabled"), chord: text(o.chord, "chord", 40) };
  },
  indexedRoots: folders,
  pinnedFolders: folders,
  claudeBridge: (v) => {
    const o = object(v, "bridge");
    return { enabled: bool(o.enabled, "enabled"), wrapTypedClaude: bool(o.wrapTypedClaude, "wrap"), keepDays: integer(o.keepDays, "days", 1, 3650) };
  },
  resumeHistory: (v) => bool(v, "resume"),
  sidebarHidden: (v) => bool(v, "sidebar"),
  claudeDefaults: (v) =>
    record(v, "defaults", 500, MAX_PATH, (item) => {
      const o = object(item, "default");
      return {
        model: nullable(o.model, (m) => text(m, "model", 100)),
        effort: nullable(o.effort, (m) => text(m, "effort", 40)),
        mode: oneOf(o.mode, "mode", ["default", "acceptEdits", "plan", "auto"]),
      };
    }),
  tourSeen: (v) => bool(v, "tour"),
  welcomeSeen: (v) => bool(v, "welcome"),
};

/** The current settings with every well-formed field of `patch`; a bad field keeps its value. */
export function mergeSettings(current: Settings, patch: unknown): Settings {
  const out: Record<string, unknown> = { ...current };
  const fields = typeof patch === "object" && patch !== null ? (patch as Fields) : {};
  for (const [key, check] of Object.entries(SETTING_CHECKS)) {
    if (!Object.hasOwn(fields, key)) continue;
    try {
      out[key] = (check as (v: unknown) => unknown)(fields[key]);
    } catch {
      /* kept as it was */
    }
  }
  return out as unknown as Settings;
}

// ── Workspaces ──────────────────────────────────────────────────────────────

const MAX_PANES = 64;

function list<T>(value: unknown, what: string, max: number, check: (v: unknown) => T): T[] {
  return Array.isArray(value) && value.length <= max ? value.map(check) : fail(what);
}

const id = (value: unknown) => text(value, "id", 100);
const optional = (value: unknown, what: string, max = 300) => nullable(value, (v) => text(v, what, max, 0));

function paneItem(value: unknown): PaneItem {
  const o = object(value, "pane");
  return {
    id: id(o.id),
    profileId: profileId(o.profileId),
    kind: oneOf(o.kind, "kind", KINDS),
    // A folder that is not local is forgotten rather than refusing the whole layout.
    cwd: nullable(o.cwd, (v) => {
      try {
        return localPath(v);
      } catch {
        return null;
      }
    }),
    title: optional(o.title, "title"),
    claudeSessionId: optional(o.claudeSessionId, "session id"),
    // A layout is written to disk: a command that carries a secret is not kept.
    lastCommand: ((c) => (c && looksSecret(c) ? null : c))(optional(o.lastCommand, "command", 20_000)),
    mode: nullable(o.mode, mode),
  };
}

function splitNode(value: unknown, depth: number, count: { panes: number }): SplitNode {
  if (depth > 16) fail("layout");
  const o = object(value, "layout");
  if (o.type === "pane") {
    if (++count.panes > MAX_PANES) fail("layout");
    return { type: "pane", pane: paneItem(o.pane) };
  }
  if (o.type !== "split") fail("layout");
  const children = list(o.children, "children", MAX_PANES, (c) => splitNode(c, depth + 1, count));
  const sizes = list(o.sizes, "sizes", MAX_PANES, (s) => (typeof s === "number" && Number.isFinite(s) && s >= 0 ? s : fail("size")));
  if (sizes.length !== children.length) fail("sizes");
  return { type: "split", id: id(o.id), direction: oneOf(o.direction, "direction", ["row", "column"]), sizes, children };
}

export function workspace(value: unknown): Workspace {
  const o = object(value, "workspace");
  return {
    id: id(o.id),
    name: text(o.name, "name", 200, 0),
    root: nullable(o.root, (r) => splitNode(r, 0, { panes: 0 })),
    activePaneId: optional(o.activePaneId, "pane id", 100),
    maximizedPaneId: optional(o.maximizedPaneId, "pane id", 100),
  };
}

export const workspaces = (value: unknown) => list(value, "workspaces", 100, workspace);

export function snapshot(value: unknown): SessionSnapshot {
  const o = object(value, "snapshot");
  return {
    savedAt: typeof o.savedAt === "number" && Number.isFinite(o.savedAt) ? o.savedAt : fail("time"),
    workspaces: workspaces(o.workspaces),
    activeWorkspaceId: optional(o.activeWorkspaceId, "workspace id", 100),
  };
}

// ── Simple lists ────────────────────────────────────────────────────────────

function bilingual(value: unknown, max: number) {
  const o = object(value, "text");
  return { fr: text(o.fr, "text", max, 0), en: text(o.en, "text", max, 0) };
}

const tags = (value: unknown) => list(value, "tags", 50, (t) => text(t, "tag", 60));
const count = (value: unknown) => (typeof value === "number" && Number.isFinite(value) ? value : fail("number"));

function savedCommand(value: unknown): SavedCommand {
  const o = object(value, "command");
  const source = object(o.text, "command text");
  const perShell: SavedCommand["text"] = {};
  for (const key of ["all", "powershell", "cmd", "bash"] as const) {
    if (source[key] !== undefined) perShell[key] = text(source[key], "command text", 20_000, 0);
  }
  const out: SavedCommand = {
    id: id(o.id),
    title: bilingual(o.title, 200),
    explanation: bilingual(o.explanation, 2000),
    text: perShell,
    tags: tags(o.tags),
    danger: oneOf(o.danger, "danger", ["normal", "caution", "destructive"]),
    source: text(o.source, "source", 100),
    pinned: bool(o.pinned, "pinned"),
    useCount: count(o.useCount),
    lastUsed: nullable(o.lastUsed, count),
  };
  if (o.options !== undefined) {
    out.options = list(o.options, "options", 50, (item) => {
      const option = object(item, "option");
      return { flag: text(option.flag, "flag", 100), about: bilingual(option.about, 500) };
    });
  }
  if (o.sourceUrl !== undefined) out.sourceUrl = httpUrl(o.sourceUrl);
  return out;
}

export const savedCommands = (value: unknown) => list(value, "commands", 5000, savedCommand);

export const savedPrompts = (value: unknown): SavedPrompt[] =>
  list(value, "prompts", 2000, (item) => {
    const o = object(item, "prompt");
    return {
      id: id(o.id),
      title: text(o.title, "title", 200, 0),
      text: text(o.text, "text", 100_000, 0),
      tags: tags(o.tags),
      project: optional(o.project, "project", MAX_PATH),
      builtin: bool(o.builtin, "builtin"),
    };
  });

export const sshHosts = (value: unknown): SshHost[] =>
  list(value, "hosts", 500, (item) => {
    const o = object(item, "host");
    // Strict: nothing in a name may be read by ssh.exe as an option or by a shell as a command.
    const word = (v: unknown, what: string, valid: (s: string) => boolean) => (valid(text(v, what, 255)) ? (v as string) : fail(what));
    return {
      id: id(o.id),
      name: text(o.name, "name", 200),
      host: word(o.host, "host", validSshHost),
      user: word(o.user, "user", validSshUser),
      port: integer(o.port, "port", 1, 65535),
      keyFile: nullable(o.keyFile, (v) => localPath(v, "key file")),
      integration: bool(o.integration, "integration"),
    };
  });

const STORED: readonly StoredDataInfo["kind"][] = ["settings", "history", "claude-events", "commands", "projects", "folders", "images", "workspaces"];
export const storedKind = (value: unknown) => oneOf(value, "kind", STORED);

// ── Projects and folders ────────────────────────────────────────────────────

/** A command line as shown and inserted: one line, no control characters. */
const commandLine = (value: unknown) => {
  const line = text(value, "command", 4000);
  return /[\u0000-\u001f\u007f-\u009f]/.test(line) ? fail("command") : line;
};

/** A folder inside the project, "" for its root. */
function relativeFolder(value: unknown): string {
  const folder = text(value, "folder", 500, 0);
  return /^[\\/]|:|(^|[\\/])\.\.([\\/]|$)/.test(folder) || folder.includes("\n") ? fail("folder") : folder;
}

function projectAction(value: unknown): ProjectAction {
  const o = object(value, "action");
  const reason = object(o.reason, "reason");
  return {
    id: id(o.id),
    label: text(o.label, "label", 200, 0),
    command: commandLine(o.command),
    role: oneOf(o.role, "role", ["start", "test", "build", "install", "other"]),
    cwd: relativeFolder(o.cwd),
    reason: { key: text(reason.key, "reason", 100, 0), detail: text(reason.detail, "detail", 300, 0) },
    source: oneOf(o.source, "source", ["detected", "user"]),
    hidden: bool(o.hidden, "hidden"),
    confirmed: bool(o.confirmed, "confirmed"),
  };
}

function projectGroup(value: unknown): ProjectGroup {
  const o = object(value, "group");
  return { id: id(o.id), name: text(o.name, "name", 200, 0), actionIds: list(o.actionIds, "actions", 100, id), waitForAddress: bool(o.waitForAddress, "wait") };
}

export function project(value: unknown): Project {
  const o = object(value, "project");
  const env = nullable(o.pythonEnv, (v) => {
    const e = object(v, "environment");
    return { kind: oneOf(e.kind, "kind", ["venv", "conda", "none"]), path: optional(e.path, "path", 500) };
  });
  return {
    id: id(o.id),
    path: driveFolder(o.path),
    name: text(o.name, "name", 200, 0),
    types: list(o.types, "types", 50, (t) => text(t, "type", 40)),
    packageManager: nullable(o.packageManager, (v) => oneOf(v, "package manager", ["npm", "pnpm", "yarn", "bun"])),
    pythonEnv: env,
    detected: list(o.detected, "actions", 200, projectAction),
    chosen: list(o.chosen, "actions", 200, projectAction),
    groups: list(o.groups, "groups", 50, projectGroup),
    mainActionId: optional(o.mainActionId, "action id", 100),
    addedAt: count(o.addedAt),
  };
}

export const projectId = (value: unknown) => word(value, "project id", /^p-[0-9a-f-]{36}$/);
export const port = (value: unknown) => integer(value, "port", 1, 65535);
export const pid = (value: unknown) => integer(value, "process", 0, 0xffffffff);
export const fileName = (value: unknown) => text(value, "name", 200);

const KEYS = /^([A-Z0-9]|F([1-9]|1[0-9]|2[0-4])|Space|Tab|Enter|Home|End|PageUp|PageDown|Insert|Up|Down|Left|Right)$/i;
const MODIFIERS: Record<string, string> = { ctrl: "Control", shift: "Shift", alt: "Alt", win: "Super" };

/**
 * A global shortcut as Electron writes it, or null. Ctrl+Alt is AltGr on many keyboards, and a key
 * with at most Shift would be taken from every other program while typing: both are refused.
 */
export function accelerator(chord: string): string | null {
  const parts = chord.split("+").map((p) => p.trim());
  const key = parts.pop() ?? "";
  const modifiers = parts.map((p) => MODIFIERS[p.toLowerCase()]);
  if (!KEYS.test(key) || modifiers.some((m) => m === undefined) || new Set(modifiers).size !== modifiers.length) return null;
  if (modifiers.includes("Control") && modifiers.includes("Alt")) return null;
  if (!modifiers.some((m) => m === "Control" || m === "Alt" || m === "Super")) return null;
  return [...modifiers, key].join("+");
}
