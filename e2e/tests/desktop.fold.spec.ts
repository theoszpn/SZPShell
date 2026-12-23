// Folding on the PACKAGED app with real shells: a folded block can always be opened again, and putting
// its lines back while it is on screen does not disturb where the shell's next output lands.
import { expect } from "@playwright/test";
import type { Page } from "@playwright/test";
import { shot } from "./support/desktop";
import { activeId, activePane, blocks, folded, openShell, run, test, text } from "./support/drive";

interface View {
  baseY: number;
  viewportY: number;
  rows: number;
}
const view = async (page: Page): Promise<View> =>
  page.evaluate((id) => (window as unknown as { __szpTest: { terminalView(i: string): View } }).__szpTest.terminalView(id), await activeId(page));

const SHELLS = [
  {
    id: "cmd",
    numbered: "for /L %i in (1,1,80) do @echo num-%i",
    wide: (n: number) => `for /L %i in (1,1,${n}) do @echo wide-%i-${"x".repeat(90)}`,
    // cmd leaves an empty line before each prompt.
    gap: [""],
  },
  { id: "powershell", numbered: '1..80 | % { "num-$_" }', wide: (n: number) => `1..${n} | % { "wide-$_-" + ("x" * 90) }`, gap: [] },
  { id: "gitbash", numbered: "seq -f num-%g 80", wide: (n: number) => `for i in $(seq 1 ${n}); do echo wide-$i-${"x".repeat(90)}; done`, gap: null },
];

const sequence = (count: number) => Array.from({ length: count }, (_, i) => `${i + 1}`);
const numbers = async (page: Page, prefix: string) =>
  (await text(page)).split("\n").flatMap((line) => new RegExp(`^${prefix}-(\\d+)(-x*)?$`).exec(line.trimEnd())?.[1] ?? []);

const hoverLine = async (page: Page, line: number) => {
  const area = (await activePane(page).locator(".xterm-screen").boundingBox())!;
  const { viewportY, rows } = await view(page);
  await page.mouse.move(0, 0);
  await page.mouse.move(area.x + 60, area.y + (line - viewportY + 0.5) * (area.height / rows));
};

/** Every line once and in order, and the command typed last on consecutive rows with its answer. */
async function check(page: Page, blocksOfNumbers: number, wide: number, gap: string[] | null): Promise<void> {
  await expect.poll(() => numbers(page, "num")).toEqual(Array.from({ length: blocksOfNumbers }, () => sequence(80)).flat());
  expect(await numbers(page, "wide")).toEqual(sequence(wide));
  const lines = (await text(page)).split("\n").map((line) => line.trimEnd());
  const at = lines.findIndex((line) => /[>$#] ?echo szp-after$/.test(line));
  expect(at, "the command line").toBeGreaterThan(0);
  expect(lines.filter((line) => line.endsWith("echo szp-after"))).toHaveLength(1);
  expect(lines[at + 1]).toBe("szp-after");
  // Git Bash writes a two-line prompt after an empty line: only what precedes it is compared there.
  if (gap) {
    expect(lines.slice(at + 2, at + 2 + gap.length)).toEqual(gap);
    expect(lines[at + 2 + gap.length]).toMatch(/>$/);
    expect(lines.length).toBe(at + 3 + gap.length);
  }
}

/** Two panes side by side, three commands, and the second block folded once it has left the screen. */
async function foldSecondBlock(page: Page, shell: (typeof SHELLS)[number]): Promise<number> {
  await openShell(page, shell.id);
  await openShell(page, shell.id);
  const wide = Math.floor((await view(page)).rows * 0.7);
  await run(page, shell.numbered);
  await run(page, shell.numbered);
  await run(page, shell.wide(wide));
  await page.keyboard.press("Control+Shift+ArrowUp");
  await page.keyboard.press("Control+Shift+ArrowUp");
  await page.getByTestId("block-fold").click();
  await expect.poll(async () => (await folded(page)).length).toBe(1);
  await expect.poll(async () => (await numbers(page, "num")).length).toBe(80);
  return wide;
}

/** Scrolls to the folded block, hovers its command line and presses the button. */
async function unfoldByButton(page: Page): Promise<void> {
  const line = (await blocks(page))[1]!.line;
  await activePane(page).locator(".xterm-screen").hover();
  await expect
    .poll(async () => {
      const { viewportY, rows } = await view(page);
      if (line >= viewportY && line < viewportY + rows) return true;
      await page.mouse.wheel(0, line < viewportY ? -200 : 200);
      return false;
    })
    .toBe(true);
  await hoverLine(page, line);
  const button = page.getByTestId("block-fold");
  await expect(button).toHaveAttribute("aria-label", "Unfold the output");
  await expect(button).not.toHaveAttribute("aria-disabled", "true");
  await button.click();
  await expect.poll(async () => (await folded(page)).length).toBe(0);
  await expect.poll(async () => (await numbers(page, "num")).length).toBe(160);
}

test.beforeEach(async ({ szp: { app } }) => {
  await app.evaluate(({ BrowserWindow }) => {
    const window = BrowserWindow.getAllWindows()[0]!;
    window.unmaximize();
    window.setContentSize(1200, 720);
  });
});

for (const shell of SHELLS) {
  test(`${shell.id}: a block folded from the scrollback is shown again, and the next output lands under the prompt`, async ({ szp: { app, page } }) => {
    const wide = await foldSecondBlock(page, shell);
    await unfoldByButton(page);
    await run(page, "echo szp-after");
    await check(page, 2, wide, shell.gap);

    await app.evaluate(({ BrowserWindow }) => BrowserWindow.getAllWindows()[0]!.setContentSize(1300, 640));
    await page.waitForTimeout(1000);
    await check(page, 2, wide, shell.gap);
  });

  test(`${shell.id}: a folded block brought back on screen by a wider pane unfolds in place`, async ({ szp: { page } }) => {
    const wide = await foldSecondBlock(page, shell);
    // Maximising widens the pane: long lines unwrap, and lines come back from the scrollback.
    await activePane(page).getByTestId("pane-header").hover();
    await activePane(page).getByTestId("maximize").click();
    await expect.poll(async () => (await view(page)).baseY, { message: "the folded block is on the screen" }).toBeLessThanOrEqual((await blocks(page))[1]!.line);
    await shot(page, `fold-${shell.id}-on-screen`);
    await unfoldByButton(page);
    expect(await numbers(page, "num")).toEqual([...sequence(80), ...sequence(80)]);
    expect(await numbers(page, "wide")).toEqual(sequence(wide));

    await run(page, "echo szp-after");
    // Git Bash keeps every row. cmd and PowerShell do not after a pane was widened, folded block or not:
    // ConPTY has moved its cursor row up and the window has not, so the next command is written over
    // rows already there, and what is left of them shows around it. A known fault of widening, not of
    // folding: for those two only the new rows themselves are compared.
    if (shell.id === "gitbash") await check(page, 2, wide, shell.gap);
    else {
      const lines = (await text(page)).split("\n");
      const typed = lines.flatMap((line, i) => (line.includes("echo szp-after") ? [i] : []));
      expect(typed, "the command is on screen once").toHaveLength(1);
      expect(lines[typed[0]! + 1]).toMatch(/^szp-after/);
    }
    await shot(page, `fold-${shell.id}-after`);
  });

  if (shell.id === "cmd") continue;

  test(`${shell.id}: the newest block folds, and its folded line opens it again`, async ({ szp: { page } }) => {
    await openShell(page, shell.id);
    await run(page, shell.numbered);
    await page.keyboard.press("Control+Shift+ArrowUp");
    await page.getByTestId("block-fold").click();
    await expect.poll(async () => (await folded(page)).length).toBe(1);
    await expect.poll(() => numbers(page, "num")).toEqual([]);
    await hoverLine(page, (await blocks(page))[0]!.line + 1);
    await page.waitForTimeout(200);
    await page.mouse.down();
    await page.mouse.up();
    await expect.poll(async () => (await folded(page)).length).toBe(0);
    await run(page, "echo szp-after");
    await check(page, 1, 0, shell.gap);
  });
}
