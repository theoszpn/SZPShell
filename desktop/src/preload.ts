// The only bridge between the page and the desktop shell: named functions, never a generic
// "invoke". The main process validates every argument again.
import { contextBridge, ipcRenderer, type IpcRendererEvent } from "electron";
import { BRIDGE_NAME, type PlatformApi, type TerminalSnapshot, type Unsubscribe } from "@szpshell/core/api";
import type { ClaudeEvent, ClaudeLimits, ClaudeSession, TerminalInfo, Timed } from "@szpshell/core/types";
import { CHANNEL } from "./channels";
import type { PortMessage } from "./hostProtocol";

const call = <T>(name: string, ...args: unknown[]): Promise<T> => ipcRenderer.invoke(`szp:${name}`, ...args) as Promise<T>;
const send = (name: string, ...args: unknown[]): void => ipcRenderer.send(`szp:${name}`, ...args);

function channel<T extends unknown[]>() {
  const listeners = new Set<(...args: T) => void>();
  return {
    listeners,
    emit: (...args: T) => {
      for (const listener of listeners) {
        try {
          listener(...args);
        } catch (error) {
          console.error(error);
        }
      }
    },
    on: (listener: (...args: T) => void): Unsubscribe => {
      listeners.add(listener);
      return () => {
        listeners.delete(listener);
      };
    },
  };
}

const data = channel<[string, string]>();
const info = channel<[TerminalInfo]>();
const closed = channel<[string]>();
const notification = channel<[{ terminalId?: string; sessionId?: string }]>();
const closeRequest = channel<[{ terminals: number; nightSessions: number }]>();
const claudeSession = channel<[ClaudeSession]>();
const claudeEvent = channel<[ClaudeEvent]>();
const claudeLimits = channel<[Timed<ClaudeLimits>]>();
const quickTerminal = channel<[]>();
ipcRenderer.on(CHANNEL.quickTerminal, () => quickTerminal.emit());
ipcRenderer.on(CHANNEL.claudeSession, (_e, value: ClaudeSession) => claudeSession.emit(value));
ipcRenderer.on(CHANNEL.claudeEvent, (_e, value: ClaudeEvent) => claudeEvent.emit(value));
ipcRenderer.on(CHANNEL.claudeLimits, (_e, value: Timed<ClaudeLimits>) => claudeLimits.emit(value));

const known = new Set<string>();
const snapshots = new Map<string, (snapshot: TerminalSnapshot | null) => void>();
let nextRequest = 0;

let port: MessagePort | null = null;
ipcRenderer.on(CHANNEL.port, (event: IpcRendererEvent) => {
  port?.close();
  port = event.ports[0] ?? null;
  if (!port) return;
  port.onmessage = (e: MessageEvent<PortMessage>) => {
    const message = e.data;
    if (message.type === "data") data.emit(message.id, message.data);
    else if (message.type === "info") {
      known.add(message.info.id);
      info.emit(message.info);
    } else if (message.type === "closed") {
      known.delete(message.id);
      closed.emit(message.id);
    } else {
      snapshots.get(message.reqId)?.(message.snapshot);
      snapshots.delete(message.reqId);
    }
  };
});
ipcRenderer.send(CHANNEL.portRequest);

// The host died: its terminals are gone with it.
ipcRenderer.on(CHANNEL.hostGone, () => {
  for (const resolve of snapshots.values()) resolve(null);
  snapshots.clear();
  for (const id of known) closed.emit(id);
  known.clear();
  ipcRenderer.send(CHANNEL.portRequest);
});
ipcRenderer.on(CHANNEL.notificationClick, (_e, target: { terminalId?: string; sessionId?: string }) => notification.emit(target));
ipcRenderer.on(CHANNEL.closeRequest, (_e, running: { terminals: number; nightSessions: number }) => closeRequest.emit(running));

async function attach(id: string): Promise<TerminalSnapshot | null> {
  const reqId = `a-${++nextRequest}`;
  const answer = new Promise<TerminalSnapshot | null>((resolve) => snapshots.set(reqId, resolve));
  if (!(await call<boolean>("terminals.attach", id, reqId))) {
    snapshots.delete(reqId);
    return null;
  }
  known.add(id);
  return answer;
}

const api: PlatformApi = {
  terminals: {
    profiles: () => call("terminals.profiles"),
    create: (options) => call("terminals.create", options),
    list: () => call("terminals.list"),
    attach,
    write: (id, text) => send("terminals.write", id, text),
    submit: (id, text) => call("terminals.submit", id, text),
    paste: (id, text) => send("terminals.paste", id, text),
    resize: (id, cols, rows) => send("terminals.resize", id, cols, rows),
    ack: (id, chars) => send("terminals.ack", id, chars),
    setMode: (id, mode) => send("terminals.setMode", id, mode),
    setNotifications: (id, on) => send("terminals.setNotifications", id, on),
    rename: (id, title) => send("terminals.rename", id, title),
    clear: (id) => send("terminals.clear", id),
    close: (id, force) => call("terminals.close", id, force),
    serialRelease: (id, release) => call("terminals.serialRelease", id, release),
    onData: data.on,
    onInfo: info.on,
    onClosed: closed.on,
  },
  state: {
    settings: () => call("state.settings"),
    saveSettings: (patch) => call("state.saveSettings", patch),
    workspaces: () => call("state.workspaces"),
    saveWorkspaces: (saved) => call("state.saveWorkspaces", saved),
    saveSnapshot: (snapshot) => call("state.saveSnapshot", snapshot),
    history: (cwd, limit) => call("state.history", cwd, limit),
    addHistory: (text, cwd) => call("state.addHistory", text, cwd),
    commands: () => call("state.commands"),
    saveCommands: (commands) => call("state.saveCommands", commands),
    prompts: () => call("state.prompts"),
    savePrompts: (prompts) => call("state.savePrompts", prompts),
    sshHosts: () => call("state.sshHosts"),
    saveSshHosts: (hosts) => call("state.saveSshHosts", hosts),
    stored: () => call("state.stored"),
    clear: (kind) => call("state.clear", kind),
    exportCommands: () => call("state.exportCommands"),
    importCommands: () => call("state.importCommands"),
  },
  files: {
    list: (path) => call("files.list", path),
    stat: (paths) => call("files.stat", paths),
    findFolders: (query, limit) => call("files.findFolders", query, limit),
    recentFolders: (limit) => call("files.recentFolders", limit),
    visited: (path) => send("files.visited", path),
    pickFolder: () => call("files.pickFolder"),
    createFolder: (parent, name) => call("files.createFolder", parent, name),
    open: (path) => call("files.open", path),
    openInEditor: (path, line, column) => call("files.openInEditor", path, line, column),
    showInFolder: (path) => call("files.showInFolder", path),
    openLink: (url) => call("files.openLink", url),
    gitBranch: (path) => call("files.gitBranch", path),
    gitBranches: (path) => call("files.gitBranches", path),
    npmScripts: (path) => call("files.npmScripts", path),
    saveImage: (name, data) => call("files.saveImage", name, data),
    saveText: (name, text) => call("files.saveText", name, text),
  },
  projects: {
    list: () => call("projects.list"),
    add: (path) => call("projects.add", path),
    refresh: (id) => call("projects.refresh", id),
    save: (project) => call("projects.save", project),
    remove: (id) => call("projects.remove", id),
    discover: () => call("projects.discover"),
    portUser: (port) => call("projects.portUser", port),
    probe: (url) => call("projects.probe", url),
    endTree: (terminalId) => call("projects.endTree", terminalId),
    endPortUser: (port, pid) => call("projects.endPortUser", port, pid),
  },
  claude: {
    available: () => call("claude.available"),
    sessions: () => call("claude.sessions"),
    limits: () => call("claude.limits"),
    commandLine: (options) => call("claude.commandLine", options),
    start: (options, cols, rows, paneId) => call("claude.start", options, cols, rows, paneId),
    events: (sessionId, from, to) => call("claude.events", sessionId, from, to),
    git: (sessionId) => call("claude.git", sessionId),
    answerPermission: (sessionId, requestId, answer) => call("claude.answerPermission", sessionId, requestId, answer),
    answerQuestion: (sessionId, requestId, answers) => call("claude.answerQuestion", sessionId, requestId, answers),
    stop: (sessionId) => call("claude.stop", sessionId),
    sendPrompt: (sessionId, text) => call("claude.sendPrompt", sessionId, text),
    rename: (sessionId, name) => call("claude.rename", sessionId, name),
    remove: (sessionId) => call("claude.remove", sessionId),
    past: (query, limit) => call("claude.past", query, limit),
    preview: (sessionId) => call("claude.preview", sessionId),
    nightChecks: (folder, mode) => call("claude.nightChecks", folder, mode),
    keepAwake: (on) => call("claude.keepAwake", on),
    summary: (sessionId) => call("claude.summary", sessionId),
    deleteEvents: (sessionId) => call("claude.deleteEvents", sessionId),
    openInSzpflow: (folder) => call("claude.openInSzpflow", folder),
    onSession: claudeSession.on,
    onEvent: claudeEvent.on,
    onLimits: claudeLimits.on,
  },
  system: {
    info: () => call("system.info"),
    notify: (title, body, target) => send("system.notify", title, body, target),
    onNotificationClick: notification.on,
    copy: (text) => call("system.copy", text),
    readClipboard: () => call("system.readClipboard"),
    serialPorts: () => call("system.serialPorts"),
    openWindowsSettings: (page) => call("system.openWindowsSettings", page),
    setQuickTerminal: (enabled, chord) => call("system.setQuickTerminal", enabled, chord),
    onQuickTerminal: quickTerminal.on,
    onCloseRequest: (listener) => {
      const stop = closeRequest.on(listener);
      ipcRenderer.send(CHANNEL.closeListener, closeRequest.listeners.size);
      return () => {
        stop();
        ipcRenderer.send(CHANNEL.closeListener, closeRequest.listeners.size);
      };
    },
    answerClose: (choice) => ipcRenderer.send(CHANNEL.answerClose, choice),
    setTitleBarTheme: (dark) => send("system.setTitleBarTheme", dark),
  },
};

contextBridge.exposeInMainWorld(BRIDGE_NAME, api);
