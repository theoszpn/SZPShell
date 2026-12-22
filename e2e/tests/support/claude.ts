// The Claude Code view of the browser build: reading its helpers and getting to its four views.
import { expect } from "@playwright/test";
import type { Locator, Page } from "@playwright/test";

export interface Session {
  id: string;
  name: string | null;
  folder: string;
  source: string;
  night: boolean;
  terminalId: string | null;
  state: { value: string };
  pending: Array<{ id: string; kind: string; detail: string; toolName: string; answerable: boolean }>;
  subagents: Array<{ id: string; state: string }>;
}

export const sessions = (page: Page): Promise<Session[]> => page.evaluate(() => (window as unknown as { __szpTest: { claudeSessions(): Session[] } }).__szpTest.claudeSessions());

/** Sessions have their name, else their folder's name. */
export const named = async (page: Page, name: string): Promise<Session | undefined> => (await sessions(page)).find((s) => (s.name ?? s.folder.split("\\").pop()) === name);

export async function openClaude(page: Page, mode?: "grid" | "focus" | "dashboard" | "timeline"): Promise<void> {
  if (!(await page.getByTestId("view-claude").isVisible())) await page.getByTestId("rail-claude").click();
  await expect(page.getByTestId("view-claude")).toBeVisible();
  if (!mode) return;
  await page.getByTestId(`claude-mode-${mode}`).click();
  await expect(page.getByTestId(`claude-${mode}`)).toBeVisible();
}

/** Starts a session from the dialog; its story is the one named in the address. */
export async function newSession(page: Page, prompt?: string): Promise<void> {
  await openClaude(page);
  await page.getByTestId("new-session-button").click();
  if (prompt !== undefined) await page.getByTestId("first-prompt").fill(prompt);
  await page.getByTestId("start-session").click();
  await expect(page.getByTestId("new-session")).toHaveCount(0);
}

export const card = (page: Page, id: string): Locator => page.locator(`[data-testid=session-card][data-session="${id}"]`);
