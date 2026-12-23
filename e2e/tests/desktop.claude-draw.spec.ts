// The terminal of a Claude Code session is drawn, at the normal size and over its whole pane, wherever
// it is shown: Sessions (with and
// without the details, alone or beside another), or a pane of the Terminals view. On the PACKAGED app with the fake Claude,
// at the scale factors of a Windows screen. Screenshots are taken by the window itself: a viewport
// emulated by Playwright draws WebGL at the wrong size, which no user sees.
import { _electron as electron, expect } from "@playwright/test";
import type { ElectronApplication, Locator, Page } from "@playwright/test";
import { writeFileSync } from "node:fs";
import path from "node:path";
import { launchApp, projectRoot } from "./support/desktop";
import { openShell, run, test } from "./support/drive";
import { openClaude, sessions } from "./support/claude";

const launch = async (scale: number) => {
  const original = electron.launch.bind(electron);
  electron.launch = (options) => original({ ...options, args: [`--force-device-scale-factor=${scale}`] });
  try {
    return await launchApp({ env: { FAKE_CLAUDE_SCENARIO: "simple", FAKE_CLAUDE_SPEED: "4" } });
  } finally {
    electron.launch = original;
  }
};

/** Pixels that are not the background in the top right quarter of the terminal, as the window paints it. */
async function painted(app: ElectronApplication, screen: Locator): Promise<number> {
  const box = (await screen.boundingBox())!;
  const rect = { x: Math.ceil(box.x + box.width / 2), y: Math.ceil(box.y), width: Math.floor(box.width / 2) - 24, height: Math.floor(box.height / 2) };
  return app.evaluate(async ({ BrowserWindow }, area) => {
    const pixels = (await BrowserWindow.getAllWindows()[0]!.webContents.capturePage(area)).toBitmap();
    // The last pixel of the area is empty background: nothing is printed that far down the quarter.
    const ground = pixels.subarray(pixels.length - 4);
    let count = 0;
    for (let i = 0; i < pixels.length; i += 4) if (Math.abs(pixels[i]! - ground[0]!) + Math.abs(pixels[i + 1]! - ground[1]!) + Math.abs(pixels[i + 2]! - ground[2]!) > 60) count++;
    return count;
  }, rect);
}

async function measure(page: Page, screen: Locator, id: string) {
  const cols = await page.evaluate((i) => (window as unknown as { __szpTest: { terminalView(i: string): { cols: number } } }).__szpTest.terminalView(i).cols, id);
  return screen.evaluate((element, columns) => {
    const drawn = element.querySelector(".xterm-screen")!.getBoundingClientRect();
    const pane = element.getBoundingClientRect();
    const canvas = [...element.querySelectorAll<HTMLCanvasElement>(".xterm-screen canvas")].find((c) => !c.classList.contains("xterm-link-layer"));
    const size = canvas?.getBoundingClientRect();
    return {
      cell: drawn.width / columns,
      wide: (size?.width ?? 0) / pane.width,
      high: (size?.height ?? 0) / pane.height,
      backing: canvas && size ? canvas.width / (size.width * devicePixelRatio) : 0,
    };
  }, cols);
}

/** Every requirement at once, asked again until the layout has settled. */
async function drawn(app: ElectronApplication, page: Page, screen: Locator, id: string, cell: number, label: string): Promise<void> {
  await expect(async () => {
    const found = await measure(page, screen, id);
    expect(Math.abs(found.cell / cell - 1), `${label}: cell ${found.cell} px against ${cell} px`).toBeLessThan(0.1);
    expect(found.wide, `${label}: canvas over pane, width`).toBeGreaterThan(0.95);
    expect(found.high, `${label}: canvas over pane, height`).toBeGreaterThan(0.95);
    expect(Math.abs(found.backing - 1), `${label}: backing size over CSS size times the scale`).toBeLessThan(0.01);
    expect(await painted(app, screen), `${label}: pixels in the top right quarter`).toBeGreaterThan(200);
  }).toPass({ timeout: 15_000 });
}

/** The Sessions view, wide (details put away) or narrow (with them): two sizes of the same terminal. */
async function sessionsView(page: Page, details: boolean): Promise<void> {
  await openClaude(page, "sessions");
  const toggle = page.getByTestId("toggle-session-details");
  if ((await toggle.getAttribute("aria-pressed")) !== String(details)) await toggle.click();
  await expect(page.getByTestId("session-details")).toHaveCount(details ? 1 : 0);
}

const size = (app: ElectronApplication, width: number, height: number) =>
  app.evaluate(({ BrowserWindow }, to) => {
    const window = BrowserWindow.getAllWindows()[0]!;
    window.unmaximize();
    window.setContentSize(to[0]!, to[1]!);
  }, [width, height]);

for (const scale of [1, 1.25, 1.5, 2]) {
  test(`at scale ${scale}, a Claude session's terminal is drawn and takes the keyboard`, async () => {
    test.setTimeout(120_000);
    const szp = await launch(scale);
    const { app, page } = szp;
    try {
      await size(app, 1200, 700);
      expect(await page.evaluate(() => devicePixelRatio)).toBe(scale);

      // The control: an ordinary terminal.
      const shell = await openShell(page, "powershell");
      await run(page, "'-' * 500");
      const control = page.locator(`[data-terminal-id="${shell}"] [data-testid=terminal-screen]`);
      const cell = (await measure(page, control, shell)).cell;
      await drawn(app, page, control, shell, cell, "PowerShell pane");

      await openClaude(page);
      await page.getByTestId("new-session-button").click();
      await page.getByTestId("first-prompt").fill("do the work");
      await page.getByTestId("start-session").click();
      await expect.poll(async () => (await sessions(page))[0]?.state.value, { timeout: 30_000 }).toBe("done");
      const id = (await sessions(page))[0]!.terminalId!;
      const terminalText = () => page.evaluate((i) => (window as unknown as { __szpTest: { terminalText(i: string): string } }).__szpTest.terminalText(i), id);
      // What was printed before the view could attach is there, and what came after.
      await expect.poll(terminalText).toContain("Claude Code (fake)");
      await expect.poll(terminalText).toContain("I added hello.txt");

      const claude = page.getByTestId("view-claude").getByTestId("terminal-screen");
      await sessionsView(page, false);
      // A click gives it the keyboard; what is typed reaches the program, which answers.
      await claude.click();
      await expect(claude.locator(".xterm-helper-textarea")).toBeFocused();
      await page.keyboard.type("z".repeat(250));
      await expect.poll(terminalText).toContain("zzzzzzzzzz");
      await drawn(app, page, claude, id, cell, "Sessions, wide");
      await sessionsView(page, true);
      await drawn(app, page, claude, id, cell, "Sessions, with details");
      const png = await app.evaluate(async ({ BrowserWindow }) => (await BrowserWindow.getAllWindows()[0]!.webContents.capturePage()).toPNG().toString("base64"));
      writeFileSync(path.join(projectRoot, "e2e/shots", `claude-draw-focus-${scale}.png`), Buffer.from(png, "base64"));
      await openClaude(page, "dashboard");
      await openClaude(page, "timeline");
      await sessionsView(page, false);
      await drawn(app, page, claude, id, cell, "wide again");
      await size(app, 1040, 620);
      await drawn(app, page, claude, id, cell, "wide, smaller window");
      await size(app, 1200, 700);
      await sessionsView(page, true);
      await drawn(app, page, claude, id, cell, "with details after a resize");

      await page.getByTestId("rail-terminals").click();
      await drawn(app, page, control, shell, cell, "PowerShell pane, back");
      await sessionsView(page, true);
      await drawn(app, page, claude, id, cell, "with details, back");

      await sessionsView(page, false);
      await claude.click();
      await page.keyboard.press("Enter");
      await expect.poll(terminalText, { timeout: 30_000 }).toContain("You asked: zzzz");

      // A second session, from the "+" menu: it has a pane of its own, lends its terminal to the view
      // and gets it back.
      await page.getByTestId("rail-terminals").click();
      await page.getByTestId("new-menu").click();
      await page.getByTestId("new-claude").click();
      await page.getByTestId("first-prompt").fill("do the work");
      await page.getByTestId("start-session").click();
      await expect.poll(async () => (await sessions(page)).filter((s) => s.state.value === "done").length, { timeout: 30_000 }).toBe(2);
      const second = (await sessions(page)).find((s) => s.terminalId !== id)!;
      const pane = page.locator(`[data-terminal-id="${second.terminalId}"] [data-testid=terminal-screen]`);
      // Its input line, wide enough to reach the right half of the pane.
      await pane.click();
      await page.keyboard.type("y".repeat(250));
      await drawn(app, page, pane, second.terminalId!, cell, "pane of the second session");
      await sessionsView(page, true);
      // Both side by side: the first session is pinned beside the one just opened.
      const first = (await sessions(page)).find((s) => s.terminalId === id)!;
      await page.locator(`[data-testid=mini-pin][data-session="${first.id}"]`).click();
      await expect(page.getByTestId("session-cell")).toHaveCount(2);
      const lent = page.locator(`[data-testid=session-cell][data-session="${second.id}"] [data-testid=terminal-screen]`);
      await drawn(app, page, lent, second.terminalId!, cell, "lent to the view");
      await drawn(app, page, page.locator(`[data-testid=session-cell][data-session="${first.id}"] [data-testid=terminal-screen]`), id, cell, "beside it");
      await page.getByTestId("rail-terminals").click();
      await drawn(app, page, pane, second.terminalId!, cell, "given back to its pane");
      expect(szp.problems, "console errors and page errors").toEqual([]);
    } finally {
      await szp.close();
    }
  });
}
