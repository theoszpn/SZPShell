// SPEC 14.5: every view in both themes without a serious accessibility fault, usable at 1000 x 600
// and with the keyboard only.
import { expect } from "@playwright/test";
import type { Page } from "@playwright/test";
import { THEMES, activePane, axeSerious, box, headerClick, newTerminal, openApp, run, test } from "./support/web";
import { VIEWS } from "./support/views";

for (const theme of THEMES) {
  for (const view of VIEWS) {
    test(`axe, ${theme}: ${view.name}`, async ({ page }) => {
      await openApp(page, { theme, query: view.query, welcome: view.welcome, defaults: view.defaults });
      await view.show(page);
      expect(await axeSerious(page)).toEqual([]);
    });
  }
}

/** Nothing essential leaves the window: no scrollbar on it, and these controls inside it. */
async function fits(page: Page, controls: string[]): Promise<void> {
  // A sheet or a menu that is still sliding in is not yet where it will be.
  await page.waitForFunction(() => !document.getAnimations().some((a) => a.playState === "running" && a.effect?.getTiming().iterations !== Infinity));
  expect(await page.evaluate(() => document.documentElement.scrollWidth), "no horizontal scrollbar").toBeLessThanOrEqual(1000);
  expect(await page.evaluate(() => document.documentElement.scrollHeight), "no vertical scrollbar").toBeLessThanOrEqual(600);
  for (const id of controls) {
    for (const found of await page.getByTestId(id).all()) await expect(found, id).toBeInViewport({ ratio: 1 });
  }
}

const ALWAYS = ["rail-terminals", "rail-settings", "rail-help", "new-terminal", "new-menu"];

for (const view of VIEWS) {
  test(`1000 x 600: ${view.name}`, async ({ page }) => {
    await openApp(page, { size: { width: 1000, height: 600 }, query: view.query, welcome: view.welcome, defaults: view.defaults });
    await view.show(page);
    await fits(page, [...(view.chromeAway ? ALWAYS.filter((id) => id.startsWith("rail-")) : ALWAYS), ...(view.controls ?? [])]);
  });
}

test.describe("keyboard only", () => {
  /** Presses a key until focus returns to where it started, and lists what had it. */
  async function walk(page: Page, key: "Tab" | "Shift+Tab", limit = 150): Promise<Set<string>> {
    const seen = new Set<string>();
    for (let i = 0; i < limit; i++) {
      await page.keyboard.press(key);
      const id = await page.evaluate(() => {
        const element = document.activeElement as HTMLElement | null;
        if (!element || element === document.body) return "";
        element.setAttribute("data-walked", "");
        return element.closest<HTMLElement>("[data-testid]")?.dataset["testid"] ?? element.tagName;
      });
      seen.add(id);
    }
    return seen;
  }

  const RAIL = ["rail-terminals", "rail-claude", "rail-projects", "strip-commands", "strip-folders", "rail-help", "rail-settings"];

  test("the start screen: a terminal can be opened and used without the mouse", async ({ page }) => {
    await openApp(page);
    const seen = await walk(page, "Tab", 30);
    expect([...seen]).toEqual(expect.arrayContaining([...RAIL, "new-terminal", "new-menu", "start-new"]));
    // Tabbing past the end of the page leaves a headless browser without focus: start again.
    await page.reload();
    await expect(page.getByTestId("start-new")).toBeVisible();
    await page.getByTestId("start-new").focus();
    await page.keyboard.press("Enter");
    await expect(box(page)).toBeFocused();
    await page.keyboard.type("echo sans-souris");
    await page.keyboard.press("Enter");
    await expect(box(page)).toBeFocused();
  });

  test("another shell is chosen from the menu with the arrows", async ({ page }) => {
    await openApp(page);
    await page.getByTestId("new-menu").focus();
    await page.keyboard.press("Enter");
    await expect(page.getByTestId("new-profile-powershell")).toBeFocused();
    await page.keyboard.press("ArrowDown");
    await expect(page.getByTestId("new-profile-cmd")).toBeFocused();
    await page.keyboard.press("Enter");
    await expect(box(page)).toBeFocused();
  });

  const HEADER = ["subfolders", "pane-path", "split-right", "split-down", "maximize", "toggle-mode", "pane-more", "close-pane"];

  test("one terminal: every control of the view is reached by Tab from the input box", async ({ page }) => {
    await openApp(page);
    await newTerminal(page);
    await box(page).fill("echo x");
    // Tab with a completion or a part to take stays in the box: there is none here.
    const seen = await walk(page, "Tab", 40);
    const expected = [...RAIL, "new-terminal", "new-menu", "workspace-tab", "workspace-options", ...HEADER, "run"];
    expect(expected.filter((id) => !seen.has(id)), `reached: ${[...seen].join(" ")}`).toEqual([]);
  });

  test("split: the header actions of every pane are reached, not only the active one's", async ({ page }) => {
    await openApp(page);
    await newTerminal(page);
    await headerClick(activePane(page), "split-right");
    await expect(page.getByTestId("input-box")).toHaveCount(2);
    await box(page).fill("echo x");
    const forward = await walk(page, "Tab", 60);
    await box(page).focus();
    const backward = await walk(page, "Shift+Tab", 60);
    const missed: string[] = [];
    for (const [n, pane] of (await page.getByTestId("pane").all()).entries()) {
      for (const id of ["split-right", "close-pane"]) if ((await pane.getByTestId(id).getAttribute("data-walked")) === null) missed.push(`pane ${n + 1} ${id}`);
    }
    expect(missed).toEqual([]);
    expect([...forward, ...backward]).toContain("separator");
  });

  test("Settings: every control takes the focus", async ({ page }) => {
    await openApp(page);
    await page.getByTestId("rail-settings").focus();
    await page.keyboard.press("Enter");
    await expect(page.getByTestId("view-settings")).toBeVisible();
    await walk(page, "Tab", 90);
    const missed = await page.getByTestId("view-settings").evaluate((view) =>
      [...view.querySelectorAll<HTMLElement>("button, input, select, textarea, a[href]")]
        // A radio that is not the chosen one is reached with the arrows.
        .filter((e) => e.tabIndex >= 0 && !(e as HTMLButtonElement).disabled && e.offsetParent !== null && !e.hasAttribute("data-walked"))
        .map((e) => e.getAttribute("aria-label") ?? e.textContent ?? e.tagName),
    );
    expect(missed).toEqual([]);
  });

  test("Help opens with F1, scrolls with the keyboard and can be left", async ({ page }) => {
    await openApp(page, { size: { width: 1000, height: 600 } });
    await page.keyboard.press("F1");
    const help = page.getByTestId("view-help");
    await expect(help).toBeVisible();
    const lastLine = help.locator("p").last();
    await expect(lastLine).not.toBeInViewport();
    // Tab until the page that scrolls has the focus, then page down.
    const inHelp = () => page.evaluate(() => !!document.activeElement?.querySelector("[data-testid=view-help]") || !!document.activeElement?.closest("[data-testid=view-help]"));
    for (let i = 0; i < 20 && !(await inHelp()); i++) await page.keyboard.press("Tab");
    expect(await inHelp(), "the help page takes the focus").toBe(true);
    for (let i = 0; i < 12; i++) await page.keyboard.press("PageDown");
    await expect(lastLine).toBeInViewport();
    await page.keyboard.press("Control+Shift+H");
    await expect(help).toHaveCount(0);
  });

  test("an app shortcut reaches block actions and the confirmation is answered by keys", async ({ page }) => {
    await openApp(page);
    await newTerminal(page);
    await run(page, "echo un");
    await page.keyboard.press("Control+Shift+U");
    await expect(page.getByTestId("block-copy-command")).toBeFocused();
    await page.keyboard.press("Escape");
    await page.keyboard.type("git clean -fdx");
    await page.keyboard.press("Enter");
    await expect(page.getByTestId("dialog-cancel")).toBeFocused();
    await page.keyboard.press("Tab");
    await expect(page.getByTestId("dialog-confirm")).toBeFocused();
    await page.keyboard.press("Tab");
    await expect(page.getByTestId("dialog-cancel")).toBeFocused();
    await page.keyboard.press("Escape");
    await expect(box(page)).toBeFocused();
  });
});
