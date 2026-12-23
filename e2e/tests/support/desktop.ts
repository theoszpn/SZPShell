// Starts the PACKAGED app (what users get) with throw-away user data and an invented home folder
// under .tmp/, so that a test never reads or writes the user's settings, history or ~/.claude.
// `claude` resolves to the fake: every folder that holds a real one is taken off PATH.
import { _electron as electron, expect } from "@playwright/test";
import type { ElectronApplication, Page } from "@playwright/test";
import { spawnSync } from "node:child_process";
import type { ChildProcess } from "node:child_process";
import { existsSync, mkdirSync, mkdtempSync, writeFileSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const here = path.dirname(fileURLToPath(import.meta.url));
export const projectRoot = path.resolve(here, "../../..");
export const mac = process.platform === "darwin";
/** The unpacked app of this system and, on a Mac, of this processor. */
const unpacked = mac ? `desktop/release/${process.arch === "arm64" ? "mac-arm64" : "mac"}/SZPShell.app/Contents/MacOS/SZPShell` : "desktop/release/win-unpacked/SZPShell.exe";
export const executable = process.env["SZPSHELL_EXE"] || path.join(projectRoot, unpacked);
export const fakeClaude = path.join(projectRoot, "e2e/fixtures/fake-claude/fake-claude.mjs");

/** A new folder under .tmp/e2e for one test. */
export function newTestFolder(prefix = "run-"): string {
  const base = path.join(projectRoot, ".tmp/e2e");
  mkdirSync(base, { recursive: true });
  return mkdtempSync(path.join(base, prefix));
}

export interface LaunchOptions {
  /** Reuse the data of an earlier launch, to test what survives a restart. */
  userData?: string;
  /** Extra variables, such as FAKE_CLAUDE_SCENARIO. Terminals inherit them. */
  env?: Record<string, string>;
  /** A first start: the welcome is left on screen. Otherwise it counts as seen. */
  welcome?: boolean;
  /**
   * The Sessions view and the title strip exactly as a new user has them (the top hides by itself,
   * the hint under Commands shows). Otherwise both are put away, as for the web specs.
   * desktop.sessions.spec.ts covers the real behaviour.
   */
  defaults?: boolean;
  /** Nothing is stored before the test: what an earlier launch of the same data left is what shows. */
  asStored?: boolean;
}

export interface App {
  app: ElectronApplication;
  page: Page;
  userData: string;
  home: string;
  /** Where new terminals start: an invented folder, with a space and an accent. */
  startFolder: string;
  /** Console errors and uncaught exceptions since the window was found. */
  problems: string[];
  /** Ends this app, and only this one. */
  close: () => Promise<void>;
}

const HOLDS_CLAUDE = mac ? ["claude"] : ["claude.exe", "claude.cmd", "claude.bat", "claude.ps1"];

/** `claude` on the test PATH: the fake, started with the Node that runs the tests. */
function claudeShim(folder: string): string {
  const bin = path.join(folder, "bin");
  mkdirSync(bin, { recursive: true });
  writeFileSync(path.join(bin, "claude.cmd"), `@echo off\r\n"${process.execPath}" "${fakeClaude}" %*\r\n`);
  const slash = (file: string) => file.replaceAll("\\", "/");
  writeFileSync(path.join(bin, "claude"), `#!/bin/sh\nexec "${slash(process.execPath)}" "${slash(fakeClaude)}" "$@"\n`, { mode: 0o755 });
  return bin;
}

function environment(folder: string, userData: string, home: string, extra: Record<string, string>): Record<string, string> {
  const env: Record<string, string> = {};
  for (const [key, value] of Object.entries(process.env)) {
    if (value === undefined || /^(CLAUDE_CODE_|CLAUDECODE$|ELECTRON_|NODE_OPTIONS$|SZP_|SZPSHELL_|FAKE_CLAUDE_)/i.test(key)) continue;
    env[key] = value;
  }
  if (mac) delete env["ZDOTDIR"];
  const pathKey = Object.keys(env).find((key) => key.toUpperCase() === "PATH") ?? "Path";
  const folders = (env[pathKey] ?? "").split(path.delimiter).filter((entry) => entry && !HOLDS_CLAUDE.some((name) => existsSync(path.join(entry, name))));
  const bin = claudeShim(folder);
  env[pathKey] = [bin, ...folders].join(path.delimiter);
  const roaming = path.join(home, "AppData", "Roaming");
  const local = path.join(home, "AppData", "Local");
  for (const needed of [roaming, path.join(local, "Temp")]) mkdirSync(needed, { recursive: true });
  return {
    ...env,
    SZPSHELL_USER_DATA: userData,
    SZPSHELL_TEST: "1",
    // In test mode the app starts only this program as Claude Code.
    SZPSHELL_CLAUDE_BIN: path.join(bin, mac ? "claude" : "claude.cmd"),
    SZPSHELL_HOME: home,
    USERPROFILE: home,
    HOME: home,
    APPDATA: roaming,
    LOCALAPPDATA: local,
    CLAUDE_CONFIG_DIR: path.join(home, ".claude"),
    FAKE_CLAUDE_CONFIG_DIR: path.join(home, ".claude"),
    // macOS: the runner's own shell setup must not point anywhere else.
    ...(mac ? { SHELL: "/bin/zsh" } : {}),
    ...extra,
  };
}

export async function launchApp(options: LaunchOptions = {}): Promise<App> {
  expect(existsSync(executable), `packaged app missing: run "npm run pack" first (${executable})`).toBe(true);
  const folder = newTestFolder();
  const userData = options.userData ?? path.join(folder, "user-data");
  const home = path.join(folder, "home");
  mkdirSync(userData, { recursive: true });
  const app = await electron.launch({ executablePath: executable, env: environment(folder, userData, home, options.env ?? {}) });
  // SZP_TRACE (set on CI): a Playwright trace of every launch, kept beside the results.
  const trace = process.env["SZP_TRACE"] ? path.join(projectRoot, "e2e/test-results/traces", `${path.basename(folder)}.zip`) : null;
  if (trace) await app.context().tracing.start({ screenshots: true, snapshots: true });
  // Taken now: it cannot be asked for once the app is gone.
  const child = app.process();
  const page = await app.firstWindow();
  const problems: string[] = [];
  page.on("console", (message) => {
    if (message.type() === "error") problems.push(`console: ${message.text()}`);
  });
  page.on("pageerror", (error) => problems.push(`uncaught: ${error.message}`));
  await page.waitForLoadState("domcontentloaded");
  // Without this, shells start in the real home folder: the app asks Windows for it, not USERPROFILE.
  const startFolder = path.join(home, "projet été");
  mkdirSync(startFolder, { recursive: true });
  await page.waitForFunction(() => "szpshell" in window);
  if (!options.asStored) {
    const settings = { startFolder, language: "en", ...(options.welcome ? {} : { welcomeSeen: true }) };
    await page.evaluate(
      async ({ settings, plain }) => {
        await (window as unknown as { szpshell: { state: { saveSettings(p: object): Promise<unknown> } } }).szpshell.state.saveSettings(settings);
        if (!plain) return;
        if (localStorage.getItem("szpshell.claude-view") === null) localStorage.setItem("szpshell.claude-view", '{"autoHide":false}');
        localStorage.setItem("szpshell.commands-hint", "seen");
      },
      { settings, plain: !(options.defaults ?? options.welcome) },
    );
    // The window read the settings before they were saved: read them again.
    await page.reload();
  }
  await page.getByTestId(options.welcome ? "welcome" : "start-screen").waitFor();
  const close = async () => {
    if (trace && child.exitCode === null) await app.context().tracing.stop({ path: trace }).catch(() => undefined);
    await closeApp(app, child, page);
  };
  return { app, page, userData, home, startFolder, problems, close };
}

/** Closes like the user would, confirming the question about running commands. */
async function closeApp(app: ElectronApplication, process_: ChildProcess, page: Page): Promise<void> {
  // Already gone, by its own exit or by a signal.
  if (process_.exitCode !== null || process_.signalCode !== null) return;
  // End this app's own terminals first, so that no "commands are still running" question stays.
  await page
    .evaluate(async () => {
      const w = window as unknown as { __szpTest?: { terminalIds(): string[] }; szpshell: { terminals: { close(id: string, force: boolean): Promise<boolean> } } };
      for (const id of w.__szpTest?.terminalIds() ?? []) await w.szpshell.terminals.close(id, true);
    })
    .catch(() => undefined);
  const closed = app.waitForEvent("close", { timeout: 15_000 }).then(
    () => true,
    () => false,
  );
  void app.evaluate(({ app: electronApp }) => electronApp.quit()).catch(() => undefined);
  const confirm = page.getByTestId("dialog-confirm");
  await Promise.race([closed, confirm.click({ timeout: 10_000 }).catch(() => undefined)]);
  if (await closed) return;
  // Still there: end the process tree this test started, by its own id.
  if (process_.pid === undefined) return;
  // On macOS the shells end with the app: their terminals close.
  if (mac) process_.kill("SIGKILL");
  else spawnSync("taskkill", ["/pid", String(process_.pid), "/T", "/F"], { stdio: "ignore" });
}

/** Requests the page tried to make outside its own bundle; the shell refuses and records them. */
export function externalRequests(app: ElectronApplication): Promise<string[]> {
  return app.evaluate(() => (globalThis as unknown as { __szpExternalRequests: string[] }).__szpExternalRequests);
}

export function shot(page: Page, name: string): Promise<Buffer> {
  return page.screenshot({ path: path.join(projectRoot, "e2e/shots", `${name}.png`) });
}
