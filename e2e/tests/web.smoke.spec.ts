// SPEC 7.2, 11 and 14.5: the app opens empty and calm, in both themes and both languages, without a
// console error, and one click gives a terminal.
import { expect, test } from "@playwright/test";
import path from "node:path";
import { axeViolations, collectConsoleErrors, LANGUAGES, openApp, shots, terminalIds, terminalText, THEMES } from "./support/web";

for (const theme of THEMES) {
  for (const language of LANGUAGES) {
    test(`starts empty, ${theme}, ${language}`, async ({ page }) => {
      const problems = collectConsoleErrors(page);
      await openApp(page, { theme, language });
      await expect(page.getByTestId("start-screen")).toBeVisible();
      await expect(page.getByTestId("start-new")).toBeVisible();
      // Nothing starts by itself, and there is nothing to resume on a first start.
      await expect(page.getByTestId("pane")).toHaveCount(0);
      expect(await terminalIds(page)).toEqual([]);
      await expect(page.getByTestId("start-resume")).toHaveCount(0);
      await page.screenshot({ path: path.join(shots, `start-${theme}-${language}.png`) });
      expect(await axeViolations(page), "accessibility").toEqual([]);
      expect(problems).toEqual([]);
    });
  }
}

test("the two languages do not show the same words", async ({ browser, baseURL }) => {
  const words: string[] = [];
  for (const language of LANGUAGES) {
    const context = await browser.newContext({ baseURL: baseURL! });
    const page = await context.newPage();
    await openApp(page, { language });
    words.push(await page.getByTestId("start-screen").innerText());
    await context.close();
  }
  expect(words[0]).not.toBe(words[1]);
});

test("one click opens a terminal that answers", async ({ page }) => {
  const problems = collectConsoleErrors(page);
  await openApp(page);
  await page.getByTestId("start-new").click();
  await expect(page.getByTestId("pane")).toHaveCount(1);
  await expect.poll(async () => (await terminalIds(page)).length).toBe(1);
  const [id] = await terminalIds(page);
  const box = page.getByTestId("input-box");
  await expect(box).toBeVisible();
  await box.click();
  await page.keyboard.insertText("echo été déjà là €");
  await page.keyboard.press("Enter");
  // Once on the command line and once as its output.
  await expect.poll(async () => (await terminalText(page, id!)).split("été déjà là €").length - 1).toBeGreaterThanOrEqual(2);
  expect(problems).toEqual([]);
});

test("fits a 1000 by 600 window", async ({ page }) => {
  const problems = collectConsoleErrors(page);
  await openApp(page, { size: { width: 1000, height: 600 } });
  await page.getByTestId("start-new").click();
  await expect(page.getByTestId("pane")).toHaveCount(1);
  expect(await page.evaluate(() => [document.documentElement.scrollWidth, document.documentElement.scrollHeight])).toEqual([1000, 600]);
  await page.screenshot({ path: path.join(shots, "terminal-1000x600.png") });
  expect(problems).toEqual([]);
});
