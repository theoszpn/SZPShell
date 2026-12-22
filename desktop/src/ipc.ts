// Every call of the window arrives here and is checked before anything happens.
import { BrowserWindow, app, clipboard, dialog, ipcMain, shell, type IpcMainEvent, type IpcMainInvokeEvent } from "electron";
import type { AppInfo } from "@szpshell/core/api";
import { ORIGIN } from "./appProtocol";
import { CHANNEL } from "./channels";
import * as files from "./files";
import { gitBranch } from "./gitHead";
import type { HostClient } from "./hostClient";
import type { State } from "./state";
import * as check from "./validate";

export interface IpcContext {
  host: HostClient;
  state: State;
  /** Terminals that exist. */
  terminals: Set<string>;
  settingsChanged(): void;
  notify(title: string, body: string, target: { terminalId?: string; sessionId?: string }): void;
  setTitleBarTheme(dark: boolean): void;
}

/** Only the app's own page may call. */
const trusted = (event: IpcMainEvent | IpcMainInvokeEvent) => event.senderFrame?.url.startsWith(`${ORIGIN}/`) === true;

export function registerIpc(context: IpcContext): void {
  const { host, state, terminals } = context;

  const handle = (name: string, fn: (...args: unknown[]) => unknown) => {
    ipcMain.handle(`szp:${name}`, (event, ...args) => {
      if (!trusted(event)) throw new Error("refused");
      return fn(...args);
    });
  };
  /** Messages without a reply: a bad one is dropped. */
  const listen = (channel: string, fn: (event: IpcMainEvent, ...args: unknown[]) => void) => {
    ipcMain.on(channel, (event, ...args) => {
      if (!trusted(event)) return;
      try {
        fn(event, ...args);
      } catch (error) {
        console.error(`${channel}:`, error instanceof Error ? error.message : error);
      }
    });
  };
  const on = (name: string, fn: (...args: unknown[]) => void) => listen(`szp:${name}`, (_event, ...args) => fn(...args));

  const known = (value: unknown): string | null => {
    const id = check.terminalId(value);
    return terminals.has(id) ? id : null;
  };
  const onTerminal = (name: string, fn: (id: string, ...args: unknown[]) => void) =>
    on(`terminals.${name}`, (value, ...args) => {
      const id = known(value);
      if (id) fn(id, ...args);
    });

  // ── Terminals ─────────────────────────────────────────────────────────────
  listen(CHANNEL.portRequest, (event) => host.connect(event.sender));
  handle("terminals.profiles", () => host.request("profiles"));
  handle("terminals.create", async (options) => {
    const info = await host.request("create", check.createOptions(options));
    terminals.add(info.id);
    return info;
  });
  handle("terminals.list", () => host.request("list"));
  handle("terminals.attach", (value, reqId) => {
    const id = known(value);
    return id ? host.request("attach", id, check.requestId(reqId)) : false;
  });
  handle("terminals.submit", (value, text) => {
    const id = known(value);
    const line = check.input(text, "text", check.MAX_SUBMIT);
    return id ? host.request("submit", id, line) : { ok: false, reason: "unknown-terminal" };
  });
  handle("terminals.close", async (value, force) => {
    const id = known(value);
    if (!id) return true;
    const closed = await host.request("close", id, check.bool(force, "force"));
    if (closed) terminals.delete(id);
    return closed;
  });
  onTerminal("write", (id, data) => host.send("write", id, check.input(data, "data")));
  onTerminal("paste", (id, data) => host.send("paste", id, check.input(data, "text")));
  onTerminal("resize", (id, cols, rows) => host.send("resize", id, check.size(cols, "cols"), check.size(rows, "rows")));
  onTerminal("ack", (id, chars) => host.send("ack", id, check.integer(chars, "count", 0, 100_000_000)));
  onTerminal("setMode", (id, mode) => host.send("setMode", id, check.mode(mode)));
  onTerminal("setNotifications", (id, value) => host.send("setNotifications", id, check.bool(value, "value")));
  onTerminal("rename", (id, title) => host.send("rename", id, check.text(title, "title", 200)));

  // ── State ─────────────────────────────────────────────────────────────────
  handle("state.settings", () => state.settings);
  handle("state.saveSettings", async (patch) => {
    const saved = await state.saveSettings(check.object(patch, "settings"));
    context.settingsChanged();
    return saved;
  });
  handle("state.workspaces", () => state.workspaces());
  handle("state.saveWorkspaces", (value) => state.saveWorkspaces(value));
  handle("state.saveSnapshot", (value) => state.saveSnapshot(value));
  const cwdOrNull = (value: unknown) => (value === null ? null : check.text(value, "folder", check.MAX_PATH));
  handle("state.history", (cwd, limit) => state.history(cwdOrNull(cwd), check.integer(limit, "limit", 0, 5000)));
  handle("state.addHistory", (text, cwd) => state.addHistory(check.input(text, "command", 20_000), cwdOrNull(cwd)));
  handle("state.commands", () => state.commands());
  handle("state.saveCommands", (value) => state.saveCommands(value));
  handle("state.prompts", () => state.prompts());
  handle("state.savePrompts", (value) => state.savePrompts(value));
  handle("state.sshHosts", () => state.sshHosts());
  handle("state.saveSshHosts", (value) => state.saveSshHosts(value));
  handle("state.stored", () => state.stored());
  handle("state.clear", async (kind) => {
    await state.clear(check.storedKind(kind));
    context.settingsChanged();
  });

  // ── Files ─────────────────────────────────────────────────────────────────
  handle("files.list", (value) => files.list(check.localPath(value)));
  handle("files.stat", (value) => {
    if (!Array.isArray(value) || value.length > 200) throw new check.InvalidArgument("invalid paths");
    return files.exists(value.map((p) => check.text(p, "path", check.MAX_PATH)));
  });
  handle("files.open", (value) => files.open(check.localPath(value)));
  handle("files.openInEditor", (value, line, column) => {
    const at = (v: unknown) => (v === undefined || v === null ? undefined : check.integer(v, "position", 1, 10_000_000));
    return files.openInEditor(check.localPath(value), at(line), at(column));
  });
  handle("files.showInFolder", (value) => files.showInFolder(check.localPath(value)));
  handle("files.openLink", async (value) => {
    await shell.openExternal(check.httpUrl(value));
    return true;
  });
  handle("files.gitBranch", (value) => gitBranch(check.localPath(value)));
  handle("files.pickFolder", async () => {
    const window = BrowserWindow.getFocusedWindow() ?? BrowserWindow.getAllWindows()[0];
    if (!window) return null;
    const result = await dialog.showOpenDialog(window, { properties: ["openDirectory", "createDirectory"] });
    return result.canceled ? null : (result.filePaths[0] ?? null);
  });
  on("files.visited", (value) => {
    state.visited(check.localPath(value)).catch((error: unknown) => console.error(error));
  });
  handle("files.recentFolders", async (limit) => {
    const max = check.integer(limit, "limit", 0, 500);
    const pinned = new Set(state.settings.pinnedFolders.map((p) => p.toLowerCase()));
    return (await state.visits()).slice(0, max).map((v) => ({
      path: v.path,
      name: v.path.split(/[\\/]/).filter(Boolean).at(-1) ?? v.path,
      source: pinned.has(v.path.toLowerCase()) ? ("pinned" as const) : ("visited" as const),
      score: v.count,
    }));
  });

  // ── System ────────────────────────────────────────────────────────────────
  handle("system.info", (): AppInfo => ({
    version: app.getVersion(),
    platform: "desktop",
    systemLanguage: app.getLocale(),
    home: app.getPath("home"),
    // Recognising SZPFlow's installed version belongs to the Claude views.
    szpflow: false,
    vscode: files.findVsCode() !== null,
    gitBash: [process.env.ProgramFiles, process.env["ProgramFiles(x86)"], process.env.LOCALAPPDATA && `${process.env.LOCALAPPDATA}\\Programs`].some(
      (root) => !!root && files.fileExists(`${root}\\Git\\bin\\bash.exe`),
    ),
    // "10.0.26300"
    windowsBuild: Number(process.getSystemVersion().split(".")[2]) || null,
    testMode: process.env.SZPSHELL_TEST === "1",
  }));
  on("system.notify", (title, body, target) =>
    context.notify(check.text(title, "title", 200), check.text(body, "body", 1000, 0), check.notifyTarget(target)),
  );
  handle("system.copy", (value) => clipboard.writeText(check.input(value, "text", 5_000_000)));
  handle("system.readClipboard", async () => (await clipboard.readText()).slice(0, check.MAX_INPUT));
  on("system.setTitleBarTheme", (dark) => context.setTitleBarTheme(check.bool(dark, "theme")));
}
