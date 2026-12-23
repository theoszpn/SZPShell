// The interface as a Mac shows it (`?os=macos`): its keys, its words, room for the window buttons, and
// no door to what a Mac build cannot do.
import { expect } from "@playwright/test";
import type { Page } from "@playwright/test";
import path from "node:path";
import { THEMES, axeSerious, openApp, shots, terminalIds, terminalText, test } from "./support/web";

const MAC = "os=macos";
const LIGHTS = 78;

const shot = (page: Page, name: string) => page.screenshot({ path: path.join(shots, "macos", `${name}.png`), animations: "disabled" });

/** Left edge of what is written in an element: its box may start under the window buttons, its content may not. */
const contentLeft = (page: Page, testId: string) =>
  page
    .getByTestId(testId)
    .first()
    .evaluate((element) => Math.min(...[...element.children].map((child) => child.getBoundingClientRect()).filter((box) => box.width > 0).map((box) => box.left)));

async function openTerminal(page: Page): Promise<string> {
  await page.keyboard.press("Meta+t");
  await expect(page.getByTestId("pane")).toHaveCount(1);
  await expect(page.getByTestId("input-box")).toBeVisible();
  return (await terminalIds(page))[0]!;
}

test("Command+T opens a terminal and Control+C reaches the shell", async ({ page }) => {
  await openApp(page, { query: MAC });
  await expect(page.locator("html")).toHaveAttribute("data-os", "macos");
  const id = await openTerminal(page);
  await expect(page.getByTestId("pane-path")).toContainText("~");
  await page.getByTestId("input-box").click();
  await page.keyboard.insertText("npm run dev");
  await page.keyboard.press("Enter");
  await expect(page.getByTestId("running-line")).toBeVisible();
  await page.getByTestId("terminal-screen").click();
  await page.keyboard.press("Control+c");
  await expect(page.getByTestId("input-box")).toBeVisible();
  // A real command in the history of the pane, and the prompt is back.
  expect(await terminalText(page, id)).toContain("npm run dev");
});

test("Command keys split, clear, open Settings and close", async ({ page }) => {
  await openApp(page, { query: MAC });
  const id = await openTerminal(page);
  await page.keyboard.insertText("echo avant");
  await page.keyboard.press("Enter");
  await expect.poll(() => terminalText(page, id)).toContain("avant");
  await expect(page.getByTestId("input-box")).toBeVisible();
  await page.keyboard.press("Meta+k");
  await expect.poll(() => terminalText(page, id)).not.toContain("avant");
  await page.keyboard.press("Meta+d");
  await expect(page.getByTestId("pane")).toHaveCount(2);
  await page.keyboard.press("Meta+w");
  await expect(page.getByTestId("pane")).toHaveCount(1);
  await page.keyboard.press("Meta+,");
  await expect(page.getByTestId("view-settings")).toBeVisible();
});

test("shortcuts are written with the Mac's symbols", async ({ page }) => {
  await openApp(page, { query: MAC });
  await page.getByTestId("rail-help").click();
  const help = page.getByTestId("view-help");
  await expect(help).toContainText("⌘T");
  await expect(help).toContainText("⇧⌘P");
  await expect(help).toContainText("⌃C");
  await expect(help).not.toContainText("Ctrl+");
  await expect(help).not.toContainText("Command Prompt");
  await page.getByTestId("rail-settings").click();
  await expect(page.getByTestId("shortcut-new-terminal")).toHaveText("⌘T");
  await expect(page.getByTestId("shortcut-clear")).toHaveText("⌘K");
  // Recording takes Command and refuses Control.
  await page.getByTestId("shortcut-find").click();
  await page.keyboard.press("Meta+Shift+y");
  await expect(page.getByTestId("shortcut-find")).toHaveText("⇧⌘Y");
});

test("nothing offers a serial board or a quick terminal", async ({ page }) => {
  await openApp(page, { query: MAC });
  await page.getByTestId("new-menu").click();
  await expect(page.getByTestId("new-profile-zsh")).toBeVisible();
  await expect(page.getByTestId("new-serial")).toHaveCount(0);
  await page.keyboard.press("Escape");
  await page.getByTestId("rail-settings").click();
  await expect(page.getByTestId("view-settings")).toBeVisible();
  await expect(page.getByTestId("quick-chord")).toHaveCount(0);
  await page.keyboard.press("Meta+Shift+P");
  await page.getByTestId("palette-input").fill("serial");
  await expect(page.getByTestId("palette-item").filter({ hasText: /USB|Quick terminal/ })).toHaveCount(0);
});

test("Windows commands are not listed", async ({ page }) => {
  await openApp(page, { query: MAC });
  await openTerminal(page);
  await page.getByTestId("strip-commands").click();
  await expect(page.getByTestId("pack-git")).toBeVisible();
  await expect(page.getByTestId("pack-windows-fixes")).toHaveCount(0);
});

test("the strip leaves room for the window buttons, with and without the rail", async ({ page }) => {
  await openApp(page, { query: MAC });
  await openTerminal(page);
  await expect.poll(() => contentLeft(page, "title-strip")).toBeGreaterThanOrEqual(LIGHTS);
  await expect(page.getByTestId("rail").locator("img, svg[role=img]").first()).toBeHidden();
  await page.keyboard.press("Meta+b");
  await expect(page.getByTestId("rail")).toHaveCount(0);
  await expect.poll(() => contentLeft(page, "title-strip")).toBeGreaterThanOrEqual(LIGHTS);
});

for (const theme of THEMES) {
  test(`welcome speaks of the Mac, ${theme}`, async ({ page }) => {
    await openApp(page, { theme, query: MAC, welcome: true });
    await page.getByTestId("welcome-next").click();
    await expect(page.getByTestId("welcome-step-theme")).toContainText("follows macOS");
    expect(await axeSerious(page)).toEqual([]);
    await shot(page, `welcome-theme-${theme}`);
    await page.getByTestId("welcome-next").click();
    const step = page.getByTestId("welcome-step-terminal");
    await expect(step.getByTestId("welcome-profile-zsh")).toBeVisible();
    await expect(step).not.toContainText("PowerShell");
    await expect(page.getByTestId("welcome-sample")).toContainText("sam@mac");
    await shot(page, `welcome-terminal-${theme}`);
  });

  test(`terminals and Sessions, ${theme}`, async ({ page }) => {
    await openApp(page, { theme, query: `${MAC}&claude=four`, defaults: true });
    await openTerminal(page);
    await page.keyboard.insertText("git status");
    await page.keyboard.press("Enter");
    await page.keyboard.press("Meta+d");
    await expect(page.getByTestId("pane")).toHaveCount(2);
    expect(await axeSerious(page)).toEqual([]);
    await shot(page, `terminals-${theme}`);
    await page.getByTestId("rail-claude").click();
    await expect(page.getByTestId("claude-sessions")).toBeVisible();
    await page.mouse.move(700, 500);
    await expect(page.getByTestId("claude-head")).toHaveAttribute("data-hidden", "true");
    // The first header's content starts after the window buttons.
    await expect.poll(() => contentLeft(page, "cell-header")).toBeGreaterThanOrEqual(LIGHTS);
    expect(await axeSerious(page)).toEqual([]);
    await shot(page, `sessions-hidden-${theme}`);
    await page.mouse.move(700, 1);
    await expect(page.getByTestId("claude-head")).toHaveAttribute("data-hidden", "false");
    await shot(page, `sessions-shown-${theme}`);
  });
}

test("a project action runs in zsh", async ({ page }) => {
  await openApp(page, { query: MAC });
  await page.getByTestId("rail-projects").click();
  await page.getByTestId("discover-projects").click();
  await page.getByTestId("discover-list").locator("li").filter({ hasText: "meteo" }).getByRole("button", { name: "Add" }).click();
  await page.keyboard.press("Escape");
  const card = page.getByTestId("project-card");
  await expect(card).toBeVisible();
  await card.getByTestId("project-start").click();
  const confirm = page.getByTestId("confirm-command");
  await expect(confirm).toContainText("your shell, in /Projets/meteo");
  await expect(confirm).not.toContainText("npm.cmd");
  await page.getByTestId("confirm-run").click();
  await expect(page.getByTestId("pane").getByRole("img", { name: "zsh" })).toBeVisible();
  await page.getByTestId("rail-projects").click();
  await expect(page.getByTestId("run-line").first()).toHaveAttribute("data-state", "running");
});

test("usable at 1000 x 600", async ({ page }) => {
  await openApp(page, { query: MAC, size: { width: 1000, height: 600 } });
  await openTerminal(page);
  expect(await page.evaluate(() => [document.documentElement.scrollWidth, document.documentElement.scrollHeight])).toEqual([1000, 600]);
  await shot(page, "terminal-1000x600");
});
