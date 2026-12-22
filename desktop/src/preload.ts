// The only bridge between the page and the desktop shell: named functions, never a generic
// "invoke". The main process validates every argument again.
import { contextBridge, ipcRenderer, type IpcRendererEvent } from "electron";
import { BRIDGE_NAME, type PlatformApi, type TerminalSnapshot, type Unsubscribe } from "@szpshell/core/api";
import type { TerminalInfo } from "@szpshell/core/types";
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

// ── Not built yet ───────────────────────────────────────────────────────────
// Everything using these two belongs to a later task, which replaces it here and in the main
// process. Calls reject; listeners never fire.
const notYet = (): Promise<never> => Promise.reject(new Error("not-available"));
const noListener = (): Unsubscribe => () => undefined;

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
    close: (id, force) => call("terminals.close", id, force),
    serialRelease: notYet,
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
    exportCommands: notYet,
    importCommands: notYet,
  },
  files: {
    list: (path) => call("files.list", path),
    stat: (paths) => call("files.stat", paths),
    findFolders: notYet,
    recentFolders: (limit) => call("files.recentFolders", limit),
    visited: (path) => send("files.visited", path),
    pickFolder: () => call("files.pickFolder"),
    createFolder: notYet,
    open: (path) => call("files.open", path),
    openInEditor: (path, line, column) => call("files.openInEditor", path, line, column),
    showInFolder: (path) => call("files.showInFolder", path),
    openLink: (url) => call("files.openLink", url),
    gitBranch: (path) => call("files.gitBranch", path),
    gitBranches: notYet,
    npmScripts: notYet,
    saveImage: notYet,
    saveText: notYet,
  },
  projects: {
    list: notYet,
    add: notYet,
    refresh: notYet,
    save: notYet,
    remove: notYet,
    discover: notYet,
    portUser: notYet,
    probe: notYet,
    endTree: notYet,
    endPortUser: notYet,
  },
  claude: {
    available: notYet,
    sessions: notYet,
    limits: notYet,
    commandLine: notYet,
    start: notYet,
    events: notYet,
    git: notYet,
    answerPermission: notYet,
    answerQuestion: notYet,
    stop: notYet,
    sendPrompt: notYet,
    rename: notYet,
    past: notYet,
    preview: notYet,
    nightChecks: notYet,
    keepAwake: notYet,
    summary: notYet,
    deleteEvents: notYet,
    openInSzpflow: notYet,
    onSession: noListener,
    onEvent: noListener,
    onLimits: noListener,
  },
  system: {
    info: () => call("system.info"),
    notify: (title, body, target) => send("system.notify", title, body, target),
    onNotificationClick: notification.on,
    copy: (text) => call("system.copy", text),
    readClipboard: () => call("system.readClipboard"),
    serialPorts: notYet,
    openWindowsSettings: notYet,
    setQuickTerminal: notYet,
    onQuickTerminal: noListener,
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
