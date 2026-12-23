// The REAL Claude Code through the packaged app (SPEC 14.4). Run by hand only, with
// `npm run e2e:claude`; never part of verify. It uses the owner's plan: at most 3 very short sessions
// with the cheapest model, in .tmp/claude-check/. SZPShell's own data stays in a throw-away folder;
// Claude Code itself keeps its own home, where only its normal session records may change.
import { _electron as electron, expect, test } from "@playwright/test";
import type { ElectronApplication, Page } from "@playwright/test";
import { createHash } from "node:crypto";
import { existsSync, mkdirSync, mkdtempSync, readFileSync } from "node:fs";
import os from "node:os";
import path from "node:path";
import { executable, projectRoot } from "./support/desktop";

test.describe.configure({ mode: "serial" });

/** The owner's files that SZPShell must never change. Only their hashes are kept, never their text. */
const GUARDED = [path.join(os.homedir(), ".claude", "settings.json"), path.join(os.homedir(), ".claude", "settings.local.json")];
const hashes = () => GUARDED.map((file) => (existsSync(file) ? createHash("sha256").update(readFileSync(file)).digest("hex") : "absent"));

let app: ElectronApplication;
let page: Page;
let folder = "";
let before: string[] = [];

test.beforeAll(async () => {
  before = hashes();
  const base = path.join(projectRoot, ".tmp", "claude-check");
  mkdirSync(base, { recursive: true });
  folder = mkdtempSync(path.join(base, "run-"));
  const userData = path.join(folder, "user-data");
  mkdirSync(userData);
  // A parent Claude Code session must not be inherited, and no test override: this is the real program.
  const env = Object.fromEntries(Object.entries(process.env).filter(([key, value]) => value !== undefined && !/^(CLAUDE_CODE_|CLAUDECODE$|ELECTRON_|NODE_OPTIONS$|SZP|FAKE_CLAUDE_)/i.test(key))) as Record<string, string>;
  app = await electron.launch({ executablePath: executable, env: { ...env, SZPSHELL_USER_DATA: userData } });
  page = await app.firstWindow();
  await page.waitForFunction(() => "szpshell" in window);
  await page.evaluate((start) => (window as unknown as { szpshell: { state: { saveSettings(p: object): Promise<unknown> } } }).szpshell.state.saveSettings({ startFolder: start, language: "en", notifications: false, welcomeSeen: true }), folder);
  // The bar of the Claude page stays on screen: this check is about Claude Code, not about the window.
  await page.evaluate(() => localStorage.setItem("szpshell.claude-view", '{"autoHide":false}'));
  await page.reload();
  await page.getByTestId("start-screen").waitFor();
});

test.afterAll(async () => {
  if (!app) return;
  const child = app.process();
  // Ends only the terminals of this app.
  await page
    .evaluate(async () => {
      const api = (window as unknown as { szpshell: { claude: { sessions(): Promise<Array<{ terminalId: string | null }>> }; terminals: { close(id: string, force: boolean): Promise<boolean> } } }).szpshell;
      for (const session of await api.claude.sessions()) if (session.terminalId) await api.terminals.close(session.terminalId, true);
    })
    .catch(() => undefined);
  if (child.exitCode === null) await app.close();
  expect(hashes(), "the owner's Claude settings are unchanged").toEqual(before);
});

interface Session {
  id: string;
  folder: string;
  terminalId: string | null;
  state: { value: string };
  model: unknown;
  context: unknown;
  pending: unknown[];
}
/** Only the sessions of this run's folder: the owner's other sessions are none of the test's business. */
const mine = (): Promise<Session[]> =>
  page.evaluate(async (start) => (await (window as unknown as { szpshell: { claude: { sessions(): Promise<Session[]> } } }).szpshell.claude.sessions()).filter((s) => s.folder === start && s.terminalId !== null), folder);
const events = (id: string) => page.evaluate((i) => (window as unknown as { szpshell: { claude: { events(i: string): Promise<Array<{ type: string; details: Record<string, unknown> }>> } } }).szpshell.claude.events(i), id);

test("one very short session: events arrive, the status line works, a permission is answered from the card", async () => {
  test.setTimeout(240_000);
  await page.getByTestId("rail-claude").click();
  await page.getByTestId("new-session-button").click();
  const dialog = page.getByTestId("new-session");
  await dialog.getByLabel("Model", { exact: true }).selectOption("haiku");
  // A harmless command that still needs permission in Manual mode: it creates one file in the test folder.
  await page.getByTestId("first-prompt").fill('Run exactly this shell command, once, then reply "done": node -e "require(\'fs\').writeFileSync(\'ok.txt\',\'ok\')"');
  await expect(page.getByTestId("command-line")).toContainText("--model haiku");
  await page.getByTestId("start-session").click();
  await expect.poll(async () => (await mine()).length, { timeout: 30_000 }).toBe(1);
  const id = (await mine())[0]!.id;
  // A folder never seen asks to be trusted, in the terminal, before anything else.
  await page.getByTestId("claude-mode-sessions").click();
  const screen = async () => page.evaluate(async (i) => (await (window as unknown as { szpshell: { terminals: { attach(i: string): Promise<{ screen: string } | null> } } }).szpshell.terminals.attach(i))?.screen ?? "", (await mine())[0]!.terminalId!);
  await expect.poll(async () => /trust/i.test(await screen()) || (await events(id)).some((e) => e.type === "prompt"), { timeout: 60_000 }).toBe(true);
  if (!(await events(id)).some((e) => e.type === "prompt")) {
    await page.locator("[data-testid=claude-sessions] .xterm-helper-textarea").focus();
    await page.keyboard.press("Enter");
  }
  await page.getByTestId("claude-mode-dashboard").click();
  await expect(page.getByTestId("allow").first()).toBeVisible({ timeout: 90_000 });
  await expect(page.getByTestId("request-detail").first()).toContainText("writeFileSync");
  expect(existsSync(path.join(folder, "ok.txt")), "nothing ran before the answer").toBe(false);
  await page.getByTestId("allow").first().click();
  await expect.poll(() => existsSync(path.join(folder, "ok.txt")), { timeout: 60_000 }).toBe(true);
  await expect.poll(async () => (await mine())[0]?.state.value, { timeout: 90_000 }).toBe("done");
  const types = (await events(id)).map((e) => e.type);
  for (const type of ["session-start", "prompt", "tool", "permission-answered", "stop"]) expect(types).toContain(type);
  const session = (await mine())[0]!;
  expect(session.model, "the status line gave the model").toBeTruthy();
  expect(session.context, "the status line gave the context").toBeTruthy();
});
