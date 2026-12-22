// SPEC 14.3: the window reloads during a running command and nothing is lost.
import { expect } from "@playwright/test";
import { box, blocks, finished, openShell, run, submit, terminalState, test, text } from "./support/drive";
import { SHELLS } from "./support/shells";

const ALL = Array.from({ length: 40 }, (_, i) => `tick-${i + 1}-of-40`);

for (const shell of SHELLS) {
  test.describe(shell.name, () => {
    test("output continues across a reload, with nothing lost or doubled, and blocks come back", async ({ szp: { page } }) => {
      await openShell(page, shell.id);
      await run(page, shell.print("avant rechargement"));
      const previous = await submit(page, shell.ticks(40, 250));
      await expect.poll(() => text(page), { timeout: 20_000 }).toContain("tick-4-of-40");
      await page.reload();
      await page.waitForFunction(() => "__szpTest" in window);
      await expect(page.getByTestId("pane")).toHaveCount(1);
      await expect.poll(() => terminalState(page)).toBe("running");
      await expect(page.getByTestId("running-line")).toBeVisible();
      await finished(page, previous);
      await expect.poll(() => text(page)).toContain("TICK DONE");
      const seen = (await text(page)).split("\n").filter((l) => /^tick-\d+-of-40\s*$/.test(l)).map((l) => l.trim());
      expect(seen).toEqual(ALL);
      const commands = (await blocks(page)).map((b) => b.command);
      expect(commands).toEqual([shell.print("avant rechargement"), shell.ticks(40, 250)]);
      await run(page, shell.print("apres rechargement"));
    });

    test("a command can still be stopped after a reload", async ({ szp: { page } }) => {
      await openShell(page, shell.id);
      const previous = await submit(page, shell.wait);
      await expect.poll(() => text(page), { timeout: 20_000 }).toMatch(shell.waiting);
      await page.reload();
      await page.waitForFunction(() => "__szpTest" in window);
      await expect(page.getByTestId("running-line")).toBeVisible({ timeout: 15_000 });
      await page.getByTestId("stop").click();
      const block = await finished(page, previous, 10_000);
      expect(block.state).toBe(shell.family === "cmd" ? "unknown" : "stopped");
      await expect(box(page)).toBeVisible();
    });
  });
}
