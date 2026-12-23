// Browser tests: the app over the simulated computer (app/src/platform/browser).
import AxeBuilder from "@axe-core/playwright";
import { expect, test as base } from "@playwright/test";
import type { Locator, Page } from "@playwright/test";
import path from "node:path";
import { fileURLToPath } from "node:url";

const here = path.dirname(fileURLToPath(import.meta.url));
export const shots = path.resolve(here, "../../shots");

export type Theme = "light" | "dark";
export type Language = "fr" | "en";
export const THEMES: readonly Theme[] = ["light", "dark"];
export const LANGUAGES: readonly Language[] = ["fr", "en"];

export interface OpenOptions {
  theme?: Theme;
  language?: Language;
  size?: { width: number; height: number };
  /** Extra address parameters, such as "claude=four". */
  query?: string | undefined;
  /** A first start: the welcome is on screen. Otherwise it counts as seen. */
  welcome?: boolean | undefined;
  /**
   * The Sessions view and the title strip exactly as a new user has them: the top hides by itself and
   * the one-time hint under Commands shows. Otherwise both are put away, so that other specs reach
   * the bar without hovering. web.sessions.spec.ts and web.welcome.spec.ts cover the real defaults.
   */
  defaults?: boolean | undefined;
}

/** Console errors, uncaught exceptions, CSP violations and requests to another origin. */
export function collectConsoleErrors(page: Page): string[] {
  const problems: string[] = [];
  page.on("console", (message) => {
    if (message.type() === "error") problems.push(`console: ${message.text()} ${message.location().url}`);
  });
  page.on("pageerror", (error) => problems.push(`uncaught: ${error.message}`));
  page.on("request", (request) => {
    const url = new URL(request.url());
    const own = url.protocol === "data:" || url.protocol === "blob:" || url.hostname === "localhost" || url.hostname === "127.0.0.1";
    if (!own) problems.push(`request to another origin: ${request.url()}`);
  });
  return problems;
}

/**
 * Opens the app in test mode with the theme and language stored before it starts. Stored only when
 * absent, so that a reload keeps what the test changed.
 */
export async function openApp(page: Page, options: OpenOptions = {}): Promise<void> {
  const { theme = "light", language = "en", size, query, welcome = false, defaults = welcome } = options;
  if (size) await page.setViewportSize(size);
  await page.addInitScript(
    ({ settings, plain }) => {
      document.addEventListener("securitypolicyviolation", (event) => console.error(`CSP violation: ${event.violatedDirective} ${event.blockedURI}`));
      if (localStorage.getItem("szpshell.settings") === null) localStorage.setItem("szpshell.settings", settings);
      if (!plain) return;
      if (localStorage.getItem("szpshell.claude-view") === null) localStorage.setItem("szpshell.claude-view", '{"autoHide":false}');
      localStorage.setItem("szpshell.commands-hint", "seen");
    },
    { settings: JSON.stringify(welcome ? { theme, language } : { theme, language, welcomeSeen: true }), plain: !defaults },
  );
  await page.goto(query ? `/?test&${query}` : "/?test");
  await expect(page.locator("html")).toHaveAttribute("data-theme", theme);
  await expect(page.locator("html")).toHaveAttribute("lang", language);
  await page.waitForFunction(() => "__szpTest" in window && document.fonts.status === "loaded");
}

/** Accessibility violations of the page as it stands, one line each. Empty when there is none. */
export async function axeViolations(page: Page): Promise<string[]> {
  // Colours in the middle of a transition give false contrast results.
  await page.waitForFunction(() => !document.getAnimations().some((a) => a.playState === "running" && a.effect?.getTiming().iterations !== Infinity));
  // axe brings its own copy of playwright-core (a newer patch), whose Page type differs in name only.
  const result = await new AxeBuilder({ page: page as unknown as ConstructorParameters<typeof AxeBuilder>[0]["page"] })
    // The terminal is a canvas with xterm's own accessibility tree.
    .exclude(".xterm")
    .analyze();
  return result.violations.map((v) => `${v.id} (${v.impact}): ${v.help} at ${v.nodes.map((n) => n.target.join(" ")).slice(0, 4).join(", ")}`);
}

export const terminalIds = (page: Page): Promise<string[]> => page.evaluate(() => (window as unknown as { __szpTest: { terminalIds(): string[] } }).__szpTest.terminalIds());
export const terminalText = (page: Page, id: string): Promise<string> => page.evaluate((i) => (window as unknown as { __szpTest: { terminalText(id: string): string } }).__szpTest.terminalText(i), id);

// ---------------------------------------------------------------------------------------------
// What the web specs share. A spec that imports `test` from here fails on any console error,
// uncaught exception, CSP violation or request to another origin, without saying so itself.

export const test = base.extend<{ problems: string[] }>({
  problems: [
    async ({ page }, use) => {
      const problems = collectConsoleErrors(page);
      await use(problems);
      expect(problems, "console errors and page errors").toEqual([]);
    },
    { auto: true },
  ],
});

export interface Block {
  id: string;
  command: string;
  state: "running" | "ok" | "failed" | "stopped" | "unknown";
  exitCode: number | null;
  line: number;
}

export interface Snapshot {
  view: string;
  panel: string | null;
  activeId: string | null;
  workspaces: Array<{ id: string; name: string }>;
  terminals: Record<string, { id: string; state: string; cwd: string | null; mode: string; kind: string }>;
}

interface Helpers {
  activeTerminalId(): string | null;
  blocks(id: string): Block[];
  boxText(id: string): string;
  foldedBlocks(id: string): string[];
  state(): Snapshot;
}

/** The app's helpers are read inside the page; `w` is its window. */
type TestWindow = Window & { __szpTest: Helpers };

export const activeId = (page: Page): Promise<string> => page.evaluate(() => (window as unknown as TestWindow).__szpTest.activeTerminalId() ?? "");
export const appState = (page: Page): Promise<Snapshot> => page.evaluate(() => (window as unknown as TestWindow).__szpTest.state());
export const blocks = async (page: Page, id?: string): Promise<Block[]> => {
  const terminal = id ?? (await activeId(page));
  return page.evaluate((i) => (window as unknown as TestWindow).__szpTest.blocks(i), terminal);
};
export const boxText = async (page: Page): Promise<string> => {
  const terminal = await activeId(page);
  return page.evaluate((i) => (window as unknown as TestWindow).__szpTest.boxText(i), terminal);
};
export const folded = async (page: Page): Promise<string[]> => {
  const terminal = await activeId(page);
  return page.evaluate((i) => (window as unknown as TestWindow).__szpTest.foldedBlocks(i), terminal);
};
export const text = async (page: Page): Promise<string> => terminalText(page, await activeId(page));
export const terminalState = async (page: Page): Promise<string> => (await appState(page)).terminals[await activeId(page)]?.state ?? "";

export const activePane = (page: Page): Locator => page.locator("[data-testid=pane][data-active]");
export const box = (page: Page): Locator => activePane(page).getByTestId("input-box");
export const screen = (page: Page): Locator => activePane(page).getByTestId("terminal-screen");
/** The element xterm reads the keyboard from: focusing it is what a click in the terminal does. */
export const focusTerminal = (page: Page): Promise<void> => activePane(page).locator(".xterm-helper-textarea").focus();

/** A header action: they show, and take clicks, once the header is hovered or focused. */
export async function headerClick(pane: Locator, action: string): Promise<void> {
  await pane.getByTestId("pane-header").hover();
  await pane.getByTestId(action).click();
}

/** Opens one terminal of a simulated shell and waits for its prompt. */
export async function newTerminal(page: Page, profile = "powershell"): Promise<void> {
  const before = await page.getByTestId("pane").count();
  if (profile === "powershell") {
    await page.getByTestId(before === 0 ? "start-new" : "new-terminal").click();
  } else {
    await page.getByTestId("new-menu").click();
    await page.getByTestId(`new-profile-${profile}`).click();
  }
  await expect(page.getByTestId("pane")).toHaveCount(before + 1);
  await expect(box(page)).toBeVisible();
}

/** Submits from the box and, unless told not to, waits for that command's block to be over. */
export async function run(page: Page, command: string, options: { wait?: boolean } = {}): Promise<void> {
  const previous = (await blocks(page)).at(-1)?.id;
  await box(page).fill(command);
  await box(page).press("Enter");
  if (options.wait === false) return;
  await expect
    .poll(async () => {
      const last = (await blocks(page)).at(-1);
      return last !== undefined && last.id !== previous && last.state !== "running";
    }, { message: `"${command}" ends` })
    .toBe(true);
  await expect(box(page)).toBeVisible();
}

/** Accessibility violations of serious or critical impact only (SPEC 14.5 and the release bar). */
export async function axeSerious(page: Page): Promise<string[]> {
  return (await axeViolations(page)).filter((line) => /\((serious|critical)\)/.test(line));
}

/**
 * The middle of the first character of `needle` on the terminal. The terminal is a canvas, so the
 * cell size is read from the field xterm keeps on its cursor. Only for a buffer that has not
 * scrolled yet (run "clear" first).
 */
export async function cellPoint(page: Page, needle: string, from: "first" | "last" = "last"): Promise<{ x: number; y: number }> {
  await expect.poll(() => text(page)).toContain(needle);
  const lines = (await text(page)).split("\n");
  const holds = (line: string) => line.includes(needle);
  const row = from === "first" ? lines.findIndex(holds) : lines.length - 1 - [...lines].reverse().findIndex(holds);
  const column = lines[row]!.indexOf(needle);
  const cell = await activePane(page)
    .locator(".xterm-helper-textarea")
    .evaluate((element) => ({ width: parseFloat((element as HTMLElement).style.width), height: parseFloat((element as HTMLElement).style.height) }));
  expect(cell.width, "cell width").toBeGreaterThan(0);
  const area = (await activePane(page).locator(".xterm-screen").boundingBox())!;
  return { x: area.x + (column + 0.5) * cell.width, y: area.y + (row + 0.5) * cell.height };
}
