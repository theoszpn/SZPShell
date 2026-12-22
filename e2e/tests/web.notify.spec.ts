// Notifications (SPEC 7.6): only for what ends or asks out of sight.
import { expect } from "@playwright/test";
import type { Page } from "@playwright/test";
import { activeId, activePane, box, headerClick, newTerminal, openApp, run, test } from "./support/web";
import { newSession } from "./support/claude";

const notices = (page: Page) => page.evaluate(() => (window as unknown as { __szpTest: { notifications(): Array<{ title: string; body: string; target: { terminalId?: string; sessionId?: string } }> } }).__szpTest.notifications());
const away = (page: Page) => page.getByTestId("rail-settings").click();
const stateOf = async (page: Page, id: string) => page.evaluate((i) => (window as unknown as { __szpTest: { state(): { terminals: Record<string, { state: string }> } } }).__szpTest.state().terminals[i]?.state, id);

async function start(page: Page): Promise<string> {
  await page.clock.install();
  await openApp(page);
  await newTerminal(page);
  return activeId(page);
}
/** Runs `sleep N` and lets it end, `hidden` or in view. */
async function sleep(page: Page, id: string, seconds: number, hidden: boolean): Promise<void> {
  await run(page, `sleep ${seconds}`, { wait: false });
  await expect.poll(() => stateOf(page, id)).toBe("running");
  if (hidden) await away(page);
  await page.clock.fastForward(seconds * 1000 + 100);
  await expect.poll(() => stateOf(page, id)).toBe("prompt");
}

test("a command of more than 15 s ending out of sight notifies, with its command", async ({ page }) => {
  const id = await start(page);
  await sleep(page, id, 16, true);
  await expect.poll(async () => (await notices(page)).length).toBe(1);
  expect((await notices(page))[0]).toMatchObject({ title: "Command finished", body: "sleep 16", target: { terminalId: id } });
});

test("a short command, or one in view, does not", async ({ page }) => {
  const id = await start(page);
  await sleep(page, id, 10, true);
  await page.getByTestId("rail-terminals").click();
  await sleep(page, id, 20, false);
  expect(await notices(page)).toEqual([]);
});

test("can be turned off for one terminal", async ({ page }) => {
  const id = await start(page);
  await headerClick(activePane(page), "pane-more");
  await page.getByTestId("toggle-notifications").click();
  await sleep(page, id, 16, true);
  expect(await notices(page)).toEqual([]);
});

test("can be turned off altogether", async ({ page }) => {
  const id = await start(page);
  await away(page);
  await page.getByRole("switch", { name: "Windows notifications", exact: true }).click();
  await page.getByTestId("rail-terminals").click();
  await sleep(page, id, 16, true);
  expect(await notices(page)).toEqual([]);
});

test("a program asking a question out of sight notifies", async ({ page }) => {
  const id = await start(page);
  await box(page).fill("ask");
  await box(page).press("Enter");
  await expect.poll(() => stateOf(page, id)).toBe("running");
  await away(page);
  await expect.poll(async () => { await page.clock.runFor(500); return (await notices(page)).map((n) => n.title); }).toContain("A program is waiting for an answer");
});

test("a Claude session needing you while you are elsewhere notifies with its target", async ({ page }) => {
  await openApp(page, { query: "claude=permission" });
  await newSession(page);
  await page.getByTestId("rail-settings").click();
  await expect.poll(async () => (await notices(page)).map((n) => n.title), { timeout: 20_000 }).toContain("Claude Code needs you");
  expect((await notices(page)).at(-1)!.target.sessionId).toBeTruthy();
});
