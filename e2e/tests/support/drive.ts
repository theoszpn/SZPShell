// Driving the real window: open a shell, submit from the box, read blocks and terminal text.
import { expect, test as base } from "@playwright/test";
import type { Locator, Page } from "@playwright/test";
import { launchApp, type App, type LaunchOptions } from "./desktop";
import { activeId, appState, blocks, box, terminalState, text, type Block } from "./web";

export * from "./web";

interface Fixtures {
  launch: LaunchOptions;
  szp: App;
}

/** One app per test, closed afterwards; the test fails on any console or page error. */
export const test = base.extend<Fixtures>({
  launch: [{}, { option: true }],
  szp: async ({ launch }, use) => {
    const szp = await launchApp(launch);
    try {
      await use(szp);
      expect(szp.problems, "console errors and page errors").toEqual([]);
    } finally {
      await szp.close();
    }
  },
});

/** Opens one terminal from the menu and waits until its shell is at the prompt with the box. */
export async function openShell(page: Page, profileId: string): Promise<string> {
  const before = await page.getByTestId("pane").count();
  await page.getByTestId("new-menu").click();
  await page.getByTestId(`new-profile-${profileId}`).click();
  await expect(page.getByTestId("pane")).toHaveCount(before + 1);
  try {
    await expect.poll(() => terminalState(page), { message: `${profileId} reaches its prompt`, timeout: 45_000 }).toBe("prompt");
    await expect(box(page)).toBeVisible();
  } catch (error) {
    // A shell that fails only on another machine says why on its screen: put that in the log.
    const state = (await appState(page)).terminals[await activeId(page)];
    throw new Error(`${(error as Error).message}\n--- terminal ---\n${JSON.stringify(state)}\n${await text(page)}`, { cause: error });
  }
  return activeId(page);
}

/** Fills the box and presses Enter. Returns the id of the last block before. */
export async function submit(page: Page, command: string): Promise<string | undefined> {
  await expect(box(page)).toBeVisible({ timeout: 20_000 });
  const previous = (await blocks(page)).at(-1)?.id;
  await box(page).fill(command);
  await box(page).press("Enter");
  return previous;
}

/** Submits and waits for the end of that command. */
export async function run(page: Page, command: string, timeout = 30_000): Promise<Block> {
  const previous = await submit(page, command);
  return finished(page, previous, timeout);
}

export async function finished(page: Page, previous: string | undefined, timeout = 30_000): Promise<Block> {
  let last: Block | undefined;
  await expect
    .poll(
      async () => {
        last = (await blocks(page)).at(-1);
        return last !== undefined && last.id !== previous && last.state !== "running" && (await terminalState(page)) === "prompt";
      },
      { message: "the command ends and the prompt returns", timeout },
    )
    .toBe(true);
  return last!;
}

export const cwd = async (page: Page): Promise<string> => {
  const state = await appState(page);
  return state.terminals[await activeId(page)]?.cwd ?? "";
};

export const terminalScreen = (page: Page): Locator => page.locator("[data-testid=pane][data-active] [data-testid=terminal-screen]");

/** Records the longest time the page's own timer was held up. */
export const watchStalls = (page: Page): Promise<void> =>
  page.evaluate(() => {
    const w = window as unknown as { __stall: number; __stallTimer?: number };
    if (w.__stallTimer) clearInterval(w.__stallTimer);
    let last = performance.now();
    w.__stall = 0;
    w.__stallTimer = window.setInterval(() => {
      const now = performance.now();
      w.__stall = Math.max(w.__stall, now - last - 50);
      last = now;
    }, 50);
  });

export const longestStall = (page: Page): Promise<number> => page.evaluate(() => Math.round((window as unknown as { __stall: number }).__stall));
