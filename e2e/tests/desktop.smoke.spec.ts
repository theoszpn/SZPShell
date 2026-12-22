// The packaged app starts (SPEC 14.3 and 4, Security): its own data folder, its title, nothing
// started by itself, nothing asked of the network.
import { expect, test } from "@playwright/test";
import type { Page } from "@playwright/test";
import path from "node:path";
import { externalRequests, launchApp, shot } from "./support/desktop";

test("the packaged app starts, empty and offline", async () => {
  const { app, page, userData, problems, close } = await launchApp();
  try {
    await expect(page.getByTestId("start-screen")).toBeVisible();
    await expect(page).toHaveTitle("SZPShell");
    expect(await app.evaluate(({ BrowserWindow }) => BrowserWindow.getAllWindows().map((w) => w.getTitle()))).toEqual(["SZPShell"]);
    // The test runs on its own data, never on the user's.
    expect(path.resolve(await app.evaluate(({ app: a }) => a.getPath("userData")))).toBe(path.resolve(userData));
    await page.waitForFunction(() => "__szpTest" in window);
    expect(await page.evaluate(() => (window as unknown as { __szpTest: { terminalIds(): string[] } }).__szpTest.terminalIds())).toEqual([]);
    // Loaded again with the listeners in place: errors of the very start are caught too.
    await page.reload();
    await expect(page.getByTestId("start-screen")).toBeVisible();
    await shot(page, "desktop-start");
    expect(problems).toEqual([]);
    expect(await externalRequests(app)).toEqual([]);
  } finally {
    await close();
  }
});

/** The text of the active terminal, as the test helpers report it. */
const screenText = (page: Page) =>
  page.evaluate(() => {
    const helpers = (window as unknown as { __szpTest: { activeTerminalId(): string | null; terminalText(id: string): string } }).__szpTest;
    return helpers.terminalText(helpers.activeTerminalId() ?? "");
  });

async function runFromBox(page: Page, command: string): Promise<void> {
  await page.getByTestId("start-new").click();
  await expect(page.getByTestId("pane")).toHaveCount(1);
  const box = page.getByTestId("input-box");
  await expect(box).toBeVisible({ timeout: 30_000 });
  await box.click();
  await page.keyboard.insertText(command);
  await page.keyboard.press("Enter");
}

test("one click opens a real shell that runs what was typed", async () => {
  const { page, startFolder, problems, close } = await launchApp();
  try {
    // The sum is computed by the shell, so its result proves that the command ran.
    await runFromBox(page, 'Write-Output "total $(40 + 2) été à Noël €"');
    await expect.poll(() => screenText(page), { timeout: 30_000 }).toContain("total 42 été à Noël €");
    // In the invented folder, not in the user's home.
    expect(await screenText(page)).toContain(`PS ${startFolder}>`);
    await shot(page, "desktop-powershell");
    expect(problems).toEqual([]);
  } finally {
    await close();
  }
});

// SPEC 6.3: what runs is exactly what was displayed. The command line the shell echoes is what the
// user reads afterwards, so it must show the characters that were typed.
test("the echoed command line keeps characters outside the console code page", async () => {
  const { page, close } = await launchApp();
  try {
    await runFromBox(page, "Write-Output 'fin € œ Ω é'");
    // The output line comes after the command line: wait for it, then read the command line.
    await expect.poll(() => screenText(page), { timeout: 30_000 }).toMatch(/^fin € œ Ω é$/m);
    expect(await screenText(page)).toContain("Write-Output 'fin € œ Ω é'");
  } finally {
    await close();
  }
});
