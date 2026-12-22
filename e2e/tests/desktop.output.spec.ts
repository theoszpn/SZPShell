// SPEC 6.9 on the packaged app: much output, typing latency, many terminals.
import { expect } from "@playwright/test";
import type { Page } from "@playwright/test";
import { activePane, box, finished, focusTerminal, longestStall, openShell, submit, terminalState, test, text, watchStalls } from "./support/drive";
import { SHELLS } from "./support/shells";

const powershell = SHELLS.find((s) => s.id === "powershell")!;

test("100 MB of output does not freeze the window", async ({ szp: { page } }) => {
  test.setTimeout(900_000);
  await openShell(page, "powershell");
  await watchStalls(page);
  const started = Date.now();
  const previous = await submit(page, powershell.flood(100));
  await finished(page, previous, 800_000);
  const stall = await longestStall(page);
  console.log(`100 MB in ${((Date.now() - started) / 1000).toFixed(1)} s, longest stall of the page ${stall} ms`);
  await expect.poll(() => text(page)).toMatch(/FLOOD DONE \d+ lines/);
  expect(stall).toBeLessThan(1000);
});

test("Ctrl+C during 100 MB brings the prompt back within 5 seconds", async ({ szp: { page } }) => {
  test.setTimeout(300_000);
  await openShell(page, "powershell");
  await submit(page, powershell.flood(100));
  await expect.poll(() => text(page), { timeout: 30_000, intervals: [250] }).toContain("flood 00000");
  await focusTerminal(page);
  const pressed = Date.now();
  await page.keyboard.press("Control+c");
  await expect.poll(() => terminalState(page), { timeout: 60_000, intervals: [50] }).toBe("prompt");
  await expect(box(page)).toBeVisible();
  const elapsed = Date.now() - pressed;
  console.log(`Ctrl+C during a flood: prompt back in ${elapsed} ms`);
  expect(elapsed).toBeLessThan(5000);
  expect(await text(page)).not.toContain("FLOOD DONE");
});

const median = (values: number[]) => [...values].sort((a, b) => a - b)[Math.floor(values.length / 2)]!;

/** From the key press to the character being there, measured inside the page. */
async function latency(page: Page, where: "box" | "plain"): Promise<number[]> {
  const times: number[] = [];
  for (let i = 0; i < 30; i++) {
    const character = "abcdefghij"[i % 10]!;
    await page.evaluate(
      ([mode]) => {
        const w = window as unknown as { __echo: Promise<number>; __szpTest: { activeTerminalId(): string; terminalText(id: string): string } };
        const id = w.__szpTest.activeTerminalId();
        const read = () => (mode === "box" ? (document.querySelector<HTMLTextAreaElement>("[data-testid=pane][data-active] [data-testid=input-box]")?.value ?? "") : w.__szpTest.terminalText(id));
        const before = read().length;
        w.__echo = new Promise<number>((resolve, reject) => {
          window.addEventListener(
            "keydown",
            () => {
              const start = performance.now();
              const look = () => {
                if (read().length > before) resolve(performance.now() - start);
                else if (performance.now() - start > 5000) reject(new Error(`no echo after 5 s in ${mode}: ${JSON.stringify(read().slice(-200))}`));
                else setTimeout(look, 1);
              };
              look();
            },
            { capture: true, once: true },
          );
        });
      },
      [where],
    );
    await page.keyboard.press(character);
    times.push(await page.evaluate(() => (window as unknown as { __echo: Promise<number> }).__echo));
  }
  return times;
}

for (const shell of SHELLS) {
  test(`${shell.name}: typing shows within 50 ms, in the box and in plain mode`, async ({ szp: { page } }) => {
    await openShell(page, shell.id);
    await box(page).click();
    const inBox = await latency(page, "box");
    await box(page).fill("");
    await page.keyboard.press("Control+Shift+M");
    await expect(box(page)).toHaveCount(0);
    await focusTerminal(page);
    const inPlain = await latency(page, "plain");
    console.log(`${shell.name}: key to echo, median of 30: box ${median(inBox).toFixed(1)} ms, plain ${median(inPlain).toFixed(1)} ms`);
    expect(median(inBox)).toBeLessThan(50);
    expect(median(inPlain)).toBeLessThan(50);
  });
}

test("twelve terminals stay responsive while each prints", async ({ szp: { app, page } }) => {
  test.setTimeout(400_000);
  await app.evaluate(({ BrowserWindow }) => BrowserWindow.getAllWindows()[0]!.setSize(1920, 1080));
  await openShell(page, "powershell");
  const count = () => page.getByTestId("input-box").count();
  for (let columns = 2; columns <= 4; columns++) {
    await page.keyboard.press("Control+Shift+D");
    await expect.poll(count, { timeout: 45_000 }).toBe(columns);
  }
  const tops = await page.getByTestId("pane").evaluateAll((panes) => panes.map((p) => p.getAttribute("data-pane-id")!));
  let total = 4;
  for (const id of tops) {
    await page.locator(`[data-pane-id="${id}"] [data-testid=terminal-screen]`).click();
    for (let i = 0; i < 2; i++) {
      await page.keyboard.press("Control+Shift+E");
      total++;
      await expect.poll(count, { timeout: 45_000 }).toBe(total);
    }
  }
  await expect(page.getByTestId("pane")).toHaveCount(12);
  await watchStalls(page);
  const fields = page.getByTestId("input-box");
  const ids = await page.getByTestId("pane").evaluateAll((panes) => panes.map((p) => p.getAttribute("data-pane-id")!));
  for (const id of ids) {
    const field = page.locator(`[data-pane-id="${id}"] [data-testid=input-box]`);
    await field.fill(powershell.ticks(150, 40));
    await field.press("Enter");
  }
  await expect(fields).toHaveCount(12, { timeout: 120_000 });
  const stall = await longestStall(page);
  console.log(`twelve printing terminals: longest stall of the page ${stall} ms`);
  for (const id of ids) {
    await page.locator(`[data-pane-id="${id}"] [data-testid=terminal-screen]`).click();
    await expect.poll(() => text(page)).toContain("TICK DONE");
  }
  await expect(activePane(page)).toBeVisible();
  expect(stall).toBeLessThan(250);
});
