// Danger warnings (SPEC 10.1), explained errors (SPEC 6.7) and clickable output (SPEC 6.5).
// Nothing here runs on a real computer: the shell of the browser build is simulated.
import { expect } from "@playwright/test";
import type { Page } from "@playwright/test";
import { activePane, blocks, box, cellPoint, newTerminal, openApp, run, test, text } from "./support/web";

async function start(page: Page, profile = "powershell"): Promise<void> {
  await openApp(page);
  await newTerminal(page, profile);
}

async function submit(page: Page, command: string): Promise<void> {
  await box(page).fill(command);
  await box(page).press("Enter");
}

test.describe("a destructive command", () => {
  test("opens the confirmation with its targets and does not run; Cancel keeps the text", async ({ page }) => {
    await start(page);
    await submit(page, "rm -rf C:\\Projets\\meteo\\src");
    const dialog = page.getByTestId("danger-dialog");
    await expect(dialog).toBeVisible();
    await expect(dialog).toContainText("rm -rf C:\\Projets\\meteo\\src");
    // The invented folder holds pages/, app.ts and stations.ts.
    await expect(dialog).toContainText("folder, 3 items");
    await expect(page.getByTestId("dialog-cancel")).toBeFocused();
    expect(await blocks(page)).toEqual([]);
    await page.getByTestId("dialog-cancel").click();
    await expect(dialog).toHaveCount(0);
    await expect(box(page)).toHaveValue("rm -rf C:\\Projets\\meteo\\src");
    await expect(box(page)).toBeFocused();
    expect(await blocks(page)).toEqual([]);
    expect(await text(page)).not.toContain("rm -rf");
  });

  test("a second Enter cancels, it never confirms", async ({ page }) => {
    await start(page);
    await submit(page, "git reset --hard");
    await expect(page.getByTestId("danger-dialog")).toBeVisible();
    await page.keyboard.press("Enter");
    await expect(page.getByTestId("danger-dialog")).toHaveCount(0);
    expect(await blocks(page)).toEqual([]);
  });

  test("runs once confirmed", async ({ page }) => {
    await start(page);
    await submit(page, "git reset --hard");
    await page.getByTestId("dialog-confirm").click();
    await expect.poll(async () => (await blocks(page)).map((b) => b.command)).toEqual(["git reset --hard"]);
  });

  test("is seen on a later line of a multi-line command", async ({ page }) => {
    await start(page);
    await submit(page, "echo debut\nRemove-Item -Recurse -Force C:\\Projets\\carnet");
    await expect(page.getByTestId("danger-dialog")).toBeVisible();
    await page.getByTestId("dialog-cancel").click();
    expect(await blocks(page)).toEqual([]);
  });
});

test("a caution command shows one quiet line and runs", async ({ page }) => {
  await start(page);
  await run(page, "git stash drop");
  await expect(page.getByTestId("caution")).toBeVisible();
  await expect(page.getByTestId("danger-dialog")).toHaveCount(0);
  expect((await blocks(page)).map((b) => b.command)).toEqual(["git stash drop"]);
});

for (const command of ['echo "rm -rf /"', "echo 'format c:'", 'git commit -m "git push --force"']) {
  test(`quoted text raises nothing: ${command}`, async ({ page }) => {
    await start(page);
    await run(page, command);
    await expect(page.getByTestId("danger-dialog")).toHaveCount(0);
    await expect(page.getByTestId("caution")).toHaveCount(0);
  });
}

test.describe("explained errors", () => {
  const CASES = [
    ["fail notfound", "command-not-found"],
    ["fail scripts", "ps-scripts-disabled"],
    ["fail port", "port-in-use"],
    ["fail module", "python-module-not-found"],
    ["fail git", "git-not-a-repository"],
    ["fail ssh", "ssh-host-key-changed"],
  ] as const;

  for (const [command, rule] of CASES) {
    test(`${command} is explained by ${rule}`, async ({ page }) => {
      await start(page);
      await run(page, command);
      const note = page.getByTestId("error-note");
      await expect(note).toHaveAttribute("data-rule", rule);
      await note.click();
      await expect(page.getByTestId("error-card")).toBeVisible();
      await page.keyboard.press("Escape");
      await expect(page.getByTestId("error-card")).toHaveCount(0);
    });
  }

  test("Insert fix puts the command in the box and does not run it", async ({ page }) => {
    await start(page);
    await run(page, "fail module");
    await page.getByTestId("error-note").click();
    await page.getByTestId("insert-fix").click();
    await expect(box(page)).toHaveValue(/pip install flask/);
    await expect(box(page)).toBeFocused();
    expect((await blocks(page)).length).toBe(1);
  });

  test("a changed SSH host key explains the risk before any fix", async ({ page }) => {
    await start(page);
    await run(page, "fail ssh");
    await page.getByTestId("error-note").click();
    const card = await page.getByTestId("error-card").innerText();
    expect(card.split("\n").length, card).toBeGreaterThanOrEqual(3);
  });

  test("a successful command has no explanation", async ({ page }) => {
    await start(page);
    await run(page, "echo ENOENT EADDRINUSE not recognized");
    await expect(page.getByTestId("error-note")).toHaveCount(0);
  });
});

test.describe("clickable output", () => {
  /** A cleared terminal in the invented project, so that rows can be found on the canvas. */
  async function project(page: Page): Promise<void> {
    await start(page);
    await run(page, "cd C:\\Projets\\meteo");
    await box(page).fill("clear");
    await box(page).press("Enter");
    await expect.poll(() => text(page)).not.toContain("cd C:");
    await expect(box(page)).toBeVisible();
  }

  /** Over a link the terminal says where a click goes: that is how a test knows it is one. */
  const target = (page: Page) => activePane(page).getByTestId("terminal-screen").locator(":scope > div");

  test("a path with a line number opens the menu", async ({ page }) => {
    await project(page);
    await run(page, "echo src/app.ts:12:5");
    const point = await cellPoint(page, "src/app.ts:12:5");
    await page.mouse.move(point.x + 20, point.y);
    await expect(target(page)).toHaveAttribute("title", /app\.ts:12/);
    await page.mouse.click(point.x + 20, point.y);
    const menu = page.getByTestId("link-menu");
    await expect(menu).toBeVisible();
    await expect(menu).toContainText("app.ts:12");
    await expect(page.getByTestId("link-open")).toBeVisible();
    await expect(page.getByTestId("link-folder")).toBeVisible();
    await expect(page.getByTestId("link-copy")).toBeVisible();
    await page.keyboard.press("Escape");
    await expect(menu).toHaveCount(0);
  });

  test("Ctrl+click on a folder goes there at once, as a written command", async ({ page }) => {
    await project(page);
    await run(page, "echo src/pages/");
    const point = await cellPoint(page, "src/pages/");
    await page.mouse.move(point.x + 20, point.y);
    await expect(target(page)).toHaveAttribute("title", /pages/);
    await page.keyboard.down("Control");
    await page.mouse.click(point.x + 20, point.y);
    await page.keyboard.up("Control");
    await expect(activePane(page).getByTestId("pane-path")).toContainText("pages");
    await expect(page.getByTestId("link-menu")).toHaveCount(0);
    expect((await blocks(page)).at(-1)!.command).toContain("pages");
  });

  test("a path that does not exist is not a link", async ({ page }) => {
    await project(page);
    await run(page, "echo src/nulle-part.ts:3 README.md");
    const real = await cellPoint(page, "README.md");
    await page.mouse.move(real.x + 10, real.y);
    await expect(target(page)).toHaveAttribute("title", /README/);
    const missing = await cellPoint(page, "src/nulle-part.ts:3");
    await page.mouse.move(missing.x + 30, missing.y);
    await expect(target(page)).not.toHaveAttribute("title", /./);
    await page.mouse.click(missing.x + 30, missing.y);
    await expect(page.getByTestId("link-menu")).toHaveCount(0);
  });
});
