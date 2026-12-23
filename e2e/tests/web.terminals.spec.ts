// The Terminals view in the browser build (SPEC 6.4, 7.1, 7.2): the empty start, +, Resume, plain
// and improved mode, the sidebar, the side panels and the full views.
import { expect } from "@playwright/test";
import { activePane, appState, blocks, box, boxText, focusTerminal, headerClick, newTerminal, openApp, run, terminalIds, terminalState, test, text } from "./support/web";

test.describe("start", () => {
  test("opens empty and calm: a logo, + and nothing running", async ({ page }) => {
    await openApp(page);
    await expect(page.getByTestId("start-screen")).toBeVisible();
    await expect(page.getByTestId("start-new")).toBeVisible();
    await expect(page.getByTestId("new-terminal")).toBeVisible();
    await expect(page.getByTestId("pane")).toHaveCount(0);
    await expect(page.getByTestId("start-resume")).toHaveCount(0);
    await expect(page.getByTestId("strip-resume")).toHaveCount(0);
    await expect(page.getByTestId("panel-commands")).toHaveCount(0);
    await expect(page.getByTestId("panel-folders")).toHaveCount(0);
    expect(await terminalIds(page)).toEqual([]);
  });

  test("+ opens the default terminal, and its arrow lists every shell found", async ({ page }) => {
    await openApp(page);
    await page.getByTestId("new-terminal").click();
    await expect(page.getByTestId("pane")).toHaveCount(1);
    await expect(box(page)).toBeVisible();
    await page.getByTestId("new-menu").click();
    for (const id of ["powershell", "cmd", "gitbash", "wsl:Ubuntu"]) await expect(page.getByTestId(`new-profile-${id}`)).toBeVisible();
    await expect(page.getByTestId("new-in-folder")).toBeVisible();
    await page.getByTestId("new-profile-gitbash").click();
    await expect(page.getByTestId("pane")).toHaveCount(2);
    await expect.poll(() => text(page)).toContain("$");
  });
});

test.describe("resume", () => {
  test("restores the layout and folders in fresh terminals and runs nothing", async ({ page }) => {
    await openApp(page);
    await newTerminal(page);
    await run(page, "cd C:\\Projets\\meteo");
    await run(page, "echo premiere-terminale");
    await headerClick(activePane(page), "split-right");
    await expect(page.getByTestId("pane")).toHaveCount(2);
    await run(page, "echo seconde-terminale");
    // The layout is written shortly after a change: wait until both last commands are stored.
    await expect.poll(() => page.evaluate(() => localStorage.getItem("szpshell.workspaces") ?? "")).toContain("echo seconde-terminale");

    await page.reload();
    await expect(page.getByTestId("start-screen")).toBeVisible();
    await expect(page.getByTestId("resume-summary")).toContainText("2 terminals");
    await expect(page.getByTestId("resume-summary")).toContainText("1 workspace");
    expect(await terminalIds(page)).toEqual([]);

    await page.getByTestId("start-resume").click();
    await expect(page.getByTestId("pane")).toHaveCount(2);
    await expect(page.getByTestId("resume-offer")).toHaveCount(2);
    const panes = page.getByTestId("pane");
    await expect(panes.nth(0).getByTestId("pane-path")).toContainText("meteo");
    await expect(panes.nth(0).getByTestId("input-box")).toBeVisible();
    await expect(panes.nth(1).getByTestId("input-box")).toBeVisible();
    for (const id of await terminalIds(page)) expect(await blocks(page, id), "nothing ran again").toEqual([]);
  });

  test("the last command is inserted, not run", async ({ page }) => {
    await openApp(page);
    await newTerminal(page);
    await run(page, "echo derniere-commande");
    await expect.poll(() => page.evaluate(() => localStorage.getItem("szpshell.workspaces") ?? "")).toContain("derniere-commande");
    await page.reload();
    await page.getByTestId("start-resume").click();
    await expect(page.getByTestId("resume-offer")).toContainText("echo derniere-commande");
    await page.getByTestId("insert-last").click();
    await expect(box(page)).toHaveValue("echo derniere-commande");
    await expect(page.getByTestId("resume-offer")).toHaveCount(0);
    expect(await blocks(page)).toEqual([]);
    expect(await text(page)).not.toContain("derniere-commande");
  });
});

test.describe("plain and improved mode", () => {
  test("Ctrl+Shift+M and the header button switch this terminal; typing runs in plain mode", async ({ page }) => {
    await openApp(page);
    await newTerminal(page);
    await page.keyboard.press("Control+Shift+M");
    await expect(box(page)).toHaveCount(0);
    await expect(page.getByTestId("plain-warning")).toBeVisible();
    await focusTerminal(page);
    await page.keyboard.type("echo mode-simple");
    await page.keyboard.press("Enter");
    await expect.poll(() => text(page)).toMatch(/^mode-simple$/m);
    await page.keyboard.press("Control+Shift+M");
    await expect(box(page)).toBeVisible();
    await expect(box(page)).toHaveValue("");
    await headerClick(activePane(page), "toggle-mode");
    await expect(box(page)).toHaveCount(0);
    await headerClick(activePane(page), "toggle-mode");
    await expect(box(page)).toBeVisible();
  });

  test("the mode is per terminal", async ({ page }) => {
    await openApp(page);
    await newTerminal(page);
    await headerClick(activePane(page), "split-right");
    await expect(page.getByTestId("input-box")).toHaveCount(2);
    await page.keyboard.press("Control+Shift+M");
    await expect(page.getByTestId("input-box")).toHaveCount(1);
  });
});

test.describe("sidebar, panels and views", () => {
  test("Ctrl+Shift+B hides the sidebar completely, and it stays hidden", async ({ page }) => {
    await openApp(page);
    await expect(page.getByTestId("rail")).toBeVisible();
    await page.keyboard.press("Control+Shift+B");
    await expect(page.getByTestId("rail")).toHaveCount(0);
    await page.reload();
    await expect(page.getByTestId("start-screen")).toBeVisible();
    await expect(page.getByTestId("rail")).toHaveCount(0);
    await page.keyboard.press("Control+Shift+B");
    await expect(page.getByTestId("rail")).toBeVisible();
  });

  for (const panel of ["commands", "folders"] as const) {
    test(`the ${panel} panel closes on a second click, on Esc and with its button`, async ({ page }) => {
      await openApp(page);
      await newTerminal(page);
      const rail = page.getByTestId(`strip-${panel}`);
      const side = page.getByTestId(`panel-${panel}`);
      await rail.click();
      await expect(side).toBeVisible();
      await rail.click();
      await expect(side).toHaveCount(0);
      await rail.click();
      await expect(side).toBeVisible();
      await page.keyboard.press("Escape");
      await expect(side).toHaveCount(0);
      await rail.click();
      await page.getByTestId("panel-close").click();
      await expect(side).toHaveCount(0);
    });
  }

  test("the panel shortcuts open and close them", async ({ page }) => {
    await openApp(page);
    await page.keyboard.press("Control+Shift+K");
    await expect(page.getByTestId("panel-commands")).toBeVisible();
    await page.keyboard.press("Control+Shift+O");
    await expect(page.getByTestId("panel-folders")).toBeVisible();
    await expect(page.getByTestId("panel-commands")).toHaveCount(0);
    await page.keyboard.press("Control+Shift+O");
    await expect(page.getByTestId("panel-folders")).toHaveCount(0);
  });

  test("a full view covers the terminals, which keep running behind it", async ({ page }) => {
    await openApp(page);
    await newTerminal(page);
    await run(page, "sleep 2", { wait: false });
    for (const view of ["claude", "projects", "settings", "help"] as const) {
      await page.getByTestId(`rail-${view}`).click();
      await expect(page.getByTestId(`view-${view}`)).toBeVisible();
      expect((await appState(page)).view).toBe(view);
    }
    await page.getByTestId("rail-terminals").click();
    await expect(page.getByTestId("view-help")).toHaveCount(0);
    await expect.poll(async () => (await blocks(page)).at(-1)?.state).toBe("ok");
    await expect(box(page)).toBeVisible();
  });

  test("a terminal ended with exit says so and can start again", async ({ page }) => {
    await openApp(page);
    await newTerminal(page);
    await box(page).fill("exit");
    await box(page).press("Enter");
    await expect.poll(() => terminalState(page)).toBe("exited");
    await expect(activePane(page).getByTestId("pane-state")).toHaveAttribute("data-state", "exited");
    await expect(box(page)).toHaveCount(0);
    await activePane(page).getByRole("button", { name: "Start again" }).click();
    await expect(box(page)).toBeVisible();
    expect(await boxText(page)).toBe("");
  });
});
