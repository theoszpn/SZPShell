// Every call of the window arrives here and is checked before anything happens.
import { BrowserWindow, app, clipboard, dialog, ipcMain, shell, type IpcMainEvent, type IpcMainInvokeEvent } from "electron";
import type { AppInfo } from "@szpshell/core/api";
import { capabilities } from "@szpshell/core/os";
import { MAC, OS } from "./os";
import { ORIGIN } from "./appProtocol";
import { CHANNEL } from "./channels";
import * as files from "./files";
import type { Folders } from "./folders";
import { createFolder, gitBranches, npmScripts } from "./folders/info";
import { endCommandTree, endPortUser, portUser, probe } from "./projects/processes";
import type { Projects } from "./projects/store";
import * as own from "./system/files";
import type { QuickShortcut } from "./system/quick";
import { sshLaunch } from "./system/ssh";
import { gitBranch } from "./gitHead";
import type { ClaudeBridge } from "./claude/bridge";
import type { Home } from "./home";
import type { HostClient } from "./hostClient";
import type { CreateExtra } from "./hostProtocol";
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
  folders: Folders;
  projects: Projects;
  quick: QuickShortcut;
  /** Settles once programs can be found (macOS: the login shell has given its PATH). */
  ready: Promise<void>;
  notify(title: string, body: string, target: { terminalId?: string; sessionId?: string }): void;
  setTitleBarTheme(dark: boolean): void;
}

/** Only the app's own page may call. */
const trusted = (event: IpcMainEvent | IpcMainInvokeEvent) => event.senderFrame?.url.startsWith(`${ORIGIN}/`) === true;

export function registerIpc(context: IpcContext): void {
  const { host, state, terminals, claude, home, folders, projects } = context;
  const userData = app.getPath("userData");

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
    await context.ready;
    const checked = check.createOptions(options);
    let extra: CreateExtra;
    if (checked.sshHostId !== undefined) {
      // The machine comes from our own stored list: the window only names it.
      const machine = (await state.sshHosts()).find((h) => h.id === checked.sshHostId);
      if (!machine) throw new Error("unknown-host");
      extra = { ssh: sshLaunch(machine) };
      checked.title ??= machine.name || machine.host;
    } else extra = checked.serial ? {} : await claude.prepareShell(checked.profileId);
    // A terminal that could not be made (its folder is gone) is forgotten by the bridge as well.
    const info = await host.request("create", checked, extra).catch((error: unknown) => {
      if (extra.id) claude.terminalClosed(extra.id);
      throw error;
    });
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
  onTerminal("write", (id, value) => {
    const data = check.input(value, "data");
    claude.keysTyped(id, data);
    host.send("write", id, data);
  });
  onTerminal("paste", (id, value) => {
    const data = check.input(value, "text");
    claude.keysTyped(id, data);
    host.send("paste", id, data);
  });
  handle("terminals.serialRelease", (value, release) => {
    const id = known(value);
    return id ? host.request("serialRelease", id, check.bool(release, "release")) : false;
  });
  onTerminal("resize", (id, cols, rows) => host.send("resize", id, check.size(cols, "cols"), check.size(rows, "rows")));
  onTerminal("ack", (id, chars) => host.send("ack", id, check.integer(chars, "count", 0, 100_000_000)));
  onTerminal("setMode", (id, mode) => host.send("setMode", id, check.mode(mode)));
  onTerminal("setNotifications", (id, value) => host.send("setNotifications", id, check.bool(value, "value")));
  onTerminal("rename", (id, title) => host.send("rename", id, check.text(title, "title", 200)));
  onTerminal("clear", (id) => host.send("clear", id));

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
    const images = await own.imagesSize(userData);
    if (images.items > 0) stored.push({ kind: "images", ...images });
    return stored;
  });
  handle("state.clear", async (value) => {
    const kind = check.storedKind(value);
    if (kind === "claude-events") return claude.deleteEvents(null);
    if (kind === "images") return own.clearImages(userData);
    await state.clear(kind);
    if (kind === "projects") projects.reset();
    if (kind === "folders") folders.refresh();
    context.settingsChanged();
  });

  handle("state.exportCommands", async () => own.exportCommands(await state.commands()));
  handle("state.importCommands", () => own.importCommands());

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
    state
      .visited(check.localPath(value))
      .then(() => folders.changed())
      .catch((error: unknown) => console.error(error));
  });
  handle("files.findFolders", (query, limit) => folders.find(check.text(query, "query", 200, 0), check.integer(limit, "limit", 0, 200)));
  handle("files.createFolder", async (parent, name) => {
    const made = await createFolder(check.driveFolder(parent), check.fileName(name));
    if (made) folders.refresh();
    return made;
  });
  handle("files.gitBranches", (value) => gitBranches(check.localPath(value)));
  handle("files.npmScripts", (value) => npmScripts(check.localPath(value)));
  handle("files.saveImage", (name, data) => {
    check.text(name, "name", 1000, 0);
    if (!(data instanceof ArrayBuffer || ArrayBuffer.isView(data)) || data.byteLength > own.MAX_IMAGE) return null;
    const bytes = ArrayBuffer.isView(data) ? new Uint8Array(data.buffer, data.byteOffset, data.byteLength).slice().buffer : data;
    return own.saveImage(userData, bytes as ArrayBuffer);
  });
  handle("files.saveText", (name, value) => own.saveText(check.fileName(name), check.input(value, "text", 20_000_000)));

  // ── Projects ──────────────────────────────────────────────────────────────
  handle("projects.list", () => projects.list());
  handle("projects.add", (value) => projects.add(check.driveFolder(value)));
  handle("projects.refresh", (value) => projects.refresh(check.projectId(value)));
  handle("projects.save", (value) => projects.save(check.project(value)));
  handle("projects.remove", (value) => projects.remove(check.projectId(value)));
  handle("projects.discover", async () => projects.discover(await folders.indexed()));
  handle("projects.portUser", (value) => portUser(check.port(value)));
  handle("projects.probe", (value) => probe(check.httpUrl(value)));
  handle("projects.endTree", async (value) => {
    const id = known(value);
    const shell = id ? await host.request("processes", id) : null;
    return shell ? endCommandTree(shell.pid, shell.attached) : false;
  });
  handle("projects.endPortUser", (port, pid) => {
    // Never one of SZPShell's own processes.
    const ours = [process.pid, ...app.getAppMetrics().map((m) => m.pid)];
    return endPortUser(check.port(port), check.pid(pid), ours);
  });

  // ── Files, continued ──────────────────────────────────────────────────────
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
  handle("claude.available", () => context.ready.then(() => claude.available()));
  handle("claude.sessions", () => context.ready.then(() => claude.sessions()));
  handle("claude.limits", () => claude.limits());
  handle("claude.commandLine", (options) => claude.commandLine(check.sessionOptions(options)));
  handle("claude.start", async (options, cols, rows, paneId) => {
    await context.ready;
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
    if (MAC) return false;
    await shell.openExternal(page === "power" ? "ms-settings:powersleep" : "ms-settings:windowsupdate");
    return true;
  });

  // ── System ────────────────────────────────────────────────────────────────
  handle("system.info", async (): Promise<AppInfo> => ({
    version: app.getVersion(),
    platform: "desktop",
    os: OS,
    capabilities: capabilities(OS),
    systemLanguage: app.getLocale(),
    home: home.home,
    szpflow: await claude.szpflow(),
    vscode: files.findVsCode() !== null,
    gitBash: !MAC && [process.env.ProgramFiles, process.env["ProgramFiles(x86)"], process.env.LOCALAPPDATA && `${process.env.LOCALAPPDATA}\\Programs`].some(
      (root) => !!root && files.fileExists(`${root}\\Git\\bin\\bash.exe`),
    ),
    // "10.0.26300"
    windowsBuild: MAC ? null : Number(process.getSystemVersion().split(".")[2]) || null,
    testMode: process.env.SZPSHELL_TEST === "1",
  }));
  on("system.notify", (title, body, target) =>
    context.notify(check.text(title, "title", 200), check.text(body, "body", 1000, 0), check.notifyTarget(target)),
  );
  handle("system.serialPorts", () => host.request("serialPorts"));
  handle("system.setQuickTerminal", (enabled, chord) => {
    const on = check.bool(enabled, "enabled");
    const keys = check.text(chord, "chord", 40, 0);
    // No global shortcut on macOS yet (capabilities): nothing is registered, nothing is reported.
    return MAC ? { ok: true } : context.quick.set(on, keys);
  });
  handle("system.copy", (value) => clipboard.writeText(check.input(value, "text", 5_000_000)));
  handle("system.readClipboard", async () => (await clipboard.readText()).slice(0, check.MAX_INPUT));
  on("system.setTitleBarTheme", (dark) => context.setTitleBarTheme(check.bool(dark, "theme")));
}
