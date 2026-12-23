// SSH, serial, folder search and projects on the packaged app (SPEC 7.4, 9, 10). The test mode
// swaps in a fake ssh, which connects nowhere, and a serial port that exists only in memory.
// No native file window is ever opened: it would wait on the owner's screen.
import { expect } from "@playwright/test";
import type { Page } from "@playwright/test";
import { createServer } from "node:net";
import { mkdirSync, writeFileSync } from "node:fs";
import path from "node:path";
import { projectRoot, type App } from "./support/desktop";
import { appState, blocks, boxText, cwd, openShell, test, text } from "./support/drive";

const terminalIds = (page: Page) => page.evaluate(() => (window as unknown as { __szpTest: { terminalIds(): string[] } }).__szpTest.terminalIds());
const textOf = (page: Page, id: string) => page.evaluate((i) => (window as unknown as { __szpTest: { terminalText(i: string): string } }).__szpTest.terminalText(i), id);

test.describe("SSH", () => {
  test.use({ launch: { env: { SZPSHELL_SSH_BIN: path.join(projectRoot, "desktop/tests/fixtures/fake-ssh.mjs") } } });

  async function connect(page: Page, host: string): Promise<void> {
    await page.getByTestId("new-menu").click();
    await page.getByTestId("new-ssh").click();
    await page.getByTestId("ssh-add").click();
    await page.getByTestId("ssh-name").fill("Mon Pi");
    await page.getByTestId("ssh-host").fill(host);
    await page.getByTestId("ssh-user").fill("ada");
    await page.getByTestId("ssh-save").click();
    await page.getByTestId("ssh-connect").click();
    await expect(page.getByTestId("pane")).toHaveCount(1);
  }

  test("connects with an argument array and takes keys", async ({ szp: { page } }) => {
    await connect(page, "pi.local");
    await expect.poll(async () => textOf(page, (await terminalIds(page))[0]!), { timeout: 20_000 }).toContain("ada@pi.local:~ $");
    expect(await text(page)).toContain('"ada@pi.local"');
    await page.locator("[data-testid=pane] .xterm-helper-textarea").focus();
    await page.keyboard.type("uname");
    await page.keyboard.press("Enter");
    await expect.poll(() => text(page)).toContain("ran:uname");
    await expect(page.getByTestId("connection-help")).toHaveCount(0);
  });

  for (const [host, what] of [
    ["absent.local", /could not be found|not be found|not found/i],
    ["refused.local", /does not accept SSH connections/],
    ["wronguser.local", /user|key|password/i],
  ] as const) {
    test(`${host}: the failure is explained`, async ({ szp: { page } }) => {
      await connect(page, host);
      await expect(page.getByTestId("connection-help")).toContainText(what, { timeout: 20_000 });
    });
  }

  test("changed key: the fix is inserted in a shell, not run", async ({ szp: { page } }) => {
    await openShell(page, "powershell");
    await connect2(page);
    const help = page.getByTestId("connection-help");
    await expect(help).toBeVisible({ timeout: 20_000 });
    await help.getByTestId("insert-fix").click();
    await expect.poll(() => boxText(page)).toBe("ssh-keygen -R changed.local");
    expect(await blocks(page)).toEqual([]);
  });

  /** The same, when a shell is already open beside. */
  async function connect2(page: Page): Promise<void> {
    await page.getByTestId("new-menu").click();
    await page.getByTestId("new-ssh").click();
    await page.getByTestId("ssh-add").click();
    await page.getByTestId("ssh-name").fill("Mon Pi");
    await page.getByTestId("ssh-host").fill("changed.local");
    await page.getByTestId("ssh-save").click();
    await page.getByTestId("ssh-connect").click();
    await expect(page.getByTestId("pane")).toHaveCount(2);
  }
});

test.describe("board on USB (port in memory)", () => {
  test.use({ launch: { env: { SZPSHELL_SERIAL_MOCK: "1" } } });

  test("is listed, receives what is sent, lets go, comes back after an unplug", async ({ szp: { page } }) => {
    await page.getByTestId("new-menu").click();
    await page.getByTestId("new-serial").click();
    await expect(page.getByTestId("serial-port")).toContainText("SZP test board");
    await page.getByTestId("serial-connect").click();
    const status = page.getByTestId("serial-status");
    await expect(status).toHaveAttribute("data-state", "connected", { timeout: 15_000 });
    const line = page.getByTestId("serial-line");
    const send = async (value: string) => {
      await line.fill(value);
      await line.press("Enter");
    };
    await send("bonjour été");
    await expect.poll(() => text(page)).toContain("bonjour été");
    await page.getByTestId("serial-release").click();
    await expect(status).toHaveAttribute("data-state", "released");
    await page.getByTestId("serial-release").click();
    await expect(status).toHaveAttribute("data-state", "connected", { timeout: 15_000 });
    await send("!unplug");
    await expect(status).toHaveAttribute("data-state", "reconnecting");
    await expect(status).toHaveAttribute("data-state", "connected", { timeout: 20_000 });
    await send("encore");
    await expect.poll(() => text(page)).toContain("encore");
  });
});

/** Writes files under the invented home, then has the app index it again. */
async function invent(szp: App, files: Record<string, string>): Promise<void> {
  for (const [file, content] of Object.entries(files)) {
    mkdirSync(path.dirname(path.join(szp.home, file)), { recursive: true });
    writeFileSync(path.join(szp.home, file), content);
  }
  await szp.page.evaluate((root) => (window as unknown as { szpshell: { state: { saveSettings(p: object): Promise<unknown> } } }).szpshell.state.saveSettings({ indexedRoots: [root] }), szp.home);
}
const found = (page: Page, query: string) =>
  page.evaluate(async (q) => (await (window as unknown as { szpshell: { files: { findFolders(q: string, n: number): Promise<Array<{ path: string }>> } } }).szpshell.files.findFolders(q, 5)).map((h) => h.path), query);

for (const profile of ["powershell", "cmd", "gitbash"]) {
  test(`${profile}: folder search goes to a folder with a space and an accent`, async ({ szp }) => {
    const { page } = szp;
    await invent(szp, { "travaux/atelier vélo été/notes.txt": "x" });
    await expect.poll(async () => (await found(page, "atelier velo")).length, { timeout: 30_000 }).toBeGreaterThan(0);
    await openShell(page, profile);
    await page.keyboard.press("Control+Shift+O");
    await page.getByTestId("folder-search").fill("atelier velo");
    await expect(page.getByTestId("folder-results")).toContainText("atelier vélo été");
    await page.getByTestId("folder-search").press("Enter");
    await expect.poll(() => cwd(page), { timeout: 20_000 }).toBe(path.join(szp.home, "travaux", "atelier vélo été"));
  });
}

test.describe("projects", () => {
  /** A server that says its address, and ends by itself after two minutes whatever happens. */
  const server = (port: number) =>
    `const s = require("node:http").createServer((q, r) => r.end("ok"));\ns.on("error", (e) => { console.log("Error: listen " + e.code + ": address already in use :::${port}"); process.exit(1); });\ns.listen(${port}, () => console.log("Local: http://localhost:${port}/"));\nsetTimeout(() => process.exit(0), 120000);\n`;
  const freePort = () =>
    new Promise<number>((resolve) => {
      const probe = createServer().listen(0, () => {
        const { port } = probe.address() as { port: number };
        probe.close(() => resolve(port));
      });
    });

  async function add(szp: App, port: number): Promise<void> {
    const { page } = szp;
    await invent(szp, {
      "projets/station é/package.json": JSON.stringify({ name: "station", scripts: { dev: "node server.js" } }),
      "projets/station é/server.js": server(port),
    });
    await page.getByTestId("rail-projects").click();
    await expect
      .poll(async () => {
        await page.getByTestId("discover-projects").first().click();
        // The answer takes a moment: the list, or the line saying that there is none.
        await expect(page.getByTestId("discover-list").locator("li, p").first()).toBeVisible();
        const count = await page.getByTestId("discover-list").locator("li").count();
        if (count === 0) await page.keyboard.press("Escape");
        return count;
      }, { timeout: 30_000 })
      .toBeGreaterThan(0);
    await page.getByTestId("discover-list").locator("li").filter({ hasText: "station é" }).getByRole("button").click();
    await page.keyboard.press("Escape");
    await expect(page.getByTestId("project-card")).toHaveCount(1);
  }

  test("a list of found projects closed before it arrived stays closed", async ({ szp: { app, page } }) => {
    // The answer is held back until after Escape, as a slow disk would.
    await app.evaluate(({ ipcMain }) => {
      ipcMain.removeHandler("szp:projects.discover");
      ipcMain.handle("szp:projects.discover", () => new Promise((resolve) => Object.assign(globalThis, { answer: () => resolve([]) })));
    });
    await page.getByTestId("rail-projects").click();
    await page.getByTestId("discover-projects").first().click();
    await expect(page.getByTestId("discover-list")).toBeVisible();
    await page.keyboard.press("Escape");
    await expect(page.getByTestId("discover-list")).toHaveCount(0);
    await app.evaluate(() => (globalThis as unknown as { answer(): void }).answer());
    // Answers come back in order: once this one is here and drawn, the held one was handled.
    await page.evaluate(async () => {
      await (window as unknown as { szpshell: { state: { settings(): Promise<unknown> } } }).szpshell.state.settings();
      await new Promise((drawn) => requestAnimationFrame(() => requestAnimationFrame(drawn)));
    });
    await expect(page.getByTestId("discover-list")).toHaveCount(0);
  });

  test("nothing runs before the click; running, then an address; Stop", async ({ szp }) => {
    const { page } = szp;
    await add(szp, await freePort());
    expect(await terminalIds(page)).toEqual([]);
    await page.getByTestId("project-start").click();
    await expect(page.getByTestId("confirm-command")).toContainText("npm.cmd run dev");
    expect(await terminalIds(page)).toEqual([]);
    await page.getByTestId("confirm-run").click();
    await expect.poll(async () => (await terminalIds(page)).length).toBe(1);
    await page.getByTestId("rail-projects").click();
    await expect(page.getByTestId("run-line")).toHaveAttribute("data-state", "running", { timeout: 30_000 });
    // Not clicked: it would open the owner's browser.
    await expect(page.getByTestId("open-browser")).toBeVisible({ timeout: 30_000 });
    const [id] = await terminalIds(page);
    expect((await blocks(page, id)).map((b) => b.command)).toEqual(["npm.cmd run dev"]);
    await page.getByTestId("run-stop").click();
    await expect(page.getByTestId("run-line")).not.toHaveAttribute("data-state", /running|stopping/, { timeout: 20_000 });
    await expect.poll(async () => (await appState(page)).terminals[id!]?.state).toBe("prompt");
  });

  test("Stop sends one Ctrl+C to a command that asks nothing", async ({ szp }) => {
    const { page } = szp;
    await add(szp, await freePort());
    // Takes Ctrl+C as a key and counts them, then ends by itself: a second one would show in the total.
    const command =
      "& { [Console]::TreatControlCAsInput = $true; $n = 0; $end = [DateTime]::Now.AddMinutes(2); 'waiting'; " +
      "while ([DateTime]::Now -lt $end) { while ([Console]::KeyAvailable) { if ([int][Console]::ReadKey($true).KeyChar -eq 3) { $n++; if ($n -eq 1) { $end = [DateTime]::Now.AddSeconds(4) } } }; Start-Sleep -Milliseconds 50 }; " +
      '[Console]::TreatControlCAsInput = $false; "interrupts: $n" }';
    await page.evaluate(async (command) => {
      type Saved = { chosen: object[]; mainActionId?: string };
      const api = (window as unknown as { szpshell: { projects: { list(): Promise<Saved[]>; save(p: Saved): Promise<unknown> } } }).szpshell.projects;
      const [project] = await api.list();
      const action = { id: "count", label: "count", command, cwd: "", role: "start", reason: { key: "", detail: "" }, source: "user", hidden: false, confirmed: true };
      await api.save({ ...project!, chosen: [action], mainActionId: "count" });
    }, command);
    await page.reload();
    await page.getByTestId("rail-projects").click();
    await page.getByTestId("project-start").click();
    await expect.poll(async () => (await terminalIds(page)).length).toBe(1);
    const [id] = await terminalIds(page);
    await expect.poll(() => textOf(page, id!), { timeout: 30_000 }).toMatch(/^waiting/m);
    await page.getByTestId("rail-projects").click();
    await page.getByTestId("run-stop").click();
    await expect.poll(() => textOf(page, id!), { timeout: 20_000 }).toMatch(/interrupts: \d/);
    expect(await textOf(page, id!)).toContain("interrupts: 1");
  });

  test("a busy port names who holds it, and ending it asks first", async ({ szp }) => {
    const { page } = szp;
    const holder = createServer();
    const port = await new Promise<number>((resolve) => holder.listen(0, () => resolve((holder.address() as { port: number }).port)));
    try {
      await add(szp, port);
      await page.getByTestId("project-start").click();
      await page.getByTestId("confirm-run").click();
      await expect.poll(async () => (await terminalIds(page)).length).toBe(1);
      await page.getByTestId("rail-projects").click();
      // The holder is this test's own process: it must only ever be asked about, never ended.
      await expect(page.getByTestId("busy-port")).toContainText(new RegExp(`Port ${port} is used by node`), { timeout: 30_000 });
      await page.getByTestId("end-port-user").click();
      await page.getByTestId("dialog-cancel").click({ timeout: 5000 });
      expect(holder.listening).toBe(true);
    } finally {
      holder.close();
    }
  });
});
