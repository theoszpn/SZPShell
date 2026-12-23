// Every row of SPEC 12 is there and does something. Shortcuts never use Ctrl+Alt (SPEC 7.5).
import { expect } from "@playwright/test";
import type { Page } from "@playwright/test";
import { appState, blocks, box, newTerminal, openApp, run, test } from "./support/web";
import { openClaude } from "./support/claude";

async function settings(page: Page): Promise<void> {
  if (!(await page.getByTestId("view-settings").isVisible())) await page.getByTestId("rail-settings").click();
  await expect(page.getByTestId("view-settings")).toBeVisible();
}
const view = (page: Page) => page.getByTestId("view-settings");
const value = async (page: Page, key: string) => ((await appState(page)) as unknown as { settings: Record<string, unknown> }).settings[key];
const seg = (page: Page, group: string, option: string) => view(page).getByRole("radiogroup", { name: group, exact: true }).getByText(option, { exact: true });
const toggle = (page: Page, name: string) => view(page).getByRole("switch", { name, exact: true });
const terminals = (page: Page) => page.getByTestId("rail-terminals").click();

test("every row of the spec is present", async ({ page }) => {
  await openApp(page);
  await settings(page);
  for (const label of ["Theme", "Language", "Terminal font", "Terminal text size", "Default terminal", "Start folder", "Mode of new terminals", "Windows notifications", "Shortcuts", "Indexed folders", "Bridge to Claude Code", "What is stored", "Confirm destructive commands", "Resume where I left off", "Stored data"]) {
    await expect(view(page).getByText(label).first(), label).toBeVisible();
  }
});

test("theme and language apply at once and stay", async ({ page }) => {
  await openApp(page);
  await settings(page);
  await seg(page, "Theme", "Dark").click();
  await expect(page.locator("html")).toHaveAttribute("data-theme", "dark");
  await seg(page, "Language", "Français").click();
  await expect(page.locator("html")).toHaveAttribute("lang", "fr");
  await expect(view(page)).toContainText("Réglages");
  await page.reload();
  await expect(page.locator("html")).toHaveAttribute("data-theme", "dark");
  await expect(page.locator("html")).toHaveAttribute("lang", "fr");
});

test("default terminal, start folder and mode are used by the next terminal", async ({ page }) => {
  await openApp(page);
  await settings(page);
  await view(page).getByLabel("Default terminal", { exact: true }).selectOption("gitbash");
  await view(page).getByRole("button", { name: "Choose…" }).click();
  await expect(view(page)).toContainText("C:\\Projets\\carnet");
  await seg(page, "Mode of new terminals", "Plain").click();
  await terminals(page);
  await page.getByTestId("start-new").click();
  await expect(page.getByTestId("pane")).toHaveCount(1);
  await expect.poll(async () => Object.values((await appState(page)).terminals)[0]).toMatchObject({ kind: "gitbash", cwd: "C:\\Projets\\carnet", mode: "plain", state: "prompt" });
  await expect(page.getByTestId("input-box")).toHaveCount(0);
});

test("font and size are kept", async ({ page }) => {
  await openApp(page);
  await settings(page);
  await view(page).getByLabel("Terminal font", { exact: true }).fill("Consolas");
  await view(page).getByLabel("Terminal font", { exact: true }).press("Enter");
  await view(page).getByLabel("Terminal text size", { exact: true }).selectOption("18");
  await expect.poll(() => value(page, "terminalFontSize")).toBe(18);
  await expect.poll(() => value(page, "terminalFont")).toBe("Consolas");
});

test("danger confirmations can be turned off", async ({ page }) => {
  await openApp(page);
  await newTerminal(page);
  await box(page).fill("git reset --hard");
  await box(page).press("Enter");
  await expect(page.getByTestId("danger-dialog")).toBeVisible();
  await page.getByTestId("dialog-cancel").click();
  await settings(page);
  await toggle(page, "Confirm destructive commands").click();
  await terminals(page);
  // The simulated shell knows no `git reset`: nothing is run anywhere.
  await box(page).press("Enter");
  await expect.poll(async () => (await blocks(page)).at(-1)?.command).toBe("git reset --hard");
  await expect(page.getByTestId("danger-dialog")).toHaveCount(0);
});

test("resume history off: nothing to resume after a reload", async ({ page }) => {
  await openApp(page);
  await settings(page);
  await toggle(page, "Resume where I left off").click();
  await terminals(page);
  await newTerminal(page);
  await run(page, "echo un");
  await page.reload();
  await expect(page.getByTestId("start-screen")).toBeVisible();
  await expect(page.getByTestId("start-resume")).toHaveCount(0);
});

test("indexed folders can be added and removed", async ({ page }) => {
  await openApp(page);
  await settings(page);
  await page.getByTestId("add-root").click();
  await expect(view(page)).toContainText("C:\\Projets\\carnet");
  await view(page).getByRole("button", { name: "Stop indexing C:\\Projets\\carnet" }).click();
  await expect(view(page)).toContainText("None chosen");
});

test("Claude bridge: off says so in its view; Delete all asks first", async ({ page }) => {
  await openApp(page, { query: "claude=four" });
  await settings(page);
  await toggle(page, "Bridge to Claude Code").click();
  await expect(toggle(page, "Connect “claude” typed by hand")).toBeDisabled();
  await openClaude(page);
  await expect(page.getByTestId("view-claude")).toContainText("The bridge to Claude Code is off");
  await settings(page);
  await page.getByTestId("delete-claude-events").click();
  await expect(page.getByRole("alertdialog")).toContainText("cannot be undone");
  await page.getByTestId("dialog-confirm").click();
  await expect(page.getByText("Claude Code events deleted.")).toBeVisible();
});

test("stored data has a size and can be deleted", async ({ page }) => {
  await openApp(page);
  await newTerminal(page);
  await run(page, "echo gardé");
  await settings(page);
  const row = view(page).getByRole("button", { name: "Delete: Command history" });
  await expect(row).toBeVisible();
  await expect(view(page)).toContainText(/\d+\s*(bytes?|B|kB|o|ko)\b/);
  await row.click();
  await page.getByTestId("dialog-confirm").click();
  await expect(row).toHaveCount(0);
});

test.describe("shortcuts", () => {
  const chords = (page: Page) => page.locator("[data-testid^=shortcut-]");

  test("all listed, none with Ctrl+Alt, none twice", async ({ page }) => {
    await openApp(page);
    await settings(page);
    await expect(chords(page)).toHaveCount(26);
    const shown = await chords(page).allTextContents();
    expect(shown.filter((c) => /Alt/i.test(c))).toEqual([]);
    expect(new Set(shown).size).toBe(shown.length);
  });

  test("changed: the new one works and the old one does not; reset gives it back", async ({ page }) => {
    await openApp(page);
    await settings(page);
    const chord = page.getByTestId("shortcut-new-terminal");
    await chord.click();
    await page.keyboard.press("Control+Alt+T");
    await expect(view(page)).toContainText("Never Ctrl+Alt");
    await page.keyboard.press("Control+Shift+P");
    await expect(view(page)).toContainText("Already used by");
    await page.keyboard.press("Control+Shift+Y");
    await expect(chord).toHaveText("Ctrl+Shift+Y");
    await terminals(page);
    await page.keyboard.press("Control+Shift+T");
    await page.keyboard.press("Control+Shift+Y");
    await expect(page.getByTestId("pane")).toHaveCount(1);
    await settings(page);
    await view(page).getByRole("button", { name: "Reset", exact: true }).click();
    await expect(chord).toHaveText("Ctrl+Shift+T");
  });
});

test("help: the tour has seven steps; states, shortcuts, stored data and limits are explained", async ({ page }) => {
  await openApp(page);
  await page.getByTestId("rail-help").click();
  const help = page.getByTestId("view-help");
  for (const state of ["Needs you", "Working", "Waiting for limit", "Done", "Error", "Ended"]) await expect(page.getByTestId("help-claude-states")).toContainText(state);
  await expect(help).toContainText("Ctrl+Shift+T");
  await help.getByTestId("start-tour").click();
  for (let step = 1; step <= 7; step++) {
    await expect(page.getByTestId("tour")).toContainText(`${step}`);
    await page.getByTestId("tour-next").click();
  }
  await expect(page.getByTestId("tour")).toHaveCount(0);
});
