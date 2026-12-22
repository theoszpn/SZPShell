// Browser tests: the app over the simulated computer (app/src/platform/browser).
import AxeBuilder from "@axe-core/playwright";
import { expect } from "@playwright/test";
import type { Page } from "@playwright/test";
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
  const { theme = "light", language = "en", size } = options;
  if (size) await page.setViewportSize(size);
  await page.addInitScript(
    (settings) => {
      document.addEventListener("securitypolicyviolation", (event) => console.error(`CSP violation: ${event.violatedDirective} ${event.blockedURI}`));
      if (localStorage.getItem("szpshell.settings") === null) localStorage.setItem("szpshell.settings", settings);
    },
    JSON.stringify({ theme, language }),
  );
  await page.goto("/?test");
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
