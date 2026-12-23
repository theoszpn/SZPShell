// The redesign on the PACKAGED app, with real PowerShell and the stand-in Claude Code: the shell beside
// a session, a session opened from the "+" menu, the top that hides under Windows' own buttons, and
// the first start. Expected values come from app/TESTIDS.md and the owner's redesign, written before
// any run.
import { expect } from "@playwright/test";
import type { Page } from "@playwright/test";
import { launchApp, shot, type App } from "./support/desktop";
import { blocks, box, cwd, openShell, run, test } from "./support/drive";
import { openClaude, sessions } from "./support/claude";

const fake = { env: { FAKE_CLAUDE_SCENARIO: "simple", FAKE_CLAUDE_SPEED: "4" } };

interface View {
  selected: string | null;
  autoHide: boolean;
  beside: Record<string, { terminalId: string }>;
}
type Helpers = {
  claudeView(): View;
  terminalIds(): string[];
  terminalText(id: string): string;
  terminalView(id: string): { rows: number; cols: number };
  state(): { view: string; terminalOf: Record<string, string>; settings: Record<string, unknown>; terminals: Record<string, { state: string; kind: string }> };
};
const view = (page: Page) => page.evaluate(() => (window as unknown as { __szpTest: Helpers }).__szpTest.claudeView());
const app_ = (page: Page) => page.evaluate(() => (window as unknown as { __szpTest: Helpers }).__szpTest.state());
const ids = (page: Page) => page.evaluate(() => (window as unknown as { __szpTest: Helpers }).__szpTest.terminalIds());
const textOf = (page: Page, id: string) => page.evaluate((i) => (window as unknown as { __szpTest: Helpers }).__szpTest.terminalText(i), id);
const sizeOf = (page: Page, id: string) =>
  page.evaluate((i) => {
    const found = (window as unknown as { __szpTest: Helpers }).__szpTest.terminalView(i);
    return { rows: found.rows, cols: found.cols };
  }, id);

const alive = (pid: number): boolean => {
  try {
    process.kill(pid, 0);
    return true;
  } catch {
    return false;
  }
};

/** No Windows toast on the owner's screen. */
async function quiet(szp: App): Promise<void> {
  await szp.page.evaluate(() => (window as unknown as { szpshell: { state: { saveSettings(p: object): Promise<unknown> } } }).szpshell.state.saveSettings({ notifications: false }));
  await szp.page.reload();
  await szp.page.getByTestId("start-screen").waitFor();
}

/** A session from the Claude page's own button, played to its end; it then waits for the next prompt. */
async function session(page: Page, count = 1): Promise<void> {
  await openClaude(page);
  await page.getByTestId("new-session-button").click();
  await page.getByTestId("first-prompt").fill("do the work");
  await page.getByTestId("start-session").click();
  await expect.poll(async () => (await sessions(page)).filter((s) => s.state.value === "done").length, { timeout: 60_000 }).toBe(count);
}

const companion = (page: Page) => page.getByTestId("companion-pane");
const companionBox = (page: Page) => companion(page).getByTestId("input-box");
const companionId = async (page: Page): Promise<string> => (await companion(page).getAttribute("data-terminal-id"))!;

async function openBeside(page: Page): Promise<string> {
  await page.getByTestId("session-terminal-beside").click();
  await expect(companionBox(page)).toBeVisible({ timeout: 45_000 });
  return companionId(page);
}

/** Runs a command in the shell beside and waits for its block to be over. */
async function runBeside(page: Page, command: string): Promise<{ state: string; exitCode: number | null }> {
  const id = await companionId(page);
  await expect(companionBox(page)).toBeVisible({ timeout: 30_000 });
  const before = (await blocks(page, id)).at(-1)?.id;
  await companionBox(page).fill(command);
  await companionBox(page).press("Enter");
  await expect
    .poll(async () => {
      const last = (await blocks(page, id)).at(-1);
      return last !== undefined && last.id !== before && last.state !== "running";
    }, { message: `"${command}" ends`, timeout: 30_000 })
    .toBe(true);
  return (await blocks(page, id)).at(-1)!;
}

/** The process of the shell beside, told by the shell itself. */
async function shellPid(page: Page): Promise<number> {
  await runBeside(page, 'Write-Output "pid=$PID"');
  const id = await companionId(page);
  await expect.poll(() => textOf(page, id)).toMatch(/^pid=\d+/m);
  const pid = Number(/^pid=(\d+)/m.exec(await textOf(page, id))![1]);
  expect(alive(pid), "the shell beside is running").toBe(true);
  return pid;
}

async function gone(page: Page, terminal: string, pid: number): Promise<void> {
  await expect(companion(page)).toHaveCount(0);
  await expect.poll(() => ids(page)).not.toContain(terminal);
  await expect.poll(() => alive(pid), { message: `process ${pid} of the shell beside has ended`, timeout: 20_000 }).toBe(false);
}

test.describe("the shell beside a session", () => {
  test.use({ launch: fake });

  test("a session from the + menu is a pane and on the Claude page; its shell opens in its folder, ends with it", async ({ szp }) => {
    test.setTimeout(240_000);
    await quiet(szp);
    const { page } = szp;

    // A terminal that has gone into a folder of its own: the session starts there, not where terminals start.
    await openShell(page, "powershell");
    await run(page, 'New-Item -ItemType Directory -Force "autre dossier é" | Out-Null; Set-Location "autre dossier é"');
    await expect.poll(() => cwd(page)).toMatch(/autre dossier é$/);
    const folder = await cwd(page);
    expect(folder).not.toBe(szp.startFolder);

    await page.getByTestId("new-menu").click();
    await page.getByTestId("new-claude").click();
    const dialog = page.getByTestId("new-session");
    await expect(dialog).toContainText("autre dossier é");
    await expect(page.getByTestId("view-claude")).toHaveCount(0);
    await page.getByTestId("first-prompt").fill("do the work");
    await page.getByTestId("start-session").click();
    await expect(page.getByTestId("pane")).toHaveCount(2);
    await expect.poll(async () => (await sessions(page))[0]?.state.value, { timeout: 60_000 }).toBe("done");
    expect((await app_(page)).view, "still on Terminals").toBe("terminals");
    const [made] = await sessions(page);
    const own = made!.terminalId!;
    expect(made!.folder).toBe(folder);
    await expect(page.locator(`[data-testid=pane][data-terminal-id="${own}"]`)).toBeVisible();
    await expect.poll(() => textOf(page, own)).toContain("I added hello.txt");

    await openClaude(page, "sessions");
    const cell = page.locator(`[data-testid=session-cell][data-session="${made!.id}"]`);
    await expect(cell).toHaveAttribute("aria-current", "true");
    await expect(cell.getByTestId("terminal-screen").locator(".xterm-screen")).toBeVisible();

    const terminal = await openBeside(page);
    await expect(page.getByTestId("session-terminal-beside")).toHaveCount(0);
    expect((await view(page)).beside[made!.id]?.terminalId).toBe(terminal);
    const location = await runBeside(page, 'Write-Output "ici: $((Get-Location).Path)"');
    expect(location).toMatchObject({ state: "ok", exitCode: 0 });
    await expect.poll(() => textOf(page, terminal)).toContain(`ici: ${folder}`);
    // Blocks, as on the Terminals page: a failing command is told apart.
    expect(await runBeside(page, "cmd /c exit 3")).toMatchObject({ state: "failed", exitCode: 3 });
    await expect(companion(page).getByTestId("block-mark").first()).toBeVisible();
    const pid = await shellPid(page);
    await shot(page, "desktop-beside");

    // The Commands panel puts its command into the shell beside.
    await page.getByTestId("strip-commands").click();
    await page.getByTestId("command-search").fill("git status");
    await page.getByTestId("command-item").first().click();
    await page.getByTestId("command-insert").click();
    await expect(companionBox(page)).toHaveValue(/^git status/);
    await expect(page.getByTestId("claude-sessions")).toBeVisible();
    await companionBox(page).fill("");

    // It is no pane of Terminals.
    await page.getByTestId("rail-terminals").click();
    await expect(page.getByTestId("pane")).toHaveCount(2);
    expect(Object.values((await app_(page)).terminalOf)).not.toContain(terminal);

    // A reloaded window finds it beside its session again, and still not among the panes.
    await page.reload();
    await page.waitForFunction(() => "__szpTest" in window);
    await expect(page.getByTestId("pane")).toHaveCount(2);
    await openClaude(page, "sessions");
    await page.locator(`[data-testid=mini-card][data-session="${made!.id}"]`).or(cell).first().click();
    await expect(companion(page)).toHaveAttribute("data-terminal-id", terminal);
    await expect.poll(() => textOf(page, terminal)).toContain(`ici: ${folder}`);

    await companion(page).getByTestId("close-companion").click();
    await gone(page, terminal, pid);
    expect(await ids(page), "the session's own terminal stays").toContain(own);

    // Again, then the session is ended while a command still runs beside it.
    const second = await openBeside(page);
    const pid2 = await shellPid(page);
    await companionBox(page).fill("Start-Sleep -Seconds 120");
    await companionBox(page).press("Enter");
    await expect(companion(page).getByTestId("running-line")).toBeVisible();
    await page.getByTestId("session-details").locator("xpath=ancestor::aside").getByTestId("end-session").click();
    await expect(page.getByRole("alertdialog")).toContainText("A command is still running in the terminal beside the session. It will be stopped too.");
    await page.getByTestId("dialog-confirm").click();
    await gone(page, second, pid2);
    await expect.poll(async () => (await sessions(page))[0]?.state.value, { timeout: 30_000 }).toBe("ended");
  });

  // The shell ends with its session being ended or removed by the user. A program that leaves on its
  // own takes nothing with it: what runs beside (a dev server, say) is not stopped behind the user's back.
  test("Claude leaving by itself keeps the shell usable; removing the session closes it", async ({ szp }) => {
    test.setTimeout(180_000);
    await quiet(szp);
    const { page } = szp;
    await session(page);
    const terminal = await openBeside(page);
    const pid = await shellPid(page);
    // The program itself is told to leave, in its own terminal.
    await page.getByTestId("session-cell").locator(".xterm-helper-textarea").first().focus();
    await page.keyboard.type("/exit");
    await page.keyboard.press("Enter");
    await expect.poll(async () => (await sessions(page))[0]?.state.value, { timeout: 30_000 }).toBe("ended");
    await expect(companion(page)).toBeVisible();
    expect(await runBeside(page, "Write-Output 'encore là'")).toMatchObject({ state: "ok" });
    await openClaude(page, "dashboard");
    await page.getByTestId("remove-session").click();
    await page.getByTestId("dialog-confirm").click();
    await expect.poll(async () => (await sessions(page)).length).toBe(0);
    await gone(page, terminal, pid);
  });
});

// With the window exactly as a new user has it: the top hides over Sessions.
test.describe("the top that hides, under Windows' own buttons", () => {
  test.use({ launch: { ...fake, defaults: true } });

  interface Rect {
    name: string;
    x: number;
    y: number;
    width: number;
    height: number;
    hit: boolean;
  }

  /** Where Windows draws Close, Maximize and Minimize over the page. */
  const captions = (page: Page) =>
    page.evaluate(() => {
      const overlay = (navigator as unknown as { windowControlsOverlay: { visible: boolean; getTitlebarAreaRect(): DOMRect } }).windowControlsOverlay;
      const area = overlay.getTitlebarAreaRect();
      return { visible: overlay.visible, left: area.right, right: window.innerWidth, bottom: area.bottom };
    });

  /** Every button of these parts (headers and bars, which do not scroll): where it is, and whether a click at its middle reaches it. */
  const buttons = (page: Page, selector: string): Promise<Rect[]> =>
    page.locator(selector).evaluateAll((parts) =>
      parts
        .flatMap((part) => [...part.querySelectorAll<HTMLButtonElement>("button")])
        .filter((b) => b.getBoundingClientRect().width > 0 && !b.disabled)
        .map((b) => {
          const r = b.getBoundingClientRect();
          const found = document.elementFromPoint(r.x + r.width / 2, r.y + r.height / 2);
          return { name: b.dataset["testid"] ?? b.getAttribute("aria-label") ?? b.textContent ?? "?", x: r.x, y: r.y, width: r.width, height: r.height, hit: found !== null && b.contains(found) };
        }),
    );

  async function clear(page: Page, selector: string, label: string): Promise<void> {
    await expect(async () => {
      const area = await captions(page);
      expect(area.visible, "the window draws its buttons over the page").toBe(true);
      expect(area.right - area.left, "and they take room").toBeGreaterThan(90);
      const found = await buttons(page, selector);
      expect(found.length, `${label}: buttons found`).toBeGreaterThan(0);
      const under = found.filter((b) => b.x + b.width > area.left + 0.5 && b.y < area.bottom - 0.5).map((b) => b.name);
      expect(under, `${label}: buttons under the window's own`).toEqual([]);
      expect(found.filter((b) => !b.hit).map((b) => b.name), `${label}: buttons that something covers`).toEqual([]);
    }).toPass({ timeout: 10_000 });
  }

  const head = (page: Page) => page.getByTestId("claude-head");
  const hidden = async (page: Page, is: boolean) => {
    await expect(head(page)).toHaveAttribute("data-hidden", String(is));
    await expect(page.getByTestId("title-strip")).toHaveAttribute("data-hidden", String(is));
  };
  const region = (page: Page, selector: string) => page.locator(selector).first().evaluate((e) => getComputedStyle(e).getPropertyValue("-webkit-app-region"));
  const top = (page: Page) => page.mouse.move(500, 1);
  const away = (page: Page) => page.mouse.move(500, 400);

  test("hidden: the cells' buttons stay clear and terminals keep their size; revealed: the strip works and drags", async ({ szp }) => {
    test.setTimeout(240_000);
    await quiet(szp);
    const { app, page } = szp;
    await app.evaluate(({ BrowserWindow }) => {
      const window = BrowserWindow.getAllWindows()[0]!;
      window.unmaximize();
      window.setContentSize(1200, 700);
    });
    await session(page);
    expect((await view(page)).autoHide).toBe(true);
    await away(page);
    await hidden(page, true);
    const own = (await sessions(page))[0]!.terminalId!;

    const headers = "[data-testid=cell-header]";
    const panel = "[data-testid=claude-sessions] aside > header";
    const details = page.getByTestId("toggle-session-details");
    const reveal = async () => {
      await top(page);
      await hidden(page, false);
      await expect(head(page)).toBeInViewport({ ratio: 1 });
    };
    const leave = async () => {
      await away(page);
      await hidden(page, true);
    };

    await clear(page, headers, "one cell, with details");
    await clear(page, panel, "details panel");
    const before = await sizeOf(page, own);
    await shot(page, "desktop-sessions-top-hidden");

    await reveal();
    expect(await sizeOf(page, own), "revealing resizes nothing").toEqual(before);
    expect(await region(page, "[data-testid=title-strip]")).toBe("drag");
    for (const id of ["new-terminal", "new-menu", "strip-commands", "strip-folders"]) expect(await region(page, `[data-testid=${id}]`), id).toBe("no-drag");
    await clear(page, "[data-testid=title-strip]", "title strip");
    await clear(page, "[data-testid=claude-head]", "bar of the view");
    await shot(page, "desktop-sessions-top-revealed");
    await details.click();
    await leave();
    expect(await region(page, "[data-testid=title-strip]"), "out of sight it is no window caption").toBe("no-drag");
    await clear(page, headers, "one cell, without details");

    // A second session side by side.
    await reveal();
    await page.getByTestId("new-session-button").click();
    await page.getByTestId("first-prompt").fill("do the work");
    await page.getByTestId("start-session").click();
    await expect.poll(async () => (await sessions(page)).filter((s) => s.state.value === "done").length, { timeout: 60_000 }).toBe(2);
    const shown = await page.getByTestId("session-cell").getAttribute("data-session");
    const other = (await sessions(page)).find((s) => s.id !== shown)!;
    await page.locator(`[data-testid=mini-pin][data-session="${other.id}"]`).click();
    await expect(page.getByTestId("session-cell")).toHaveCount(2);
    await leave();
    await clear(page, headers, "two cells, without details");
    await reveal();
    await details.click();
    await leave();
    await clear(page, headers, "two cells, with details");
    await clear(page, panel, "details panel beside two cells");

    // The side panel, opened from the revealed strip, stays below the window's buttons.
    await reveal();
    await page.getByTestId("strip-commands").click();
    await expect(page.getByTestId("panel-commands")).toBeVisible();
    await leave();
    await clear(page, "[data-testid=panel-commands] > header", "Commands panel");
    await clear(page, headers, "cells beside the open panel");
    await reveal();
    await page.getByTestId("new-terminal").click();
    await expect.poll(async () => Object.values((await app_(page)).terminals).filter((t) => t.kind === "powershell").length).toBeGreaterThan(0);
  });
});

test.describe("first start", () => {
  test.use({ launch: { welcome: true, env: fake.env } });

  test("the welcome applies each choice to the real app, opens the tour, and does not come back", async ({ szp }) => {
    test.setTimeout(240_000);
    const { page, app } = szp;
    const setting = async (key: string) => (await page.evaluate(() => (window as unknown as { szpshell: { state: { settings(): Promise<Record<string, unknown>> } } }).szpshell.state.settings()))[key];
    await expect(page.getByTestId("welcome")).toBeVisible();
    await expect(page.getByTestId("welcome-step-language")).toBeVisible();
    expect(await setting("welcomeSeen")).toBe(false);
    await shot(page, "desktop-welcome");

    await page.getByTestId("welcome-language-fr").click();
    await expect(page.locator("html")).toHaveAttribute("lang", "fr");
    await expect(page.getByTestId("welcome-next")).toHaveText("Continuer");
    await expect.poll(() => setting("language")).toBe("fr");
    await page.getByTestId("welcome-next").click();
    await page.getByTestId("welcome-theme-dark").click();
    await expect(page.locator("html")).toHaveAttribute("data-theme", "dark");
    await expect.poll(() => setting("theme")).toBe("dark");
    await page.getByTestId("welcome-next").click();
    // The shells are the ones really found here: PowerShell 5.1 and cmd are part of Windows.
    await expect(page.getByTestId("welcome-profile-powershell")).toBeVisible({ timeout: 30_000 });
    await page.getByTestId("welcome-profile-cmd").click();
    await expect.poll(() => setting("defaultProfileId")).toBe("cmd");
    await page.getByTestId("welcome-step-terminal").getByRole("radiogroup").last().getByText("16", { exact: true }).click();
    await expect.poll(() => setting("terminalFontSize")).toBe(16);
    await page.getByTestId("welcome-next").click();
    // The stand-in Claude Code is found, so its step is there.
    await expect(page.getByTestId("welcome-step-claude")).toBeVisible();
    await page.getByTestId("welcome-notifications").getByRole("switch").click();
    await expect.poll(() => setting("notifications")).toBe(false);
    await page.getByTestId("welcome-finish").click();

    await expect(page.getByTestId("welcome")).toHaveCount(0);
    await expect(page.getByTestId("tour")).toHaveAttribute("data-step", "box");
    await expect(page.getByTestId("tour-spotlight")).toHaveCount(0);
    await expect.poll(() => setting("welcomeSeen")).toBe(true);
    for (let step = 0; step < 7; step++) await page.getByTestId("tour-next").click();
    await expect(page.getByTestId("tour")).toHaveCount(0);
    expect(await ids(page), "the tour opened nothing").toEqual([]);

    // The chosen shell is the one the + button opens.
    await page.getByTestId("start-new").click();
    await expect(page.getByTestId("pane")).toHaveCount(1);
    await expect.poll(async () => Object.values((await app_(page)).terminals).map((t) => t.kind)).toEqual(["cmd"]);
    await expect(box(page)).toBeVisible({ timeout: 30_000 });
    expect(await app.evaluate(() => (globalThis as unknown as { __szpExternalRequests: string[] }).__szpExternalRequests)).toEqual([]);

    await szp.close();
    const again = await launchApp({ userData: szp.userData, asStored: true });
    try {
      await expect(again.page.getByTestId("start-screen")).toBeVisible();
      await expect(again.page.getByTestId("welcome")).toHaveCount(0);
      await expect(again.page.locator("html")).toHaveAttribute("data-theme", "dark");
      await expect(again.page.locator("html")).toHaveAttribute("lang", "fr");
      expect(again.problems).toEqual([]);
    } finally {
      await again.close();
    }
  });
});
