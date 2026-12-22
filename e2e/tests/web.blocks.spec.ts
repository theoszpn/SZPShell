// Blocks (SPEC 6.3): state marks, actions, moving between them, folding, the sticky command line.
import { expect } from "@playwright/test";
import type { Page } from "@playwright/test";
import { activePane, blocks, box, folded, newTerminal, openApp, run, test, text } from "./support/web";

async function start(page: Page, profile = "powershell"): Promise<void> {
  await openApp(page);
  await newTerminal(page, profile);
}

const bigLines = (all: string) => all.split("\n").filter((line) => /^line \d+ of 300$/.test(line));
const EXPECTED = Array.from({ length: 300 }, (_, i) => `line ${i + 1} of 300`);

test("every state has its mark, and a failure shows its exit code", async ({ page }) => {
  await start(page);
  await run(page, "echo bien");
  await run(page, "fail");
  await run(page, "sleep 60", { wait: false });
  await expect(page.locator('[data-testid=block-mark][data-state="running"]')).toHaveCount(1);
  await page.getByTestId("stop").click();
  await expect(box(page)).toBeVisible();
  expect((await blocks(page)).map((b) => [b.state, b.command])).toEqual([["ok", "echo bien"], ["failed", "fail"], ["stopped", "sleep 60"]]);
  expect((await blocks(page))[1]!.exitCode).toBe(1);
  for (const state of ["ok", "failed", "stopped"]) await expect(page.locator(`[data-testid=block-mark][data-state="${state}"]`)).toHaveCount(1);
  await expect(activePane(page).getByText("exit 1")).toBeVisible();
});

test("a cmd block is grey (unknown), never green", async ({ page }) => {
  await start(page, "cmd");
  await run(page, "echo bien");
  expect((await blocks(page))[0]).toMatchObject({ state: "unknown", exitCode: null });
  await expect(page.locator('[data-testid=block-mark][data-state="unknown"]')).toHaveCount(1);
  await expect(page.locator('[data-testid=block-mark][data-state="ok"]')).toHaveCount(0);
});

test.describe("actions", () => {
  test.use({ permissions: ["clipboard-read", "clipboard-write"] });
  const clipboard = (page: Page) => page.evaluate(() => navigator.clipboard.readText());

  /** Hovers the command line of the first block, which is the first row of a fresh terminal. */
  async function hoverFirst(page: Page): Promise<void> {
    const area = (await activePane(page).locator(".xterm-screen").boundingBox())!;
    await page.mouse.move(area.x + 60, area.y + 8);
    await expect(page.getByTestId("block-toolbar")).toBeVisible();
  }

  test("hover: copy command, copy output, run again, side view, save", async ({ page }) => {
    await start(page);
    await run(page, "echo sortie-du-bloc");
    await hoverFirst(page);
    await page.getByTestId("block-copy-command").click();
    await expect.poll(() => clipboard(page)).toBe("echo sortie-du-bloc");
    await hoverFirst(page);
    await page.getByTestId("block-copy-output").click();
    await expect.poll(async () => (await clipboard(page)).trim()).toBe("sortie-du-bloc");
    await hoverFirst(page);
    await page.getByTestId("block-again").click();
    await expect(box(page)).toHaveValue("echo sortie-du-bloc");
    expect((await blocks(page)).length, "run again only fills the box").toBe(1);
    await box(page).fill("");
    await hoverFirst(page);
    await page.getByTestId("block-output").click();
    await expect(page.getByTestId("output-sheet")).toContainText("sortie-du-bloc");
    await page.keyboard.press("Escape");
    await expect(page.getByTestId("output-sheet")).toHaveCount(0);
    await hoverFirst(page);
    await page.getByTestId("block-save").click();
    await expect.poll(() => page.evaluate(() => localStorage.getItem("szpshell.commands") ?? "")).toContain("echo sortie-du-bloc");
  });
});

test("Ctrl+Shift+ArrowUp and ArrowDown choose a block; Ctrl+Shift+U reaches its actions", async ({ page }) => {
  await start(page);
  await run(page, "echo un");
  await run(page, "echo deux");
  await run(page, "echo trois");
  const chosen = page.getByTestId("block-selected");
  const top = async () => (await chosen.boundingBox())!.y;
  await page.keyboard.press("Control+Shift+ArrowUp");
  await expect(chosen).toBeVisible();
  const last = await top();
  await page.keyboard.press("Control+Shift+ArrowUp");
  await expect.poll(top).toBeLessThan(last);
  await page.keyboard.press("Control+Shift+ArrowDown");
  await expect.poll(top).toBe(last);
  await page.keyboard.press("Control+Shift+U");
  await expect(page.getByTestId("block-copy-command")).toBeFocused();
  await page.keyboard.press("Escape");
  await expect(chosen).toHaveCount(0);
  await expect(box(page)).toBeFocused();
});

test("folding long output hides it and unfolding gives back every line", async ({ page }) => {
  await start(page);
  await run(page, "echo avant");
  await run(page, "big 300");
  await run(page, "echo apres");
  await expect.poll(async () => bigLines(await text(page)).length).toBe(300);
  const chooseBig = async () => {
    await page.keyboard.press("Control+Shift+ArrowUp");
    await page.keyboard.press("Control+Shift+ArrowUp");
    await expect(page.getByTestId("block-fold")).toBeVisible();
  };
  await chooseBig();
  await page.getByTestId("block-fold").click();
  await expect.poll(async () => (await folded(page)).length).toBe(1);
  await expect.poll(async () => bigLines(await text(page))).toEqual([]);
  expect(await text(page)).toMatch(/300 lines folded/);
  expect(await text(page)).toContain("echo avant");
  expect(await text(page)).toContain("echo apres");

  // The choice was given up after folding: from the bottom, two blocks up is the folded one again.
  await chooseBig();
  await page.getByTestId("block-fold").click();
  await expect.poll(async () => (await folded(page)).length).toBe(0);
  await expect.poll(async () => bigLines(await text(page))).toEqual(EXPECTED);
  const after = await text(page);
  expect(after.indexOf("line 300 of 300")).toBeLessThan(after.indexOf("echo apres"));
});

test("the newest block, still on screen, folds too and loses nothing", async ({ page }) => {
  await start(page);
  await run(page, "big 300");
  await page.keyboard.press("Control+Shift+ArrowUp");
  await page.getByTestId("block-fold").click();
  await expect.poll(async () => (await folded(page)).length).toBe(1);
  await expect.poll(async () => bigLines(await text(page))).toEqual([]);
  await expect(box(page)).toBeVisible();
  await page.keyboard.press("Control+Shift+ArrowUp");
  await page.getByTestId("block-fold").click();
  await expect.poll(async () => bigLines(await text(page))).toEqual(EXPECTED);
});

test("cmd refuses to fold output still on screen, says why and offers the side view", async ({ page }) => {
  await start(page, "cmd");
  await run(page, "big 10");
  await page.keyboard.press("Control+Shift+ArrowUp");
  const fold = page.getByTestId("block-fold");
  await expect(fold).toHaveAttribute("aria-disabled", "true");
  await expect(fold).toHaveAttribute("aria-label", "cmd cannot fold output still on screen: open it in a side view");
  await fold.click({ force: true });
  expect(await folded(page)).toEqual([]);
  expect(await text(page)).toContain("line 5 of 10");
  await page.keyboard.press("Control+Shift+ArrowUp");
  await page.getByTestId("block-output").click();
  await expect(page.getByTestId("output-sheet")).toContainText("line 10 of 10");
});

test("the command stays visible at the top while its long output is on screen", async ({ page }) => {
  await start(page);
  await run(page, "big 300");
  await expect(page.getByTestId("sticky-command")).toContainText("big 300");
});
