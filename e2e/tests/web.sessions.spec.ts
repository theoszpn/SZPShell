// The Sessions view and what moved around it: the chosen session is marked, up to four side by side,
// the strip and the details can be put away, the top hides by itself, a shell beside a session, the
// dashboard's cards, the panels on the right. Expected values come from app/TESTIDS.md and the
// owner's redesign, written before any run.
import { expect } from "@playwright/test";
import type { Page } from "@playwright/test";
import { activePane, appState, box, newTerminal, openApp, terminalIds, terminalText, test, type OpenOptions } from "./support/web";
import { card, named, newSession, openClaude, sessions } from "./support/claude";

interface View {
  mode: string;
  selected: string | null;
  slots: string[];
  strip: boolean;
  details: boolean;
  autoHide: boolean;
  beside: Record<string, { terminalId: string }>;
}
const view = (page: Page): Promise<View> => page.evaluate(() => (window as unknown as { __szpTest: { claudeView(): View } }).__szpTest.claudeView());

const cells = (page: Page) => page.getByTestId("session-cell");
const cellOf = (page: Page, id: string) => page.locator(`[data-testid=session-cell][data-session="${id}"]`);
const mini = (page: Page, id: string) => page.locator(`[data-testid=mini-card][data-session="${id}"]`);
const pin = (page: Page, id: string) => page.locator(`[data-testid=mini-pin][data-session="${id}"]`);
const shownIds = (page: Page) => cells(page).evaluateAll((all) => all.map((c) => c.getAttribute("data-session")!));
const stripIds = (page: Page) => page.getByTestId("mini-card").evaluateAll((all) => all.map((c) => c.getAttribute("data-session")!));

/** The five sessions of the story, on the Sessions view. */
async function four(page: Page, options: OpenOptions = {}): Promise<void> {
  await openApp(page, { ...options, query: "claude=four" });
  await openClaude(page);
  await expect(page.getByTestId("claude-sessions")).toBeVisible();
  await expect.poll(async () => (await sessions(page)).filter((s) => s.state.value === "needs-you").length).toBe(2);
  await expect(cells(page)).toHaveCount(1);
}

/** Exactly one cell and one strip card are marked, and they are this session. */
async function marked(page: Page, id: string): Promise<void> {
  await expect(page.locator("[data-testid=session-cell][aria-current]")).toHaveCount(1);
  // Nothing inside a cell claims to be the current item: a screen reader would read it on a button.
  await expect(page.locator("[data-testid=session-cell] [aria-current]")).toHaveCount(0);
  await expect(cellOf(page, id)).toHaveAttribute("aria-current", "true");
  await expect(page.locator("[data-testid=mini-card][aria-current]")).toHaveCount(1);
  await expect(mini(page, id)).toHaveAttribute("aria-current", "true");
}

test.describe("views remembered from before the redesign", () => {
  for (const old of ["grid", "focus"]) {
    test(`a stored "${old}" opens Sessions`, async ({ page }) => {
      await page.addInitScript((mode) => {
        if (localStorage.getItem("szpshell.claude-view") === null) localStorage.setItem("szpshell.claude-view", JSON.stringify({ mode, drafts: {} }));
      }, old);
      await openApp(page, { query: "claude=four" });
      await openClaude(page);
      await expect(page.getByTestId("claude-sessions")).toBeVisible();
      expect((await view(page)).mode).toBe("sessions");
      await expect(page.getByTestId("claude-mode-sessions")).toBeVisible();
    });
  }
});

test.describe("choosing, pinning, taking off", () => {
  test("the chosen session is marked in its cell, in the strip and on its dashboard card", async ({ page }) => {
    await four(page);
    const [first] = await shownIds(page);
    await marked(page, first!);
    const [, second] = await stripIds(page);
    await mini(page, second!).click();
    await marked(page, second!);
    await pin(page, first!).click();
    await expect(cells(page)).toHaveCount(2);
    // Pinning does not move the choice.
    await marked(page, second!);
    await cellOf(page, first!).getByTestId("cell-header").click();
    await marked(page, first!);
    await openClaude(page, "dashboard");
    await expect(page.locator("[data-testid=session-card][aria-current]")).toHaveCount(1);
    await expect(card(page, first!)).toHaveAttribute("aria-current", "true");
  });

  test("the keyboard moving into another cell chooses it", async ({ page }) => {
    await four(page);
    const [first] = await shownIds(page);
    const [, second] = await stripIds(page);
    await pin(page, second!).click();
    await marked(page, first!);
    await cellOf(page, second!).locator(".xterm-helper-textarea").focus();
    await marked(page, second!);
  });

  test("a card not on screen takes the chosen cell; the others stay where they are", async ({ page }) => {
    await four(page);
    const all = await stripIds(page);
    for (const id of all.slice(1, 3)) await pin(page, id).click();
    await expect(cells(page)).toHaveCount(3);
    const before = await shownIds(page);
    await cellOf(page, before[1]!).getByTestId("cell-header").click();
    await mini(page, all[4]!).click();
    await expect.poll(() => shownIds(page)).toEqual([before[0], all[4], before[2]]);
    await marked(page, all[4]!);
    // A card already on screen only chooses its cell.
    await mini(page, before[2]!).click();
    await expect.poll(() => shownIds(page)).toEqual([before[0], all[4], before[2]]);
    await marked(page, before[2]!);
  });

  test("taken off from the cell or from the card; the last one cannot be", async ({ page }) => {
    await four(page);
    const all = await stripIds(page);
    await expect(page.getByTestId("cell-unpin")).toHaveCount(0);
    await expect(pin(page, all[0]!)).toHaveCount(0);
    for (const id of all.slice(1, 4)) await pin(page, id).click();
    await expect(cells(page)).toHaveCount(4);
    await expect(pin(page, all[4]!)).toBeDisabled();
    await cellOf(page, all[1]!).getByTestId("cell-unpin").click();
    await expect(cells(page)).toHaveCount(3);
    await expect(cellOf(page, all[1]!)).toHaveCount(0);
    await expect(pin(page, all[4]!)).toBeEnabled();
    await pin(page, all[2]!).click();
    await expect(cells(page)).toHaveCount(2);
    await pin(page, all[3]!).click();
    await expect.poll(() => shownIds(page)).toEqual([all[0]]);
    await expect(page.getByTestId("cell-unpin")).toHaveCount(0);
    await marked(page, all[0]!);
  });

  test("taking off the chosen one chooses a neighbour", async ({ page }) => {
    await four(page);
    const all = await stripIds(page);
    await pin(page, all[1]!).click();
    await mini(page, all[1]!).click();
    await cellOf(page, all[1]!).getByTestId("cell-unpin").click();
    await expect(cells(page)).toHaveCount(1);
    await marked(page, all[0]!);
  });
});

test.describe("putting the strip and the details away", () => {
  const strip = (page: Page) => page.getByTestId("session-strip");
  const details = (page: Page) => page.getByTestId("session-details");

  test("each has its button and its shortcut, and both are remembered after a reload", async ({ page }) => {
    await four(page);
    await expect(strip(page)).toBeVisible();
    await expect(details(page)).toBeVisible();
    const toStrip = page.getByTestId("toggle-session-strip");
    const toDetails = page.getByTestId("toggle-session-details");
    await expect(toStrip).toHaveAttribute("aria-pressed", "true");
    const width = async () => (await cells(page).first().boundingBox())!.width;
    const narrow = await width();
    await toDetails.click();
    await expect(details(page)).toHaveCount(0);
    await expect.poll(width).toBeGreaterThan(narrow);
    await page.keyboard.press("Control+Shift+S");
    await expect(strip(page)).toHaveCount(0);
    await expect(toStrip).toHaveAttribute("aria-pressed", "false");
    await expect(toDetails).toHaveAttribute("aria-pressed", "false");
    await page.reload();
    await openClaude(page);
    await expect(page.getByTestId("claude-sessions")).toBeVisible();
    await expect(cells(page)).toHaveCount(1);
    await expect(strip(page)).toHaveCount(0);
    await expect(details(page)).toHaveCount(0);
    await page.keyboard.press("Control+Shift+S");
    await page.keyboard.press("Control+Shift+G");
    await expect(strip(page)).toBeVisible();
    await expect(details(page)).toBeVisible();
    await page.reload();
    await openClaude(page);
    await expect(strip(page)).toBeVisible();
    await expect(details(page)).toBeVisible();
  });

  test("the details panel closes from its own button", async ({ page }) => {
    await four(page);
    await details(page).locator("xpath=ancestor::aside").getByRole("button", { name: "Hide the details" }).click();
    await expect(details(page)).toHaveCount(0);
    await expect(page.getByTestId("toggle-session-details")).toHaveAttribute("aria-pressed", "false");
  });

  test("the shortcuts do nothing outside Sessions", async ({ page }) => {
    await four(page);
    await openClaude(page, "dashboard");
    await page.keyboard.press("Control+Shift+S");
    await page.keyboard.press("Control+Shift+G");
    await page.getByTestId("rail-terminals").click();
    await page.keyboard.press("Control+Shift+S");
    await page.keyboard.press("Control+Shift+G");
    expect(await view(page)).toMatchObject({ strip: true, details: true });
  });

  test("with one session there is no strip and its button is off", async ({ page }) => {
    await openApp(page, { query: "claude=simple" });
    await newSession(page);
    await expect(cells(page)).toHaveCount(1);
    await expect(strip(page)).toHaveCount(0);
    await expect(page.getByTestId("toggle-session-strip")).toBeDisabled();
  });
});

// With the settings of a new user: nothing is turned off beforehand.
test.describe("the top hides by itself (auto-hide)", () => {
  const head = (page: Page) => page.getByTestId("claude-head");
  const title = (page: Page) => page.getByTestId("title-strip");
  const hidden = async (page: Page, is: boolean) => {
    await expect(head(page)).toHaveAttribute("data-hidden", String(is));
    await expect(title(page)).toHaveAttribute("data-hidden", String(is));
  };
  const away = (page: Page) => page.mouse.move(600, 500);
  const top = (page: Page) => page.mouse.move(600, 1);
  /** Rows and columns of the chosen session's terminal. */
  const size = async (page: Page) => {
    const selected = (await view(page)).selected;
    const id = (await sessions(page)).find((s) => s.id === selected)!.terminalId!;
    return page.evaluate((i) => {
      const found = (window as unknown as { __szpTest: { terminalView(i: string): { rows: number; cols: number } } }).__szpTest.terminalView(i);
      return { rows: found.rows, cols: found.cols };
    }, id);
  };

  test("hidden on Sessions, shown when the pointer reaches the top edge, gone again after it leaves", async ({ page }) => {
    await four(page, { defaults: true });
    expect((await view(page)).autoHide).toBe(true);
    await hidden(page, true);
    await expect(head(page)).not.toBeInViewport();
    await expect(title(page)).not.toBeInViewport();
    // Near the top, but not at its edge: nothing comes.
    await page.mouse.move(600, 30);
    await hidden(page, true);
    await top(page);
    await hidden(page, false);
    await expect(head(page)).toBeInViewport({ ratio: 1 });
    await expect(title(page)).toBeInViewport({ ratio: 1 });
    // It can be used: the pointer goes down to the bar.
    await page.getByTestId("toggle-session-details").hover();
    await hidden(page, false);
    await away(page);
    await hidden(page, true);
  });

  test("revealed, it lies over the terminal: rows, columns and place are the same", async ({ page }) => {
    await four(page, { defaults: true });
    await hidden(page, true);
    const before = { size: await size(page), box: await cells(page).first().boundingBox() };
    expect(before.size.rows).toBeGreaterThan(10);
    await top(page);
    await hidden(page, false);
    await expect(head(page)).toBeInViewport({ ratio: 1 });
    expect({ size: await size(page), box: await cells(page).first().boundingBox() }).toEqual(before);
    // It really is over the content, not above it.
    const bar = (await head(page).boundingBox())!;
    expect(bar.y + bar.height).toBeGreaterThan(before.box!.y);
    await away(page);
    await hidden(page, true);
    expect({ size: await size(page), box: await cells(page).first().boundingBox() }).toEqual(before);
  });

  test("the keyboard brings it back and keeps it while it is there", async ({ page }) => {
    await page.clock.install();
    await four(page, { defaults: true });
    await hidden(page, true);
    await page.getByTestId("session-terminal-beside").focus();
    await page.keyboard.press("Shift+Tab");
    await expect(page.getByTestId("new-session-button")).toBeFocused();
    await hidden(page, false);
    await away(page);
    await page.clock.runFor(3000);
    await hidden(page, false);
    await page.keyboard.press("Tab");
    await hidden(page, true);
  });

  test("never hidden on Dashboard, Timeline or another page", async ({ page }) => {
    await page.clock.install();
    await four(page, { defaults: true });
    await hidden(page, true);
    for (const mode of ["dashboard", "timeline"] as const) {
      await top(page);
      await page.getByTestId(`claude-mode-${mode}`).click();
      await away(page);
      await page.clock.runFor(3000);
      await hidden(page, false);
      await expect(head(page)).toBeInViewport({ ratio: 1 });
      await page.getByTestId("claude-mode-sessions").click();
      await away(page);
      await page.clock.runFor(3000);
      await hidden(page, true);
    }
    for (const other of ["rail-terminals", "rail-projects", "rail-settings", "rail-help"]) {
      await page.getByTestId(other).click();
      await away(page);
      await page.clock.runFor(3000);
      await expect(title(page), other).toHaveAttribute("data-hidden", "false");
      await expect(title(page), other).toBeInViewport({ ratio: 1 });
    }
  });

  test("with no session there is nothing to hide for", async ({ page }) => {
    await page.clock.install();
    await openApp(page, { defaults: true, query: "claude=simple" });
    await openClaude(page);
    await expect(page.getByTestId("claude-empty")).toBeVisible();
    await away(page);
    await page.clock.runFor(3000);
    await hidden(page, false);
  });

  test("turned off it stays, after a reload too; turned on again it hides again", async ({ page }) => {
    await page.clock.install();
    await four(page, { defaults: true });
    await hidden(page, true);
    await top(page);
    await page.getByTestId("toggle-autohide").click();
    await away(page);
    await page.clock.runFor(3000);
    await hidden(page, false);
    await page.reload();
    await openClaude(page);
    await expect(page.getByTestId("claude-sessions")).toBeVisible();
    await page.clock.runFor(3000);
    await hidden(page, false);
    await expect(page.getByTestId("toggle-autohide")).toHaveAttribute("aria-pressed", "false");
    await page.getByTestId("toggle-autohide").click();
    await away(page);
    await hidden(page, true);
    await page.reload();
    await openClaude(page);
    await expect(page.getByTestId("claude-sessions")).toBeVisible();
    await hidden(page, true);
  });
});

test.describe("dashboard cards", () => {
  const onSessions = async (page: Page, id: string) => {
    await expect(page.getByTestId("claude-sessions")).toBeVisible();
    await marked(page, id);
    expect((await view(page)).selected).toBe(id);
  };

  test("a click anywhere on a card opens Sessions on that session", async ({ page }) => {
    await four(page);
    await openClaude(page, "dashboard");
    await expect(page.getByTestId("card-terminal")).toHaveCount(0);
    const station = (await named(page, "station-api"))!;
    // In the middle of the card, on its text, not on its name.
    const area = (await card(page, station.id).boundingBox())!;
    await page.mouse.click(area.x + area.width / 2, area.y + area.height / 2);
    await onSessions(page, station.id);
  });

  for (const key of ["Enter", "Space"]) {
    test(`${key} on a card opens it too`, async ({ page }) => {
      await four(page);
      await openClaude(page, "dashboard");
      const doc = (await named(page, "doc-pages"))!;
      await card(page, doc.id).getByTestId("card-open").focus();
      await page.keyboard.press(key);
      await onSessions(page, doc.id);
    });
  }

  test("Details and Write on a card stay on the dashboard", async ({ page }) => {
    await four(page);
    await openClaude(page, "dashboard");
    const station = (await named(page, "station-api"))!;
    await card(page, station.id).getByTestId("open-details").click();
    await expect(page.getByTestId("session-details")).toBeVisible();
    await page.keyboard.press("Escape");
    await expect(page.getByTestId("session-details")).toHaveCount(0);
    await card(page, station.id).getByTestId("open-composer").click();
    await expect(page.getByTestId("composer")).toBeVisible();
    await page.keyboard.press("Escape");
    await expect(page.getByTestId("claude-dashboard")).toBeVisible();
    expect((await view(page)).mode).toBe("dashboard");
  });

  test("Allow once and reading what is asked stay on the dashboard", async ({ page }) => {
    await openApp(page, { query: "claude=permission" });
    await newSession(page);
    await openClaude(page, "dashboard");
    await expect(page.getByTestId("allow")).toBeVisible({ timeout: 20_000 });
    await page.getByTestId("request-detail").click();
    await expect(page.getByTestId("claude-dashboard")).toBeVisible();
    const first = (await sessions(page))[0]!.pending[0]!.id;
    await page.getByTestId("allow").click();
    await expect.poll(async () => (await sessions(page))[0]!.pending.some((p) => p.id === first)).toBe(false);
    await expect(page.getByTestId("claude-dashboard")).toBeVisible();
    expect((await view(page)).mode).toBe("dashboard");
  });
});

test.describe("a terminal beside a session", () => {
  async function beside(page: Page): Promise<{ session: string; terminal: string }> {
    await openApp(page, { query: "claude=simple" });
    await newSession(page);
    await page.getByTestId("session-terminal-beside").click();
    await expect(page.getByTestId("companion-pane")).toBeVisible();
    await expect(page.getByTestId("companion-pane").getByTestId("input-box")).toBeVisible();
    const state = await view(page);
    return { session: state.selected!, terminal: state.beside[state.selected!]!.terminalId };
  }
  const companionBox = (page: Page) => page.getByTestId("companion-pane").getByTestId("input-box");

  test("opens in the session's folder, runs commands, and is not a pane of Terminals", async ({ page }) => {
    const { session, terminal } = await beside(page);
    await expect(page.getByTestId("session-terminal-beside")).toHaveCount(0);
    const folder = (await sessions(page)).find((s) => s.id === session)!.folder;
    await expect.poll(async () => (await appState(page)).terminals[terminal]?.cwd).toBe(folder);
    await companionBox(page).fill("echo à côté");
    await companionBox(page).press("Enter");
    await expect.poll(() => terminalText(page, terminal)).toMatch(/^à côté/m);
    await page.getByTestId("rail-terminals").click();
    await expect(page.getByTestId("pane")).toHaveCount(0);
    await expect(page.getByTestId("start-screen")).toBeVisible();
  });

  test("closing it ends its terminal and gives the button back", async ({ page }) => {
    const { terminal } = await beside(page);
    await page.getByTestId("close-companion").click();
    await expect(page.getByTestId("companion-pane")).toHaveCount(0);
    await expect.poll(() => terminalIds(page)).not.toContain(terminal);
    await expect(page.getByTestId("session-terminal-beside")).toBeVisible();
  });

  test("Ctrl+Shift+W closes it when the keyboard is in it, and asks while a command runs", async ({ page }) => {
    const { terminal } = await beside(page);
    await companionBox(page).fill("sleep 60");
    await companionBox(page).press("Enter");
    await expect(page.getByTestId("companion-pane").getByTestId("running-line")).toBeVisible();
    await page.getByTestId("companion-pane").locator(".xterm-helper-textarea").focus();
    await page.keyboard.press("Control+Shift+W");
    await expect(page.getByTestId("dialog-confirm")).toBeVisible();
    await page.getByTestId("dialog-cancel").click();
    await expect(page.getByTestId("companion-pane")).toBeVisible();
    await page.getByTestId("close-companion").click();
    await page.getByTestId("dialog-confirm").click();
    await expect(page.getByTestId("companion-pane")).toHaveCount(0);
    await expect.poll(() => terminalIds(page)).not.toContain(terminal);
  });

  test("a shell that was left with exit offers to start again, in the same place", async ({ page }) => {
    const { session, terminal } = await beside(page);
    await companionBox(page).fill("exit");
    await companionBox(page).press("Enter");
    await page.getByTestId("companion-pane").getByRole("button", { name: "Start again" }).click();
    await expect(companionBox(page)).toBeVisible();
    await expect.poll(async () => (await view(page)).beside[session]?.terminalId).not.toBe(terminal);
    await expect.poll(() => terminalIds(page)).not.toContain(terminal);
  });

  test("ending the session says that it closes too, and it does", async ({ page }) => {
    const { terminal } = await beside(page);
    await page.getByTestId("session-details").locator("xpath=ancestor::aside").getByTestId("end-session").click();
    await expect(page.getByRole("alertdialog")).toContainText("The terminal beside it closes too.");
    await page.getByTestId("dialog-confirm").click();
    await expect(page.getByTestId("companion-pane")).toHaveCount(0);
    await expect.poll(() => terminalIds(page)).not.toContain(terminal);
  });

  test("a command from the Commands panel goes into it", async ({ page }) => {
    await beside(page);
    await page.getByTestId("strip-commands").click();
    await page.getByTestId("command-search").fill("git status");
    await page.getByTestId("command-item").first().click();
    await page.getByTestId("command-insert").click();
    await expect(companionBox(page)).toHaveValue(/^git status/);
    await expect(page.getByTestId("claude-sessions")).toBeVisible();
    expect((await view(page)).mode).toBe("sessions");
  });
});

test.describe("opened from the + menu of Terminals", () => {
  test("the dialog opens over Terminals; the session is a pane there and chosen on the Claude page", async ({ page }) => {
    await openApp(page, { query: "claude=simple" });
    await newTerminal(page);
    await page.getByTestId("new-menu").click();
    await page.getByTestId("new-claude").click();
    await expect(page.getByTestId("new-session")).toBeVisible();
    await expect(page.getByTestId("view-claude")).toHaveCount(0);
    await page.getByTestId("start-session").click();
    await expect(page.getByTestId("pane")).toHaveCount(2);
    expect((await appState(page)).view).toBe("terminals");
    await expect(activePane(page).getByTestId("terminal-screen")).toBeVisible();
    const [session] = await sessions(page);
    await openClaude(page);
    await expect(cells(page)).toHaveCount(1);
    await expect(cellOf(page, session!.id).getByTestId("terminal-screen")).toBeVisible();
    await expect(cellOf(page, session!.id)).toHaveAttribute("aria-current", "true");
  });
});

test.describe("panels on the right", () => {
  const settled = (page: Page) => page.waitForFunction(() => !document.getAnimations().some((a) => a.playState === "running" && a.effect?.getTiming().iterations !== Infinity));
  for (const size of [{ width: 1440, height: 900 }, { width: 1000, height: 600 }]) {
    for (const id of ["commands", "folders"] as const) {
      test(`${id} opens at the right under its button and gives the focus back, at ${size.width} x ${size.height}`, async ({ page }) => {
        await openApp(page, { size });
        await newTerminal(page);
        const button = page.getByTestId(`strip-${id}`);
        const panel = page.getByTestId(`panel-${id}`);
        for (const close of ["panel-close", "Escape", "button"]) {
          await button.click();
          await expect(panel).toBeVisible();
          await expect(button).toHaveAttribute("aria-pressed", "true");
          await settled(page);
          const [area, above, pane] = [(await panel.boundingBox())!, (await button.boundingBox())!, (await activePane(page).boundingBox())!];
          expect(Math.round(area.x + area.width), "against the right edge").toBe(size.width);
          expect(area.y, "below its button").toBeGreaterThanOrEqual(above.y + above.height);
          expect(above.x + above.width / 2, "its button is over it").toBeGreaterThan(area.x);
          expect(pane.x + pane.width, "beside the terminal, not over it").toBeLessThanOrEqual(area.x + 1);
          expect(area.y + area.height).toBeLessThanOrEqual(size.height);
          await expect(box(page)).toBeInViewport({ ratio: 1 });
          if (close === "panel-close") await page.getByTestId("panel-close").click();
          else if (close === "Escape") await page.keyboard.press("Escape");
          else await button.click();
          await expect(panel).toHaveCount(0);
          await expect(button).toHaveAttribute("aria-pressed", "false");
          await expect(button, `focus after ${close}`).toBeFocused();
        }
      });
    }
  }
});

// However little room a cell has, what acts on it must stay on it: a button pushed past the edge of
// its cell cannot be clicked.
test.describe("narrow cells", () => {
  for (const size of [{ width: 1440, height: 900 }, { width: 1200, height: 700 }, { width: 1000, height: 600 }]) {
    test(`the buttons of every cell header can be clicked with 1 to 4 cells and both panels open, at ${size.width} x ${size.height}`, async ({ page }) => {
      await four(page, { size });
      await page.getByTestId("strip-commands").click();
      await expect(page.getByTestId("panel-commands")).toBeVisible();
      await expect(page.getByTestId("session-details")).toBeVisible();
      const all = await stripIds(page);
      for (let count = 1; count <= 4; count++) {
        if (count > 1) await pin(page, all[count - 1]!).click();
        await expect(cells(page)).toHaveCount(count);
        await expect(async () => {
          const lost = await page.getByTestId("cell-header").locator("button").evaluateAll((buttons) =>
            buttons
              .filter((b) => {
                const r = b.getBoundingClientRect();
                const found = document.elementFromPoint(r.x + r.width / 2, r.y + r.height / 2);
                return !(found !== null && b.contains(found));
              })
              .map((b) => `${b.getAttribute("data-testid")} of ${b.closest("[data-session]")?.getAttribute("data-session")}`),
          );
          expect(lost, `${count} cells`).toEqual([]);
        }).toPass({ timeout: 5000 });
      }
    });
  }
});

test.describe("a command running beside is never stopped silently", () => {
  const companionBox = (page: Page) => page.getByTestId("companion-pane").getByTestId("input-box");
  const sleep = async (page: Page) => {
    await companionBox(page).fill("sleep 60");
    await companionBox(page).press("Enter");
    await expect(page.getByTestId("companion-pane").getByTestId("running-line")).toBeVisible();
  };

  /** A session with a pane in Terminals and a shell beside it, from the Claude page. */
  async function withPane(page: Page): Promise<string> {
    await openApp(page, { query: "claude=simple" });
    await newTerminal(page);
    await page.getByTestId("new-menu").click();
    await page.getByTestId("new-claude").click();
    await page.getByTestId("start-session").click();
    await expect(page.getByTestId("pane")).toHaveCount(2);
    await openClaude(page);
    await page.getByTestId("session-terminal-beside").click();
    await expect(companionBox(page)).toBeVisible();
    const state = await view(page);
    return state.beside[state.selected!]!.terminalId;
  }

  test("closing the session's pane asks first, and says why", async ({ page }) => {
    const terminal = await withPane(page);
    await sleep(page);
    await page.getByTestId("rail-terminals").click();
    const pane = page.getByTestId("pane").filter({ hasNot: page.getByTestId("input-box") });
    const close = async () => {
      await pane.getByTestId("pane-header").hover();
      await pane.getByTestId("close-pane").click();
    };
    await close();
    await expect(page.getByRole("alertdialog")).toContainText("beside the session");
    await page.getByTestId("dialog-cancel").click();
    await expect(page.getByTestId("pane")).toHaveCount(2);
    expect(await terminalIds(page)).toContain(terminal);
    await close();
    await page.getByTestId("dialog-confirm").click();
    await expect(page.getByTestId("pane")).toHaveCount(1);
    await expect.poll(() => terminalIds(page)).not.toContain(terminal);
  });

  test("an idle one closes with the pane, without a word about it", async ({ page }) => {
    const terminal = await withPane(page);
    await page.getByTestId("rail-terminals").click();
    const pane = page.getByTestId("pane").filter({ hasNot: page.getByTestId("input-box") });
    await pane.getByTestId("pane-header").hover();
    await pane.getByTestId("close-pane").click();
    const dialog = page.getByRole("alertdialog");
    if (await dialog.isVisible()) {
      await expect(dialog).not.toContainText("beside the session");
      await page.getByTestId("dialog-confirm").click();
    }
    await expect.poll(() => terminalIds(page)).not.toContain(terminal);
  });

  test("off screen, its session's card says that a command runs", async ({ page }) => {
    await four(page);
    await page.getByTestId("session-terminal-beside").click();
    await expect(companionBox(page)).toBeVisible();
    await sleep(page);
    const first = (await view(page)).selected!;
    await expect(page.getByTestId("beside-running")).toHaveCount(0);
    const other = (await stripIds(page)).find((id) => id !== first)!;
    await mini(page, other).click();
    await expect(mini(page, first).getByTestId("beside-running")).toHaveAttribute("title", "A command is running in the terminal beside");
    await mini(page, first).click();
    await expect(page.getByTestId("beside-running")).toHaveCount(0);
  });

  test("closing the shell hands the keyboard back to the session", async ({ page }) => {
    await openApp(page, { query: "claude=simple" });
    await newSession(page);
    await page.getByTestId("session-terminal-beside").click();
    await expect(companionBox(page)).toBeFocused();
    await page.getByTestId("close-companion").click();
    await expect(cells(page).locator(".xterm-helper-textarea")).toBeFocused();
  });

  test("a panel opened from it gives the keyboard back to it", async ({ page }) => {
    await openApp(page, { query: "claude=simple" });
    await newSession(page);
    await page.getByTestId("session-terminal-beside").click();
    await expect(companionBox(page)).toBeFocused();
    await page.keyboard.press("Control+Shift+O");
    await expect(page.getByTestId("panel-folders")).toBeVisible();
    await page.keyboard.press("Escape");
    await expect(page.getByTestId("panel-folders")).toHaveCount(0);
    await expect(companionBox(page)).toBeFocused();
  });
});

test.describe("sessions without a terminal, and /clear", () => {
  test("a session without a terminal has no pin", async ({ page }) => {
    await openApp(page, { query: "claude=limited" });
    await newSession(page);
    await expect(page.getByTestId("mini-card")).toHaveCount(2);
    await expect(pin(page, "outside-1")).toHaveCount(0);
  });

  test("the new session takes the old one's place and the shell beside it", async ({ page }) => {
    await openApp(page, { query: "claude=simple" });
    await newSession(page);
    await page.getByTestId("session-terminal-beside").click();
    await expect(page.getByTestId("companion-pane").getByTestId("input-box")).toBeVisible();
    const before = await view(page);
    const old = before.selected!;
    const shell = before.beside[old]!.terminalId;
    const own = (await sessions(page)).find((s) => s.id === old)!.terminalId;
    // Claude Code takes a command once it waits for one.
    await expect.poll(() => terminalText(page, own!), { timeout: 20_000 }).toContain("All 11 tests pass");
    await cells(page).locator(".xterm-helper-textarea").first().focus();
    await page.keyboard.type("/clear");
    await page.keyboard.press("Enter");
    await expect.poll(async () => (await view(page)).selected).not.toBe(old);
    const after = await view(page);
    const next = after.selected!;
    expect(after.slots).toEqual([next]);
    expect(after.beside).toEqual({ [next]: expect.objectContaining({ terminalId: shell }) });
    const all = await sessions(page);
    expect(all.find((s) => s.id === next)!.terminalId).toBe(own);
    expect(all.find((s) => s.id === old)!.terminalId).toBeNull();
    await expect(cells(page)).toHaveCount(1);
    await expect(page.getByTestId("companion-pane")).toBeVisible();
    await expect(pin(page, old)).toHaveCount(0);
  });
});
