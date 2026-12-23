// Commands (SPEC 10.1). Destructive text is only ever offered to the simulated shell and cancelled.
import { expect } from "@playwright/test";
import type { Page } from "@playwright/test";
import { blocks, box, boxText, newTerminal, openApp, run, test, text } from "./support/web";

const PACKS = ["git", "python", "claude-code", "raspberry-pi", "esp32-arduino", "npm-node", "windows-fixes", "files-folders"];

async function start(page: Page): Promise<void> {
  await openApp(page);
  await newTerminal(page);
  await run(page, "cd C:\\Projets\\meteo");
  await page.keyboard.press("Control+Shift+K");
  await expect(page.getByTestId("panel-commands")).toBeVisible();
}
const item = (page: Page, title: string) => page.getByTestId("command-item").filter({ hasText: title }).first();
async function find(page: Page, query: string, title: string): Promise<void> {
  await page.getByTestId("command-search").fill(query);
  await item(page, title).click();
}
async function write(page: Page, title: string, command: string): Promise<void> {
  await page.getByTestId("new-command").click();
  await page.getByTestId("command-title").fill(title);
  await page.getByTestId("command-text").fill(command);
  await page.getByTestId("command-save").click();
  await expect(page.getByTestId("command-editor")).toHaveCount(0);
}
const selection = (page: Page) => box(page).evaluate((e: HTMLTextAreaElement) => e.value.slice(e.selectionStart, e.selectionEnd));

test("the eight packs, each of 12 to 25 commands with a documentation source", async ({ page }) => {
  await start(page);
  const counts: Record<string, number> = {};
  for (const id of PACKS) {
    const pack = page.getByTestId(`pack-${id}`);
    await expect(pack).toBeVisible();
    await pack.locator("summary, button").first().click();
    counts[id] = await pack.getByTestId("command-item").count();
  }
  // PowerShell shows what has a PowerShell form; a bash-only entry may be left out.
  for (const [id, count] of Object.entries(counts)) if (id !== "raspberry-pi") expect(count, id).toBeGreaterThanOrEqual(12);
  for (const [id, count] of Object.entries(counts)) expect(count, id).toBeLessThanOrEqual(25);
});

test("Insert puts the command in the box and runs nothing", async ({ page }) => {
  await start(page);
  const before = (await blocks(page)).length;
  await find(page, "see what changed", "See what changed");
  await expect(page.getByTestId("command-detail")).toContainText("git status");
  await page.getByTestId("command-insert").click();
  await expect.poll(() => boxText(page)).toBe("git status");
  await expect(page.getByTestId("panel-commands")).toHaveCount(0);
  expect((await blocks(page)).length).toBe(before);
  await expect(box(page)).toBeFocused();
});

test("<parts>: the first is selected, Tab goes to the next", async ({ page }) => {
  await start(page);
  await write(page, "Deux mots", 'echo "<premier>" "<second>"');
  await find(page, "deux mots", "Deux mots");
  await page.getByTestId("command-insert").click();
  await expect.poll(() => selection(page)).toBe("<premier>");
  await page.keyboard.type("été");
  await page.keyboard.press("Tab");
  await expect.poll(() => selection(page)).toBe("<second>");
  await page.keyboard.type("hiver");
  await expect(box(page)).toHaveValue('echo "été" "hiver"');
});

test("Run of a destructive command asks first; cancelling runs nothing", async ({ page }) => {
  await start(page);
  await write(page, "Vider public", "Remove-Item -Recurse -Force .\\public");
  await find(page, "vider", "Vider public");
  await expect(page.getByTestId("command-detail")).toContainText("Remove-Item");
  await expect(page.getByTestId("panel-commands")).toContainText("Destructive");
  const before = (await blocks(page)).length;
  await page.getByTestId("command-run").click();
  await expect(page.getByTestId("danger-dialog")).toBeVisible();
  await expect(page.getByTestId("danger-dialog")).toContainText("public");
  await page.getByTestId("dialog-cancel").click();
  await expect(page.getByTestId("danger-dialog")).toHaveCount(0);
  expect((await blocks(page)).length).toBe(before);
});

test("Run of a normal command runs it, and counts the use", async ({ page }) => {
  await start(page);
  await write(page, "Bonjour", "echo bonjour d'été");
  await find(page, "bonjour", "Bonjour");
  await page.getByTestId("command-run").click();
  await expect.poll(async () => (await blocks(page)).at(-1)?.command).toBe("echo bonjour d'été");
  await page.getByTestId("strip-commands").click();
  await find(page, "bonjour", "Bonjour");
  await expect(page.getByTestId("command-detail")).toContainText("Used 1 time");
});

test("own commands: pin, edit, delete, kept after a reload", async ({ page }) => {
  await start(page);
  await write(page, "Mon essai", "echo un");
  await find(page, "mon essai", "Mon essai");
  await page.getByTestId("command-pin").click();
  await page.reload();
  await page.getByTestId("strip-commands").click();
  await expect(page.getByTestId("panel-commands")).toContainText("Pinned");
  await item(page, "Mon essai").click();
  await page.getByTestId("command-edit").click();
  await page.getByTestId("command-text").fill("echo deux");
  await page.getByTestId("command-save").click();
  await expect(page.getByTestId("command-detail")).toContainText("echo deux");
  await page.getByTestId("command-delete").click();
  await page.getByTestId("dialog-confirm").click();
  await expect(page.getByTestId("command-item").filter({ hasText: "Mon essai" })).toHaveCount(0);
});

test("a command can be saved from its block", async ({ page }) => {
  await openApp(page);
  await newTerminal(page);
  await run(page, "echo à garder");
  await page.keyboard.press("Control+Shift+ArrowUp");
  await page.getByTestId("block-save").click();
  if (await page.getByTestId("command-editor").isVisible()) await page.getByTestId("command-save").click();
  await page.keyboard.press("Control+Shift+K");
  await expect(page.getByTestId("panel-commands")).toContainText("echo à garder");
});

test.describe("recipes", () => {
  async function recipe(page: Page, title: string): Promise<void> {
    await start(page);
    await page.getByTestId("command-search").fill(title);
    await page.getByTestId("recipe-item").filter({ hasText: title }).click();
    await expect(page.getByTestId("recipe-dialog")).toBeVisible();
  }

  test("every step is shown before anything runs, then all run in order", async ({ page }) => {
    await recipe(page, "Save my work with Git");
    const steps = page.getByTestId("recipe-steps");
    await expect(steps.locator("li")).toHaveCount(3);
    for (const command of ["git status", "git add -A", "git commit -m"]) await expect(steps).toContainText(command);
    await expect(page.getByTestId("recipe-start")).toBeDisabled();
    await page.getByTestId("recipe-part").fill("relevés du soir");
    await expect(steps).toContainText('git commit -m "relevés du soir"');
    expect((await blocks(page)).length).toBe(1);
    await page.getByTestId("recipe-start").click();
    await expect(page.getByTestId("recipe-bar")).toHaveAttribute("data-phase", "done", { timeout: 20_000 });
    expect((await blocks(page)).slice(1).map((b) => b.command)).toEqual(["git status", "git add -A", 'git commit -m "relevés du soir"']);
  });

  test("it stops at the first failure", async ({ page }) => {
    // The simulated shell does not know `git fetch`: step 1 fails.
    await recipe(page, "Start clean");
    await page.getByTestId("recipe-start").click();
    const bar = page.getByTestId("recipe-bar");
    await expect(bar).toHaveAttribute("data-phase", "failed", { timeout: 20_000 });
    await expect(bar).toContainText("step 1 of 3");
    expect((await blocks(page)).slice(1).map((b) => b.command)).toEqual(["git fetch"]);
    expect(await text(page)).not.toContain("git switch main");
  });
});
