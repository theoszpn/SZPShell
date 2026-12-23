// SZPShell desktop shell: the interface over app://, with context isolation, a sandboxed
// renderer, no node integration, and every renderer request outside the bundle refused.
// Security setup adapted from SZPFlow (MIT).
import { BrowserWindow, Menu, Notification, app, nativeTheme, powerMonitor, powerSaveBlocker, session } from "electron";
import path from "node:path";
import { ORIGIN, registerScheme, serveApp } from "./appProtocol";
import { CHANNEL } from "./channels";
import { ClaudeBridge } from "./claude/bridge";
import { Closing } from "./closing";
import { resolveHome } from "./home";
import { Folders } from "./folders";
import { HostClient } from "./hostClient";
import type { HostConfig } from "./hostProtocol";
import { registerIpc } from "./ipc";
import { copyEarlierData } from "./migrate";
import { MAC } from "./os";
import { Projects } from "./projects/store";
import { State } from "./state";
import { Storage } from "./storage";
import { loginPath, mergePath, USUAL_FOLDERS } from "./system/loginPath";
import { QuickShortcut } from "./system/quick";

const root = path.join(__dirname, "..");
const resources = app.isPackaged ? process.resourcesPath : root;
const APP_ROOT = app.isPackaged ? path.join(process.resourcesPath, "app") : path.join(root, "..", "app", "dist");
const ICON = path.join(root, "icons", "icon.png");

// Tests point the app at a throw-away data folder so they never touch real user data.
const dataOverride = process.env.SZPSHELL_USER_DATA;
if (dataOverride && path.isAbsolute(dataOverride)) app.setPath("userData", dataOverride);

// Requests the page tried to make outside its own bundle. Always refused; kept so that the
// end-to-end tests can assert that there were none.
const externalRequests: string[] = [];
(globalThis as Record<string, unknown>).__szpExternalRequests = externalRequests;

registerScheme();

const TITLE_BAR = {
  light: { color: "#f5f5f7", symbolColor: "#1d1d1f" },
  dark: { color: "#1c1c1e", symbolColor: "#f5f5f7" },
};
let dark = false;
let window: BrowserWindow | null = null;
const notifications = new Set<Notification>();

function show(): void {
  if (!window) return;
  if (window.isMinimized()) window.restore();
  window.show();
  window.focus();
}

function createWindow(closing: Closing): BrowserWindow {
  const colors = TITLE_BAR[dark ? "dark" : "light"];
  const created = new BrowserWindow({
    width: 1440,
    height: 900,
    minWidth: 1000,
    minHeight: 600,
    show: false,
    title: "SZPShell",
    icon: ICON,
    // macOS keeps its traffic lights, centred in the 36 px strip; Windows draws its buttons over it.
    ...(MAC
      ? { titleBarStyle: "hiddenInset" as const, trafficLightPosition: { x: 12, y: 11 } }
      : { titleBarStyle: "hidden" as const, titleBarOverlay: { ...colors, height: 36 } }),
    backgroundColor: colors.color,
    webPreferences: {
      preload: path.join(__dirname, "preload.cjs"),
      contextIsolation: true,
      nodeIntegration: false,
      sandbox: true,
      webviewTag: false,
      // Terminals behind other windows keep drawing, or flow control would stall their programs.
      backgroundThrottling: false,
    },
  });
  created.once("ready-to-show", () => created.show());
  created.webContents.setWindowOpenHandler(() => ({ action: "deny" }));
  for (const event of ["will-navigate", "will-redirect"] as const) {
    created.webContents.on(event as "will-navigate", (details, target) => {
      if (!target.startsWith(`${ORIGIN}/`)) details.preventDefault();
    });
  }
  closing.watch(created);
  created.on("closed", () => {
    window = null;
  });
  void created.loadURL(`${ORIGIN}/index.html`).catch(() => created.show());
  return created;
}

/** Cmd+C, V, X, A and Q only work in Electron on macOS through a menu that has them. */
const MAC_MENU: Electron.MenuItemConstructorOptions[] = [{ role: "appMenu" }, { role: "editMenu" }, { role: "windowMenu" }];

async function start(): Promise<void> {
  // Asked in the background, so that the window is not kept waiting. Whatever starts a program waits
  // for this same answer (see registerIpc), and the host is then told.
  let pathFound: Promise<void> = Promise.resolve();
  if (MAC) {
    const own = process.env.PATH ?? "";
    pathFound = loginPath(process.env.SHELL).then((found) => {
      process.env.PATH = mergePath(found, `${own}:${USUAL_FOLDERS}`);
    });
    // Nor has it a language: without one, programs take "é" for two characters.
    const { LANG, LC_ALL, LC_CTYPE } = process.env;
    if (!LANG && !LC_ALL && !LC_CTYPE) process.env.LANG = app.getLocale().startsWith("fr") ? "fr_FR.UTF-8" : "en_US.UTF-8";
  }
  // Before anything reads the data folder: the first builds kept it elsewhere.
  if (app.isPackaged && !dataOverride && !MAC) {
    const earlier = path.join(app.getPath("appData"), "@szpshell", "desktop");
    const copied = await copyEarlierData(earlier, app.getPath("userData")).catch((error: unknown) => console.error("earlier data:", error));
    if (copied?.failed.length) console.error("earlier data, not copied:", copied.failed.join(", "));
  }
  const storage = new Storage(app.getPath("userData"));
  await storage.removeStaleTemporaryFiles();
  const state = new State(storage);
  await state.load();
  const terminals = new Set<string>();
  const home = resolveHome(process.env, app.getPath("home"));

  const isDark = () => (state.settings.theme === "system" ? nativeTheme.shouldUseDarkColors : state.settings.theme === "dark");
  dark = isDark();
  const config = (): HostConfig => {
    const s = state.settings;
    const light = s.terminalFollowsTheme && !dark;
    return {
      // macOS: through the asar, or node-pty would look for its helper in "app.asar.unpacked.unpacked".
      nativeDir: app.isPackaged ? path.join(resources, MAC ? "app.asar" : "app.asar.unpacked") : path.join(root, ".."),
      integrationDir: path.join(resources, "integration"),
      home: home.home,
      startFolder: s.startFolder,
      scrollback: s.scrollback,
      defaultMode: s.defaultMode,
      notifications: s.notifications,
      foreground: light ? "#1d1d1f" : "#e5e5e7",
      background: light ? "#ffffff" : "#0c0c0d",
      french: s.language === "system" ? app.getLocale().startsWith("fr") : s.language === "fr",
      // A host started before the login shell answered has the short PATH until this reaches it.
      ...(MAC ? { path: process.env.PATH ?? "" } : {}),
    };
  };
  const send = (channel: string, value: unknown) => {
    if (window && !window.isDestroyed()) window.webContents.send(channel, value);
  };
  const host: HostClient = new HostClient(
    config,
    () => {
      terminals.clear();
      claude.hostGone();
      window?.webContents.send(CHANNEL.hostGone);
    },
    (message) => {
      if (message.type === "terminal") claude.terminalChanged(message.info);
      else claude.terminalClosed(message.id);
    },
  );
  const claude = new ClaudeBridge({
    userData: app.getPath("userData"),
    home,
    settings: () => state.settings,
    saveSettings: (patch) => state.saveSettings(patch),
    createTerminal: (options, extra) => host.request("create", options, extra),
    write: (id, data) => host.send("write", id, data),
    setClaudeSession: (id, sessionId) => host.send("setClaudeSession", id, sessionId),
    emit: {
      session: (value) => send(CHANNEL.claudeSession, value),
      event: (value) => send(CHANNEL.claudeEvent, value),
      limits: (value) => send(CHANNEL.claudeLimits, value),
    },
    power: {
      onBattery: () => powerMonitor.isOnBatteryPower(),
      start: () => powerSaveBlocker.start("prevent-app-suspension"),
      stop: (id) => powerSaveBlocker.stop(id),
    },
  });
  // Without the bridge the terminals still work; only the Claude views have less to show.
  await claude.start().catch((error: unknown) => console.error("bridge:", error));
  const closing = new Closing(host, ICON, show, claude);
  const applyTheme = () => {
    nativeTheme.themeSource = state.settings.theme;
  };
  applyTheme();
  const test = process.env.SZPSHELL_TEST === "1";
  const projects: Projects = new Projects(storage, () => folders.changed());
  const folders: Folders = new Folders({
    storage,
    home: home.home,
    userData: app.getPath("userData"),
    settings: () => state.settings,
    visits: () => state.visits(),
    projects: async () => (await projects.list()).map((p) => p.path),
    test,
  });
  folders.start();
  const quick = new QuickShortcut(() => {
    if (!window) return;
    // Pressed on the window itself it puts it away; from anywhere else it brings it forward.
    if (window.isVisible() && window.isFocused()) window.hide();
    else show();
    window.webContents.send(CHANNEL.quickTerminal);
  });
  let roots = state.settings.indexedRoots.join("|");

  // Before any handler that waits for it, so that the host knows the PATH before it is asked for a terminal.
  const ready = pathFound.then(() => host.configChanged());

  registerIpc({
    ready,
    folders,
    projects,
    quick,
    host,
    state,
    claude,
    home,
    terminals,
    settingsChanged: () => {
      applyTheme();
      host.configChanged();
      folders.changed();
      const now = state.settings.indexedRoots.join("|");
      if (now !== roots) folders.refresh();
      roots = now;
    },
    notify: (title, body, target) => {
      if (!Notification.isSupported()) return;
      const notification = new Notification({ title, body });
      notifications.add(notification);
      notification.on("click", () => {
        show();
        window?.webContents.send(CHANNEL.notificationClick, target);
      });
      notification.on("close", () => notifications.delete(notification));
      notification.show();
    },
    setTitleBarTheme: (value) => {
      dark = value;
      const colors = TITLE_BAR[value ? "dark" : "light"];
      if (!MAC) window?.setTitleBarOverlay({ ...colors, height: 36 });
      window?.setBackgroundColor(colors.color);
      host.configChanged();
    },
  });

  Menu.setApplicationMenu(MAC ? Menu.buildFromTemplate(MAC_MENU) : null);
  serveApp(APP_ROOT);
  session.defaultSession.webRequest.onBeforeRequest((details, callback) => {
    if (/^(app|devtools|blob|data):/.test(details.url)) return callback({});
    externalRequests.push(details.url);
    callback({ cancel: true });
  });
  session.defaultSession.setPermissionRequestHandler((_contents, _permission, callback) => callback(false));
  window = createWindow(closing);

  // Pending saves and the terminals are finished before the app quits.
  let readyToQuit = false;
  let quitting = false;
  const finish = async () => {
    if (quitting) return;
    quitting = true;
    await new Promise((resolve) => setTimeout(resolve, 300));
    folders.stop();
    quick.stop();
    await claude.shutdown().catch((error: unknown) => console.error("bridge:", error));
    await storage.settled();
    await host.stop();
    readyToQuit = true;
    app.quit();
  };
  app.on("window-all-closed", () => void finish());
  // The window hidden to the menu bar ("keep running") comes back from the Dock.
  if (MAC) app.on("activate", show);
  app.on("before-quit", (event) => {
    if (readyToQuit) return;
    event.preventDefault();
    // Closing the window goes through the question about running commands.
    if (window) window.close();
    else void finish();
  });
}

// Windows remembers one taskbar and notification icon per application id. Development and test
// runs happen under electron.exe (the atom icon): they must never share the installed app's id,
// or Windows shows the atom for the real app too. The id of the packaged app equals `build.appId`,
// which the installer writes on the Start-menu shortcut.
app.setAppUserModelId(app.isPackaged ? "fr.szp.szpshell" : "fr.szp.szpshell.dev");
if (!app.requestSingleInstanceLock()) app.quit();
else {
  app.on("second-instance", show);
  void app.whenReady().then(start);
}
