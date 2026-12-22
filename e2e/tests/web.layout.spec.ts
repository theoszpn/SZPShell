// Splits and workspaces (SPEC 7.3), and closing what is busy (SPEC 6.8).
import { expect } from "@playwright/test";
import type { Locator, Page } from "@playwright/test";
import { activePane, blocks, box, headerClick, newTerminal, openApp, run, terminalIds, test } from "./support/web";

const bounds = async (locator: Locator) => (await locator.boundingBox())!;
const pane = (page: Page, n: number) => page.getByTestId("pane").nth(n);

/** Two terminals side by side; returns their pane ids, left then right. */
async function two(page: Page): Promise<[string, string]> {
  await openApp(page);
  await newTerminal(page);
  await headerClick(activePane(page), "split-right");
  await expect(page.getByTestId("input-box")).toHaveCount(2);
  return [(await pane(page, 0).getAttribute("data-pane-id"))!, (await pane(page, 1).getAttribute("data-pane-id"))!];
}

const byId = (page: Page, id: string) => page.locator(`[data-pane-id="${id}"]`);

test("split right puts the new terminal beside, in the same folder", async ({ page }) => {
  await openApp(page);
  await newTerminal(page);
  await run(page, "cd C:\\Projets\\carnet");
  await headerClick(activePane(page), "split-right");
  await expect(page.getByTestId("input-box")).toHaveCount(2);
  const [a, b] = [await bounds(pane(page, 0)), await bounds(pane(page, 1))];
  expect(b.x).toBeGreaterThanOrEqual(a.x + a.width - 2);
  expect(Math.abs(a.y - b.y)).toBeLessThan(2);
  await expect(pane(page, 1).getByTestId("pane-path")).toContainText("carnet");
});

test("split down puts it underneath; both shortcuts split too", async ({ page }) => {
  await openApp(page);
  await newTerminal(page);
  await headerClick(activePane(page), "split-down");
  await expect(page.getByTestId("input-box")).toHaveCount(2);
  const [a, b] = [await bounds(pane(page, 0)), await bounds(pane(page, 1))];
  expect(b.y).toBeGreaterThanOrEqual(a.y + a.height - 2);
  expect(Math.abs(a.x - b.x)).toBeLessThan(2);
  await page.keyboard.press("Control+Shift+D");
  await expect(page.getByTestId("input-box")).toHaveCount(3);
  await page.keyboard.press("Control+Shift+E");
  await expect(page.getByTestId("input-box")).toHaveCount(4);
});

test("the separator resizes with the keyboard and with the mouse", async ({ page }) => {
  const [left] = await two(page);
  const separator = page.getByTestId("separator");
  const start = (await bounds(byId(page, left))).width;
  await separator.focus();
  for (let i = 0; i < 5; i++) await page.keyboard.press("ArrowRight");
  const wider = (await bounds(byId(page, left))).width;
  expect(wider).toBeGreaterThan(start + 50);
  for (let i = 0; i < 5; i++) await page.keyboard.press("ArrowLeft");
  expect(Math.abs((await bounds(byId(page, left))).width - start)).toBeLessThan(3);
  const handle = await bounds(separator);
  await page.mouse.move(handle.x + handle.width / 2, handle.y + handle.height / 2);
  await page.mouse.down();
  await page.mouse.move(handle.x - 200, handle.y + handle.height / 2, { steps: 5 });
  await page.mouse.up();
  expect((await bounds(byId(page, left))).width).toBeLessThan(start - 150);
});

test("maximise fills the area and restore brings the split back", async ({ page }) => {
  const [left, right] = await two(page);
  const area = await bounds(page.getByTestId("split-area"));
  const before = await bounds(byId(page, right));
  await headerClick(byId(page, right), "maximize");
  await expect(byId(page, left)).toBeHidden();
  // Each cell keeps half a gap around its pane.
  expect(Math.abs((await bounds(byId(page, right))).width - area.width)).toBeLessThanOrEqual(4);
  await page.keyboard.press("Control+Shift+Enter");
  await expect(byId(page, left)).toBeVisible();
  expect(Math.abs((await bounds(byId(page, right))).width - before.width)).toBeLessThan(2);
});

test("a pane dragged by its header to the other side of another goes there, with a preview", async ({ page }) => {
  const [left, right] = await two(page);
  const from = await bounds(byId(page, right).getByTestId("pane-header"));
  const onto = await bounds(byId(page, left));
  await page.mouse.move(from.x + from.width / 2, from.y + from.height / 2);
  await page.mouse.down();
  await page.mouse.move(onto.x + 20, onto.y + onto.height / 2, { steps: 8 });
  await expect(page.getByTestId("drop-preview")).toBeVisible();
  await page.mouse.up();
  await expect(page.getByTestId("drop-preview")).toHaveCount(0);
  await expect.poll(async () => (await bounds(byId(page, right))).x < (await bounds(byId(page, left))).x).toBe(true);
  expect((await terminalIds(page)).length, "no terminal was restarted").toBe(2);
});

test("a pane moves to a new workspace and back, keeping its terminal and its output", async ({ page }) => {
  const [, right] = await two(page);
  await run(page, "echo je-voyage");
  const terminal = await byId(page, right).getAttribute("data-terminal-id");
  await headerClick(byId(page, right), "pane-more");
  await page.getByTestId("move-new").click();
  await expect(page.getByTestId("workspace-tab")).toHaveCount(2);
  await expect(page.getByTestId("pane")).toHaveCount(1);
  await expect(pane(page, 0)).toHaveAttribute("data-terminal-id", terminal!);
  expect((await blocks(page)).map((b) => b.command)).toEqual(["echo je-voyage"]);
  // Back, by dragging its header onto the first tab.
  const from = await bounds(pane(page, 0).getByTestId("pane-header"));
  const tab = await bounds(page.getByTestId("workspace-tab").first());
  await page.mouse.move(from.x + from.width / 2, from.y + from.height / 2);
  await page.mouse.down();
  await page.mouse.move(tab.x + tab.width / 2, tab.y + tab.height / 2, { steps: 8 });
  await page.mouse.up();
  await expect(page.getByTestId("workspace-tab")).toHaveCount(1);
  await expect(page.getByTestId("pane")).toHaveCount(2);
});

test("a workspace is renamed, saved, closed and opened again with fresh terminals", async ({ page }) => {
  await two(page);
  await run(page, "echo avant-fermeture");
  await page.getByTestId("workspace-options").click();
  await page.getByTestId("workspace-rename").click();
  await page.getByTestId("workspace-name").fill("Capteurs d'été");
  await page.getByTestId("workspace-name").press("Enter");
  await expect(page.getByTestId("workspace-tab")).toHaveText("Capteurs d'été");
  await page.getByTestId("workspace-options").click();
  await page.getByTestId("workspace-save").click();
  await page.getByTestId("workspace-options").click();
  await page.getByTestId("workspace-close").click();
  await expect(page.getByTestId("start-screen")).toBeVisible();
  expect(await terminalIds(page)).toEqual([]);
  await page.getByTestId("new-menu").click();
  await expect(page.getByTestId("open-saved")).toContainText("Capteurs d'été");
  await page.getByTestId("open-saved").click();
  await expect(page.getByTestId("input-box")).toHaveCount(2);
  await expect(page.getByTestId("workspace-tab")).toHaveText("Capteurs d'été");
  for (const id of await terminalIds(page)) expect(await blocks(page, id)).toEqual([]);
});

test.describe("closing", () => {
  test("an idle pane closes without a question", async ({ page }) => {
    await openApp(page);
    await newTerminal(page);
    await headerClick(activePane(page), "close-pane");
    await expect(page.getByTestId("pane")).toHaveCount(0);
    await expect(page.getByTestId("dialog-confirm")).toHaveCount(0);
  });

  test("a pane with a running command asks first; Cancel keeps it running", async ({ page }) => {
    await openApp(page);
    await newTerminal(page);
    await run(page, "sleep 60", { wait: false });
    await headerClick(activePane(page), "close-pane");
    await expect(page.getByRole("alertdialog")).toBeVisible();
    await page.getByTestId("dialog-cancel").click();
    await expect(page.getByTestId("pane")).toHaveCount(1);
    await expect(page.getByTestId("running-line")).toBeVisible();
    await page.keyboard.press("Control+Shift+W");
    await page.getByTestId("dialog-confirm").click();
    await expect(page.getByTestId("pane")).toHaveCount(0);
    expect(await terminalIds(page)).toEqual([]);
    await expect(box(page)).toHaveCount(0);
  });
});
