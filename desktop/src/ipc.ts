// Every call of the window arrives here and is checked before anything happens.
import { BrowserWindow, app, clipboard, dialog, ipcMain, shell, type IpcMainEvent, type IpcMainInvokeEvent } from "electron";
import type { AppInfo } from "@szpshell/core/api";
import { ORIGIN } from "./appProtocol";
import { CHANNEL } from "./channels";
import * as files from "./files";
import { gitBranch } from "./gitHead";
import type { ClaudeBridge } from "./claude/bridge";
import type { Home } from "./home";
import type { HostClient } from "./hostClient";
import type { State } from "./state";
import * as check from "./validate";

export interface IpcContext {
  host: HostClient;
  state: State;
  claude: ClaudeBridge;
  home: Home;
  /** Terminals that exist. */
  terminals: Set<string>;
  settingsChanged(): void;
  notify(title: string, body: string, target: { terminalId?: string; sessionId?: string }): void;
  setTitleBarTheme(dark: boolean): void;
}

/** Only the app's own page may call. */
const trusted = (event: IpcMainEvent | IpcMainInvokeEvent) => event.senderFrame?.url.startsWith(`${ORIGIN}/`) === true;

export function registerIpc(context: IpcContext): void {
  const { host, state, terminals, claude, home } = context;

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
    const checked = check.createOptions(options);
    const info = await host.request("create", checked, await claude.prepareShell(checked.profileId));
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
  handle("state.stored", async () => {
    const stored = await state.stored();
    const events = await claude.stored();
    if (events.items > 0) stored.push({ kind: "claude-events", bytes: events.bytes, items: events.items });
    return stored;
  });
  handle("state.clear", async (value) => {
    const kind = check.storedKind(value);
    if (kind === "claude-events") return claude.deleteEvents(null);
    await state.clear(kind);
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

  // ── Claude Code ───────────────────────────────────────────────────────────
  const optionalTime = (value: unknown) => (value === undefined || value === null ? undefined : check.integer(value, "time", 0, Number.MAX_SAFE_INTEGER));
  handle("claude.available", () => claude.available());
  handle("claude.sessions", () => claude.sessions());
  handle("claude.limits", () => claude.limits());
  handle("claude.commandLine", (options) => claude.commandLine(check.sessionOptions(options)));
  handle("claude.start", async (options, cols, rows, paneId) => {
    const info = await claude.startSession(
      check.sessionOptions(options),
      check.size(cols, "cols"),
      check.size(rows, "rows"),
      paneId === undefined || paneId === null ? null : check.text(paneId, "pane id", 100),
    );
    if (info) terminals.add(info.id);
    return info;
  });
  handle("claude.events", (id, from, to) => claude.events_(check.sessionId(id), optionalTime(from), optionalTime(to)));
  handle("claude.git", (id) => claude.git(check.sessionId(id)));
  handle("claude.answerPermission", (id, request, answer) => claude.answerPermission(check.sessionId(id), check.claudeRequestId(request), check.permissionAnswer(answer)));
  // Questions are answered in the terminal (docs/DECISIONS.md).
  handle("claude.answerQuestion", () => false);
  handle("claude.stop", (id) => claude.stop(check.sessionId(id)));
  handle("claude.sendPrompt", (id, value) => claude.sendPrompt(check.sessionId(id), check.input(value, "prompt", check.MAX_SUBMIT)));
  handle("claude.rename", (id, name) => claude.rename(check.sessionId(id), check.text(name, "name", 200, 0)));
  handle("claude.remove", (id) => claude.remove(check.sessionId(id)));
  handle("claude.past", (query, limit) => claude.past(check.text(query, "query", 500, 0), check.integer(limit, "limit", 0, 500)));
  handle("claude.preview", (id) => claude.preview(check.sessionId(id)));
  handle("claude.nightChecks", (folder, mode) => claude.nightChecks(check.driveFolder(folder), check.sessionMode(mode)));
  handle("claude.keepAwake", (on) => claude.keepAwake(check.bool(on, "on")));
  handle("claude.summary", (id) => claude.summary(check.sessionId(id)));
  handle("claude.deleteEvents", (id) => claude.deleteEvents(id === null ? null : check.sessionId(id)));
  handle("claude.openInSzpflow", (folder) => claude.openInSzpflow(check.driveFolder(folder)));
  handle("system.openWindowsSettings", async (value) => {
    const page = check.settingsPage(value);
    await shell.openExternal(page === "power" ? "ms-settings:powersleep" : "ms-settings:windowsupdate");
    return true;
  });

  // ── System ────────────────────────────────────────────────────────────────
  handle("system.info", async (): Promise<AppInfo> => ({
    version: app.getVersion(),
    platform: "desktop",
    systemLanguage: app.getLocale(),
    home: home.home,
    szpflow: await claude.szpflow(),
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
