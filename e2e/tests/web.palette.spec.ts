// The command palette (SPEC 7.5) and the quick terminal.
import { expect } from "@playwright/test";
import type { Page } from "@playwright/test";
import { appState, blocks, box, boxText, newTerminal, openApp, terminalIds, test } from "./support/web";
import { openClaude, sessions } from "./support/claude";

async function open(page: Page): Promise<void> {
  await page.keyboard.press("Control+Shift+P");
  await expect(page.getByTestId("palette-input")).toBeFocused();
}
const first = (page: Page, group: string) => page.locator(`[data-testid=palette-item][data-group=${group}]`).first();
async function start(page: Page, query?: string): Promise<void> {
  await openApp(page, { query });
  await newTerminal(page);
}

test("an action is found and done with Enter", async ({ page }) => {
  await start(page);
  await open(page);
  await page.getByTestId("palette-input").fill("split right");
  await expect(first(page, "action")).toContainText("Split right");
  await page.keyboard.press("Enter");
  await expect(page.getByTestId("palette")).toHaveCount(0);
  await expect(page.getByTestId("pane")).toHaveCount(2);
});

test("Escape closes it and gives the keyboard back to the box", async ({ page }) => {
  await start(page);
  await box(page).click();
  await open(page);
  await page.keyboard.press("Escape");
  await expect(page.getByTestId("palette")).toHaveCount(0);
  await expect(box(page)).toBeFocused();
});

test("a saved command is inserted, not run", async ({ page }) => {
  await start(page);
  await open(page);
  await page.getByTestId("palette-input").fill("see what changed");
  await first(page, "command").click();
  await expect.poll(() => boxText(page)).toBe("git status");
  expect(await blocks(page)).toEqual([]);
});

test("a folder is found and gone to", async ({ page }) => {
  await start(page);
  await open(page);
  await page.getByTestId("palette-input").fill("carnet");
  await first(page, "folder").click();
  await expect.poll(async () => Object.values((await appState(page)).terminals)[0]?.cwd).toBe("C:\\Projets\\carnet");
});

test("a Claude session and a project are found", async ({ page }) => {
  await openApp(page, { query: "claude=four" });
  await openClaude(page);
  await expect.poll(async () => (await sessions(page)).length).toBe(5);
  await page.getByTestId("rail-projects").click();
  await page.getByTestId("add-project").click();
  await expect(page.getByTestId("project-card")).toHaveCount(1);
  await open(page);
  await page.getByTestId("palette-input").fill("station-api");
  await expect(first(page, "session")).toContainText("station-api");
  await page.getByTestId("palette-input").fill("carnet");
  await expect(first(page, "project")).toContainText("carnet");
});

test("accents are not needed, and nothing found is said", async ({ page }) => {
  await openApp(page, { language: "fr" });
  await newTerminal(page);
  await open(page);
  await page.getByTestId("palette-input").fill("reglages");
  await expect(first(page, "action")).toContainText("Réglages");
  await page.getByTestId("palette-input").fill("qqqqzzzz");
  await expect(page.getByTestId("palette-item")).toHaveCount(0);
  await expect(page.getByTestId("palette")).toContainText("qqqqzzzz");
});

test("quick terminal: drops over the view, runs, keeps running hidden, ends", async ({ page }) => {
  await openApp(page);
  await page.getByTestId("rail-settings").click();
  const toggle = () => page.evaluate(() => (window as unknown as { __szpTest: { quickTerminal(): void } }).__szpTest.quickTerminal());
  await toggle();
  const quick = page.getByTestId("quick-terminal");
  await expect(quick.getByTestId("input-box")).toBeVisible();
  await quick.getByTestId("input-box").fill("echo vite fait");
  await quick.getByTestId("input-box").press("Enter");
  const id = (await terminalIds(page))[0]!;
  const out = () => page.evaluate((i) => (window as unknown as { __szpTest: { terminalText(i: string): string } }).__szpTest.terminalText(i), id);
  await expect.poll(out).toContain("vite fait");
  await page.getByTestId("quick-hide").click();
  await expect(quick).toHaveCount(0);
  await expect(page.getByTestId("view-settings")).toBeVisible();
  await toggle();
  await expect(quick).toBeVisible();
  expect(await terminalIds(page)).toEqual([id]);
  await page.getByTestId("quick-end").click();
  await expect.poll(() => terminalIds(page)).toEqual([]);
});
