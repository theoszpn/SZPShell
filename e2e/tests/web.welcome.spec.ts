// The first start: the welcome, the tour it opens, and the one-time hint. Every spec here starts from
// what a new user has (no welcomeSeen, auto-hide and hint as delivered). Expected values come from
// app/TESTIDS.md and the owner's redesign, written before any run.
import { expect } from "@playwright/test";
import type { Page } from "@playwright/test";
import { appState, axeSerious, blocks, newTerminal, openApp, run, terminalIds, test, THEMES } from "./support/web";
import { sessions } from "./support/claude";

const welcome = (page: Page) => page.getByTestId("welcome");
const step = (page: Page, name: string) => page.getByTestId(`welcome-step-${name}`);
const next = (page: Page) => page.getByTestId("welcome-next");
const tour = (page: Page) => page.getByTestId("tour");
const setting = async (page: Page, key: string) => ((await appState(page)) as unknown as { settings: Record<string, unknown> }).settings[key];
/** What was written to disk, not only what the window holds. */
const stored = (page: Page, key: string) => page.evaluate((k) => (JSON.parse(localStorage.getItem("szpshell.settings") ?? "{}") as Record<string, unknown>)[k], key);

const STEPS = ["language", "theme", "terminal", "claude"] as const;

async function goTo(page: Page, name: (typeof STEPS)[number]): Promise<void> {
  for (const each of STEPS.slice(0, STEPS.indexOf(name))) {
    await expect(step(page, each)).toBeVisible();
    await next(page).click();
  }
  await expect(step(page, name)).toBeVisible();
}

test.describe("welcome", () => {
  test("a first start shows it, and nothing behind it can be used", async ({ page }) => {
    await openApp(page, { welcome: true });
    await expect(welcome(page)).toBeVisible();
    await expect(step(page, "language")).toBeVisible();
    await expect(tour(page)).toHaveCount(0);
    await expect(page.getByTestId("commands-hint")).toHaveCount(0);
    await expect(page.getByTestId("welcome-back")).toHaveCount(0);
    expect(await page.getByTestId("rail").evaluate((e) => e.closest("[inert]") !== null)).toBe(true);
    for (const keys of ["Control+Shift+T", "Control+Shift+P", "Control+Shift+F"]) await page.keyboard.press(keys);
    await expect(page.getByTestId("pane")).toHaveCount(0);
    await expect(page.getByTestId("palette")).toHaveCount(0);
    expect(await terminalIds(page)).toEqual([]);
  });

  test("language: chosen, applied at once and stored", async ({ page }) => {
    await openApp(page, { welcome: true });
    await expect(next(page)).toHaveText("Continue");
    await page.getByTestId("welcome-language-fr").click();
    await expect(page.locator("html")).toHaveAttribute("lang", "fr");
    await expect(next(page)).toHaveText("Continuer");
    await expect(page.getByTestId("welcome-language-fr")).toHaveAttribute("aria-checked", "true");
    await expect.poll(() => stored(page, "language")).toBe("fr");
    await page.getByTestId("welcome-language-en").click();
    await expect(next(page)).toHaveText("Continue");
    await expect.poll(() => stored(page, "language")).toBe("en");
  });

  test("theme: chosen, applied at once and stored; the terminal can follow it", async ({ page }) => {
    await page.emulateMedia({ colorScheme: "light" });
    await openApp(page, { welcome: true });
    await goTo(page, "theme");
    await page.getByTestId("welcome-theme-dark").click();
    await expect(page.locator("html")).toHaveAttribute("data-theme", "dark");
    await expect.poll(() => stored(page, "theme")).toBe("dark");
    await page.getByTestId("welcome-theme-system").click();
    await expect(page.locator("html")).toHaveAttribute("data-theme", "light");
    await page.emulateMedia({ colorScheme: "dark" });
    await expect(page.locator("html")).toHaveAttribute("data-theme", "dark");
    await page.getByTestId("welcome-theme-light").click();
    await expect(page.locator("html")).toHaveAttribute("data-theme", "light");
    const before = await setting(page, "terminalFollowsTheme");
    await page.getByTestId("welcome-follows").getByRole("switch").click();
    await expect.poll(() => stored(page, "terminalFollowsTheme")).toBe(!before);
  });

  test("terminal: the shell and the size are stored, the sample shows the size", async ({ page }) => {
    await openApp(page, { welcome: true });
    await goTo(page, "terminal");
    await page.getByTestId("welcome-profile-gitbash").click();
    await expect(page.getByTestId("welcome-profile-gitbash")).toHaveAttribute("aria-checked", "true");
    await expect.poll(() => stored(page, "defaultProfileId")).toBe("gitbash");
    await step(page, "terminal").getByRole("radiogroup", { name: "Terminal text size" }).getByText("18", { exact: true }).click();
    await expect.poll(() => stored(page, "terminalFontSize")).toBe(18);
    await expect(page.getByTestId("welcome-sample")).toHaveCSS("font-size", "18px");
  });

  test("Claude Code: two switches where it is installed", async ({ page }) => {
    await openApp(page, { welcome: true });
    await goTo(page, "claude");
    await expect(next(page)).toHaveCount(0);
    await page.getByTestId("welcome-bridge").getByRole("switch").click();
    await expect.poll(async () => ((await stored(page, "claudeBridge")) as { enabled: boolean } | undefined)?.enabled).toBe(false);
    await page.getByTestId("welcome-notifications").getByRole("switch").click();
    await expect.poll(() => stored(page, "notifications")).toBe(false);
  });

  test("Claude Code not installed: three steps, and no question about it", async ({ page }) => {
    await openApp(page, { welcome: true, query: "claude=missing" });
    await next(page).click();
    await next(page).click();
    await expect(step(page, "terminal")).toBeVisible();
    await expect(welcome(page)).toContainText("Step 3 of 3");
    await expect(next(page)).toHaveCount(0);
    await page.getByTestId("welcome-finish").click();
    await expect(welcome(page)).toHaveCount(0);
    await expect(tour(page)).toBeVisible();
  });

  test("Finish keeps the choices, opens the tour, and it does not come back", async ({ page }) => {
    await openApp(page, { welcome: true });
    await goTo(page, "claude");
    await expect(welcome(page)).toContainText("Step 4 of 4");
    await page.getByTestId("welcome-back").click();
    await expect(step(page, "terminal")).toBeVisible();
    await next(page).click();
    await page.getByTestId("welcome-finish").click();
    await expect(welcome(page)).toHaveCount(0);
    await expect(tour(page)).toBeVisible();
    await expect(tour(page)).toHaveAttribute("data-step", "box");
    await expect.poll(() => stored(page, "welcomeSeen")).toBe(true);
    await page.getByTestId("tour-close").click();
    await page.reload();
    await expect(page.getByTestId("start-screen")).toBeVisible();
    await expect(welcome(page)).toHaveCount(0);
  });

  for (const how of ["Skip", "Esc"]) {
    test(`${how} leaves it for good and opens no tour`, async ({ page }) => {
      await openApp(page, { welcome: true });
      if (how === "Skip") await page.getByTestId("welcome-skip").click();
      else await page.keyboard.press("Escape");
      await expect(welcome(page)).toHaveCount(0);
      await expect(tour(page)).toHaveCount(0);
      await expect.poll(() => stored(page, "welcomeSeen")).toBe(true);
      await page.reload();
      await expect(page.getByTestId("start-screen")).toBeVisible();
      await expect(welcome(page)).toHaveCount(0);
      // The app answers again.
      await page.keyboard.press("Control+Shift+T");
      await expect(page.getByTestId("pane")).toHaveCount(1);
    });
  }

  test("keyboard only: arrows choose, Enter goes on to the end", async ({ page }) => {
    await openApp(page, { welcome: true });
    await expect(page.getByTestId("welcome-language-en")).toBeFocused();
    await page.keyboard.press("ArrowRight");
    await expect(page.getByTestId("welcome-language-fr")).toBeFocused();
    await expect(page.locator("html")).toHaveAttribute("lang", "fr");
    await page.keyboard.press("ArrowLeft");
    for (const name of STEPS.slice(1)) {
      await page.keyboard.press("Enter");
      await expect(step(page, name)).toBeVisible();
    }
    await page.keyboard.press("Enter");
    await expect(welcome(page)).toHaveCount(0);
    await expect(tour(page)).toBeVisible();
  });

  test("Settings can show it again", async ({ page }) => {
    await openApp(page);
    await expect(welcome(page)).toHaveCount(0);
    await page.getByTestId("rail-settings").click();
    await page.getByTestId("welcome-again").click();
    await expect(welcome(page)).toBeVisible();
    await expect(step(page, "language")).toBeVisible();
    await expect.poll(() => stored(page, "welcomeSeen")).toBe(false);
    await page.getByTestId("welcome-skip").click();
    await expect(welcome(page)).toHaveCount(0);
    await expect(page.getByTestId("view-settings")).toBeVisible();
  });

  for (const theme of THEMES) {
    test(`every step passes the accessibility check, ${theme}`, async ({ page }) => {
      await openApp(page, { welcome: true, theme });
      for (const name of STEPS) {
        await expect(step(page, name)).toBeVisible();
        if (name === "terminal") await expect(page.getByTestId("welcome-profile-gitbash")).toBeVisible();
        expect(await axeSerious(page), name).toEqual([]);
        if (name !== "claude") await next(page).click();
      }
    });
  }

  test("fits 1000 x 600: every step's way on is on screen", async ({ page }) => {
    await openApp(page, { welcome: true, size: { width: 1000, height: 600 } });
    for (const name of STEPS) {
      await expect(step(page, name)).toBeVisible();
      await expect(page.getByTestId("welcome-skip")).toBeInViewport({ ratio: 1 });
      await expect(page.getByTestId(name === "claude" ? "welcome-finish" : "welcome-next")).toBeInViewport({ ratio: 1 });
      expect(await page.evaluate(() => [document.documentElement.scrollWidth, document.documentElement.scrollHeight])).toEqual([1000, 600]);
      if (name !== "claude") await next(page).click();
    }
  });
});

const TOUR = ["box", "blocks", "commands", "folders", "projects", "claude", "workspaces"];
const TARGETS: Record<string, string> = {
  box: "input-box",
  blocks: "block-mark",
  commands: "strip-commands",
  folders: "strip-folders",
  projects: "rail-projects",
  claude: "rail-claude",
  workspaces: "workspace-tab",
};

/** The spotlight surrounds the step's control, and the card is inside the window without covering it. */
async function lit(page: Page, id: string): Promise<void> {
  await expect(tour(page)).toHaveAttribute("data-step", id);
  await expect(async () => {
    const [light, target, card] = [await page.getByTestId("tour-spotlight").boundingBox(), await page.getByTestId(TARGETS[id]!).first().boundingBox(), await tour(page).boundingBox()];
    const holds = light!.x <= target!.x + 0.5 && light!.y <= target!.y + 0.5 && light!.x + light!.width >= target!.x + target!.width - 0.5 && light!.y + light!.height >= target!.y + target!.height - 0.5;
    expect(holds, `${id}: the spotlight holds its control`).toBe(true);
    expect(light!.width - target!.width, `${id}: and little else`).toBeLessThan(12);
    const size = page.viewportSize()!;
    expect(card!.x >= 0 && card!.y >= 0 && card!.x + card!.width <= size.width && card!.y + card!.height <= size.height, `${id}: card inside the window`).toBe(true);
    const apart = card!.x >= target!.x + target!.width || card!.x + card!.width <= target!.x || card!.y >= target!.y + target!.height || card!.y + card!.height <= target!.y;
    expect(apart, `${id}: card beside the control`).toBe(true);
  }).toPass({ timeout: 5000 });
}

test.describe("tour", () => {
  const start = async (page: Page) => {
    await page.getByTestId("rail-help").click();
    await page.getByTestId("view-help").getByTestId("start-tour").click();
    await expect(tour(page)).toBeVisible();
  };

  for (const size of [{ width: 1440, height: 900 }, { width: 1000, height: 600 }]) {
    test(`seven steps, each lighting its control, Back and Next, at ${size.width} x ${size.height}`, async ({ page }) => {
      await openApp(page, { size });
      await newTerminal(page);
      await run(page, "echo bloc");
      await start(page);
      await expect(page.getByTestId("tour-back")).toHaveCount(0);
      for (const [n, id] of TOUR.entries()) {
        await lit(page, id);
        await expect(tour(page)).toContainText(`${n + 1}`);
        if (n < TOUR.length - 1) await page.getByTestId("tour-next").click();
      }
      for (const id of [...TOUR].reverse().slice(1)) {
        await page.getByTestId("tour-back").click();
        await expect(tour(page)).toHaveAttribute("data-step", id);
      }
      for (let n = 0; n < TOUR.length; n++) await page.getByTestId("tour-next").click();
      await expect(tour(page)).toHaveCount(0);
      // Back to the page it was opened from.
      await expect(page.getByTestId("view-help")).toBeVisible();
    });
  }

  test("with no terminal: centred cards for what is not there, and nothing is opened", async ({ page }) => {
    await openApp(page);
    await start(page);
    for (const id of ["box", "blocks"]) {
      await expect(tour(page)).toHaveAttribute("data-step", id);
      await expect(page.getByTestId("tour-spotlight")).toHaveCount(0);
      const size = page.viewportSize()!;
      await expect(async () => {
        const card = (await tour(page).boundingBox())!;
        expect(Math.abs(card.x + card.width / 2 - size.width / 2)).toBeLessThan(2);
        expect(Math.abs(card.y + card.height / 2 - size.height / 2)).toBeLessThan(2);
      }).toPass({ timeout: 5000 });
      await page.getByTestId("tour-next").click();
    }
    for (const id of TOUR.slice(2, 6)) {
      await lit(page, id);
      await page.getByTestId("tour-next").click();
    }
    await page.getByTestId("tour-next").click();
    await expect(tour(page)).toHaveCount(0);
    expect(await terminalIds(page)).toEqual([]);
    await expect(page.getByTestId("panel-commands")).toHaveCount(0);
    await expect(page.getByTestId("panel-folders")).toHaveCount(0);
  });

  for (const how of ["tour-close", "Escape"]) {
    test(`${how} leaves it and returns to Settings, where it was opened`, async ({ page }) => {
      await openApp(page);
      await page.getByTestId("rail-settings").click();
      await page.getByTestId("settings-tour").click();
      await expect(tour(page)).toBeVisible();
      await page.getByTestId("tour-next").click();
      if (how === "Escape") await page.keyboard.press("Escape");
      else await page.getByTestId("tour-close").click();
      await expect(tour(page)).toHaveCount(0);
      await expect(page.getByTestId("view-settings")).toBeVisible();
      await expect.poll(() => stored(page, "tourSeen")).toBe(true);
    });
  }

  test("accessibility of each step", async ({ page }) => {
    await openApp(page);
    await newTerminal(page);
    await run(page, "echo bloc");
    await start(page);
    for (const id of TOUR) {
      await expect(tour(page)).toHaveAttribute("data-step", id);
      expect(await axeSerious(page), id).toEqual([]);
      await page.getByTestId("tour-next").click();
    }
  });
});

test.describe("the hint under Commands", () => {
  const hint = (page: Page) => page.getByTestId("commands-hint");

  test("said on the Terminals page only, and gone for good after its X", async ({ page }) => {
    await openApp(page, { defaults: true });
    await expect(hint(page)).toBeVisible();
    for (const other of ["rail-settings", "rail-claude", "rail-help", "rail-projects"]) {
      await page.getByTestId(other).click();
      await expect(hint(page), other).toHaveCount(0);
    }
    await page.getByTestId("rail-terminals").click();
    await hint(page).getByRole("button").click();
    await expect(hint(page)).toHaveCount(0);
    await page.reload();
    await expect(page.getByTestId("start-screen")).toBeVisible();
    await expect(hint(page)).toHaveCount(0);
  });

  test("gone for good after a click on Commands", async ({ page }) => {
    await openApp(page, { defaults: true });
    await newTerminal(page);
    await expect(hint(page)).toBeVisible();
    await page.getByTestId("strip-commands").click();
    await expect(page.getByTestId("panel-commands")).toBeVisible();
    await expect(hint(page)).toHaveCount(0);
    await page.reload();
    await expect(page.getByTestId("start-screen")).toBeVisible();
    await expect(hint(page)).toHaveCount(0);
  });

  test("waits for the end of the welcome and of the tour", async ({ page }) => {
    await openApp(page, { welcome: true });
    for (let i = 0; i < 3; i++) await next(page).click();
    await page.getByTestId("welcome-finish").click();
    await expect(tour(page)).toBeVisible();
    await expect(hint(page)).toHaveCount(0);
    await page.getByTestId("tour-close").click();
    await expect(hint(page)).toBeVisible();
  });
});

// Enter is the tour's "Next": nothing behind it may take that key.
test.describe("the keyboard stays in the tour", () => {
  const DRAFT = "echo draft-must-not-run";
  const inCard = (page: Page) => expect.poll(() => page.evaluate(() => document.querySelector("[data-testid=tour]")?.contains(document.activeElement) ?? false)).toBe(true);
  const asked = async (page: Page) => (await sessions(page)).flatMap((s) => s.pending.map((p) => p.id));

  /** A terminal with a draft in its box, and a Claude Code pane beside it waiting on a permission. */
  async function setUp(page: Page): Promise<string[]> {
    await openApp(page, { query: "claude=permission" });
    await newTerminal(page);
    await page.getByTestId("new-menu").click();
    await page.getByTestId("new-claude").click();
    await page.getByTestId("start-session").click();
    await expect.poll(async () => (await asked(page)).length, { timeout: 20_000 }).toBe(1);
    const shell = page.getByTestId("pane").filter({ has: page.getByTestId("input-box") });
    await shell.getByTestId("input-box").fill(DRAFT);
    return asked(page);
  }

  async function walk(page: Page, pending: string[]): Promise<void> {
    for (const id of TOUR) {
      await expect(tour(page)).toHaveAttribute("data-step", id);
      await inCard(page);
      expect(await page.getByTestId("rail").evaluate((e) => e.closest("[inert]") !== null)).toBe(true);
      await page.keyboard.press("Enter");
    }
    await expect(tour(page)).toHaveCount(0);
    expect(await asked(page), "the permission was not answered").toEqual(pending);
    await page.getByTestId("rail-terminals").click();
    const shell = page.getByTestId("pane").filter({ has: page.getByTestId("input-box") });
    await expect(shell.getByTestId("input-box")).toHaveValue(DRAFT);
    expect(await page.locator("[data-testid=block-mark]").count(), "the draft did not run").toBe(0);
  }

  for (const where of ["box", "claude"] as const) {
    for (const from of ["Settings", "Help"] as const) {
      test(`opened from ${from} with the ${where} active`, async ({ page }) => {
        const pending = await setUp(page);
        const pane = page.getByTestId("pane").filter({ has: page.getByTestId("input-box") });
        if (where === "box") await pane.getByTestId("input-box").focus();
        else await page.getByTestId("pane").filter({ hasNot: page.getByTestId("input-box") }).locator(".xterm-helper-textarea").focus();
        await page.getByTestId(from === "Help" ? "rail-help" : "rail-settings").click();
        await page.getByTestId(from === "Help" ? "start-tour" : "settings-tour").click();
        await expect(tour(page)).toBeVisible();
        await inCard(page);
        // App shortcuts wait, and a click beside the card does not take the keyboard away.
        for (const keys of ["Control+Shift+T", "Control+Shift+P"]) await page.keyboard.press(keys);
        await expect(page.getByTestId("palette")).toHaveCount(0);
        await page.mouse.click(5, 5);
        await inCard(page);
        await walk(page, pending);
        expect(await terminalIds(page)).toHaveLength(2);
      });
    }
  }

  test("after the welcome replayed from Settings, one more Enter only goes on in the tour", async ({ page }) => {
    const pending = await setUp(page);
    await page.getByTestId("rail-settings").click();
    await page.getByTestId("welcome-again").click();
    for (let i = 0; i < 3; i++) await next(page).click();
    await page.getByTestId("welcome-finish").press("Enter");
    await expect(tour(page)).toBeVisible();
    await inCard(page);
    await page.keyboard.press("Enter");
    await expect(tour(page)).toHaveAttribute("data-step", TOUR[1]!);
    await inCard(page);
    for (let i = 1; i < TOUR.length; i++) await page.keyboard.press("Enter");
    await expect(tour(page)).toHaveCount(0);
    expect(await asked(page)).toEqual(pending);
    await page.getByTestId("rail-terminals").click();
    await expect(page.getByTestId("input-box")).toHaveValue(DRAFT);
    await expect(page.locator("[data-testid=block-mark]")).toHaveCount(0);
  });

  test("the spotlight is seen over the inert app", async ({ page }) => {
    await openApp(page);
    await newTerminal(page);
    await run(page, "echo bloc");
    expect((await blocks(page)).length).toBe(1);
    await page.getByTestId("rail-help").click();
    await page.getByTestId("start-tour").click();
    await lit(page, "box");
  });
});
