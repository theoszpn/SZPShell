// A folded block can always be opened again (docs/PROOFS.md (d)): in place where the window can be
// rebuilt exactly, beside the terminal otherwise. The simulated cmd has no clear-screen key to use.
import { expect } from "@playwright/test";
import type { Page } from "@playwright/test";
import { activeId, activePane, blocks, box, folded, newTerminal, openApp, run, shots, test, text, THEMES, type Theme } from "./support/web";

interface View {
  baseY: number;
  viewportY: number;
  rows: number;
}
const view = async (page: Page): Promise<View> =>
  page.evaluate((id) => (window as unknown as { __szpTest: { terminalView(i: string): View } }).__szpTest.terminalView(id), await activeId(page));

const numbered = (all: string, total: number) => all.split("\n").filter((line) => new RegExp(`^line \\d+ of ${total}$`).test(line));
const wanted = (total: number) => Array.from({ length: total }, (_, i) => `line ${i + 1} of ${total}`);

/** The middle of a buffer line that is on screen. */
async function point(page: Page, line: number): Promise<{ x: number; y: number }> {
  const area = (await activePane(page).locator(".xterm-screen").boundingBox())!;
  const { viewportY, rows } = await view(page);
  return { x: area.x + 40, y: area.y + (line - viewportY + 0.5) * (area.height / rows) };
}

const hover = async (page: Page, line: number) => {
  await page.mouse.move(0, 0);
  const at = await point(page, line);
  await page.mouse.move(at.x, at.y);
};

/** A long block in cmd, more output after it, and that block folded from the scrollback. */
async function foldedInCmd(page: Page, theme: Theme = "light"): Promise<void> {
  await openApp(page, { theme, size: { width: 1100, height: 600 } });
  await newTerminal(page, "cmd");
  await run(page, "big 80");
  await run(page, "big 40");
  await page.keyboard.press("Control+Shift+ArrowUp");
  await page.keyboard.press("Control+Shift+ArrowUp");
  await page.getByTestId("block-fold").click();
  await expect.poll(async () => (await folded(page)).length).toBe(1);
  await expect.poll(async () => numbered(await text(page), 80)).toEqual([]);
}

/** A taller window takes lines back from the scrollback: the folded block is on the live screen again. */
async function bringOnScreen(page: Page): Promise<void> {
  await page.setViewportSize({ width: 1100, height: 1500 });
  await expect.poll(async () => (await view(page)).baseY).toBeLessThan((await blocks(page))[0]!.line + 1);
}

for (const theme of THEMES) {
  test(`cmd: a folded block that came back on screen unfolds in place (${theme})`, async ({ page }) => {
    await foldedInCmd(page, theme);
    await bringOnScreen(page);
    await hover(page, (await blocks(page))[0]!.line);
    const button = page.getByTestId("block-fold");
    await expect(button).toHaveAttribute("aria-label", "Unfold the output");
    await expect(button).not.toHaveAttribute("aria-disabled", "true");
    await page.screenshot({ path: `${shots}/fold-cmd-on-screen-${theme}.png` });
    await button.click();
    await expect.poll(async () => numbered(await text(page), 80)).toEqual(wanted(80));
    expect(await folded(page)).toEqual([]);
    expect(numbered(await text(page), 40)).toEqual(wanted(40));

    await run(page, "echo apres-tout");
    const lines = (await text(page)).split("\n");
    const at = lines.findIndex((line) => line.endsWith(">echo apres-tout"));
    expect(at).toBeGreaterThan(0);
    expect(lines.slice(at + 1, at + 3)).toEqual(["apres-tout", expect.stringMatching(/>$/)]);
    expect(lines.filter((line) => line.endsWith(">echo apres-tout"))).toHaveLength(1);
  });
}

test("cmd: while a command runs, the same button and the folded line open the output beside", async ({ page }) => {
  await foldedInCmd(page);
  await run(page, "sleep 60", { wait: false });
  const summary = (await blocks(page))[0]!.line + 1;
  await page.keyboard.press("Control+Shift+ArrowUp");
  await page.keyboard.press("Control+Shift+ArrowUp");
  await page.keyboard.press("Control+Shift+ArrowUp");
  const button = page.getByTestId("block-fold");
  await expect(button).toHaveAttribute("aria-label", "Show the folded output beside the terminal");
  await expect(button).not.toHaveAttribute("aria-disabled", "true");

  const sheet = page.getByTestId("output-sheet");
  const inSheet = async () => numbered((await sheet.locator("pre").last().innerText()).replace(/\r/g, ""), 80);
  await button.click();
  await expect.poll(inSheet).toEqual(wanted(80));
  await expect(sheet.locator("pre").first()).toBeInViewport({ ratio: 1 });
  await page.screenshot({ path: `${shots}/fold-side-view.png`, animations: "disabled" });
  await page.keyboard.press("Escape");
  await expect(sheet).toHaveCount(0);

  const at = await point(page, summary);
  await page.mouse.move(at.x, at.y);
  await expect(activePane(page).locator("[title='Show the folded output beside the terminal']:not(button)")).toHaveCount(1);
  await page.mouse.down();
  await page.mouse.up();
  await expect.poll(inSheet).toEqual(wanted(80));
  expect(await folded(page)).toHaveLength(1);
});

test("clicking the folded line unfolds in place", async ({ page }) => {
  await foldedInCmd(page);
  await bringOnScreen(page);
  await expect(box(page)).toBeVisible();
  const at = await point(page, (await blocks(page))[0]!.line + 1);
  await page.mouse.move(at.x, at.y);
  await page.waitForTimeout(100);
  await page.mouse.down();
  await page.mouse.up();
  await expect.poll(async () => numbered(await text(page), 80)).toEqual(wanted(80));
  await expect(page.getByTestId("output-sheet")).toHaveCount(0);
});
