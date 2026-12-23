// macOS smoke test of the packaged app, second part: projects, ports, folders, the shell beside a
// session, the user's own shell setup, and the window. Every expectation is proven by what the shell,
// a process or the fake did. Everything lives in the invented home of the test.
import { expect } from "@playwright/test";
import type { Page } from "@playwright/test";
import { spawn, type ChildProcess } from "node:child_process";
import { mkdirSync, writeFileSync } from "node:fs";
import { connect } from "node:net";
import path from "node:path";
import { mac, projectRoot, shot, type App } from "./support/desktop";
import { activeId, appState, blocks, box, cwd, openShell, run, submit, terminalIds, terminalState, terminalText, test, text } from "./support/drive";
import { openClaude, sessions } from "./support/claude";

test.skip(!mac, "macOS only");

const alive = (pid: number): boolean => {
  try {
    process.kill(pid, 0);
    return true;
  } catch {
    return false;
  }
};

/** Collects every byte that reaches the window from now on, to tell afterwards what a shell really sent. */
const record = (page: Page) =>
  page.evaluate(() => {
    const w = window as unknown as { __raw: string; szpshell: { terminals: { onData(listener: (id: string, data: string) => void): void } } };
    w.__raw = "";
    w.szpshell.terminals.onData((id, data) => void (w.__raw += `\n[${id}]${data}`));
  });

async function keepRecord(page: Page, name: string, blocksSeen: unknown): Promise<void> {
  const data = await page.evaluate(() => (window as unknown as { __raw: string }).__raw);
  mkdirSync(path.join(projectRoot, "e2e/shots"), { recursive: true });
  writeFileSync(path.join(projectRoot, "e2e/shots", `${name}.json`), JSON.stringify({ blocks: blocksSeen, data }, null, 1));
}

/** A folder with a package.json and its files, added with the button; the system's folder window is stood in for. */
async function addProject(szp: App, name: string, scripts: Record<string, string>, files: Record<string, string> = {}): Promise<string> {
  const { app, page } = szp;
  const folder = path.join(szp.home, "projets", name);
  mkdirSync(folder, { recursive: true });
  writeFileSync(path.join(folder, "package.json"), JSON.stringify({ name: "essai", version: "1.0.0", scripts }));
  for (const [file, content] of Object.entries(files)) writeFileSync(path.join(folder, file), content);
  await app.evaluate(({ dialog }, picked) => {
    dialog.showOpenDialog = () => Promise.resolve({ canceled: false, filePaths: [picked] });
  }, folder);
  await page.getByTestId("rail-projects").click();
  await page.getByTestId("add-project").first().click();
  await expect(page.getByTestId("project-card")).toHaveCount(1);
  return folder;
}

test.describe("projects", () => {
  // npm must not go looking for a newer npm.
  test.use({ launch: { env: { npm_config_update_notifier: "false" } } });

  test("plain npm run, in a zsh in the project's folder; Stop ends what runs on", async ({ szp }) => {
    const { page } = szp;
    const folder = await addProject(
      szp,
      "station météo",
      { dev: "echo said-by-npm && pwd", serve: "node loop.js" },
      // Ends by itself after two minutes whatever happens.
      { "loop.js": 'console.log("loop-pid=" + process.pid);\nsetInterval(() => {}, 1000);\nsetTimeout(() => process.exit(0), 120000);\n' },
    );
    expect(await terminalIds(page), "nothing runs before a click").toEqual([]);
    await record(page);
    await page.getByTestId("project-start").click();
    await expect(page.getByTestId("confirm-command")).toContainText("npm run dev");
    await expect(page.getByTestId("confirm-command")).not.toContainText("npm.cmd");
    await page.getByTestId("confirm-run").click();
    await expect.poll(async () => (await terminalIds(page)).length).toBe(1);
    const [first] = await terminalIds(page);
    await expect.poll(() => terminalText(page, first!), { timeout: 30_000 }).toMatch(/^said-by-npm$/m);
    await expect.poll(async () => (await terminalText(page, first!)).normalize()).toContain(`\n${folder.normalize()}`);
    await expect.poll(async () => (await blocks(page, first)).at(-1)?.state).not.toBe("running");
    await keepRecord(page, "project-stream", await blocks(page, first));
    await expect.poll(async () => (await blocks(page, first)).map((b) => [b.command, b.state])).toEqual([["npm run dev", "ok"]]);
    expect((await appState(page)).terminals[first!]).toMatchObject({ kind: "zsh" });

    await page.getByTestId("rail-projects").click();
    await page.getByTestId("project-actions").click();
    await page.getByTestId("project-action").filter({ hasText: "serve" }).click();
    await expect(page.getByTestId("confirm-command")).toContainText("npm run serve");
    await page.getByTestId("confirm-run").click();
    await expect.poll(async () => (await terminalIds(page)).length).toBe(2);
    const second = (await terminalIds(page)).find((id) => id !== first)!;
    await expect.poll(() => terminalText(page, second), { timeout: 30_000 }).toMatch(/^loop-pid=\d+/m);
    const pid = Number(/^loop-pid=(\d+)/m.exec(await terminalText(page, second))![1]);
    expect(alive(pid), "the script is running").toBe(true);
    await page.getByTestId("rail-projects").click();
    const line = page.locator('[data-testid=run-line][data-action="serve"]');
    await expect(line).toHaveAttribute("data-state", "running");
    await shot(page, "mac-projects");
    await line.getByTestId("run-stop").click();
    await expect(line).not.toHaveAttribute("data-state", /running|stopping|stuck/, { timeout: 20_000 });
    await expect.poll(() => alive(pid), { message: "the node process has ended" }).toBe(false);
    await expect.poll(async () => (await appState(page)).terminals[second]?.state).toBe("prompt");
  });

  /** A node program of this test's own that listens on a free port and says which. */
  async function listener(): Promise<{ child: ChildProcess; port: number }> {
    // Written, not logged: the test runner's colour settings would dress a logged number in escape codes.
    const program = 'const s = require("node:http").createServer(); s.listen(0, () => process.stdout.write(s.address().port + "\\n")); setTimeout(() => process.exit(0), 150000);';
    const child = spawn(process.execPath, ["-e", program], { stdio: ["ignore", "pipe", "inherit"] });
    const port = await new Promise<number>((resolve, reject) => {
      child.stdout!.once("data", (data) => resolve(Number(String(data).trim())));
      child.once("error", reject);
    });
    return { child, port };
  }
  const running = (child: ChildProcess) => child.exitCode === null && child.signalCode === null;

  test("a busy port names the program; it is ended only after the yes, and nothing else", async ({ szp }) => {
    const { page } = szp;
    const holder = await listener();
    const bystander = await listener();
    try {
      await addProject(szp, "serveur", { dev: "node server.js" }, { "server.js": `require("node:http").createServer().listen(${holder.port});\nsetTimeout(() => process.exit(0), 60000);\n` });
      await page.getByTestId("project-start").click();
      await page.getByTestId("confirm-run").click();
      await expect.poll(async () => (await terminalIds(page)).length).toBe(1);
      await page.getByTestId("rail-projects").click();
      await expect(page.getByTestId("busy-port")).toContainText(new RegExp(`Port ${holder.port} is used by node`), { timeout: 30_000 });
      await shot(page, "mac-ports");
      await page.getByTestId("end-port-user").click();
      await page.getByTestId("dialog-cancel").click();
      await expect(page.getByTestId("dialog-cancel")).toHaveCount(0);
      expect(running(holder.child), "a no ends nothing").toBe(true);
      await page.getByTestId("end-port-user").click();
      await page.getByTestId("dialog-confirm").click();
      await expect.poll(() => running(holder.child), { message: "the holder has ended" }).toBe(false);
      await expect(page.getByTestId("busy-port")).toHaveCount(0);
      expect(running(bystander.child), "another node program is left alone").toBe(true);
    } finally {
      holder.child.kill();
      bystander.child.kill();
    }
  });
});

test("folders entered with cd are listed in the panel, and a click goes back", async ({ szp: { page, startFolder } }) => {
  const names = ["atelier été", "carnet de bord"];
  for (const name of names) mkdirSync(path.join(startFolder, name), { recursive: true });
  const here = async () => (await cwd(page)).normalize();
  await openShell(page, "zsh");
  expect(await run(page, "cd 'atelier été'")).toMatchObject({ state: "ok" });
  await expect.poll(here).toBe(path.join(startFolder, names[0]!).normalize());
  expect(await run(page, "cd '../carnet de bord'")).toMatchObject({ state: "ok" });
  await expect.poll(here).toBe(path.join(startFolder, names[1]!).normalize());

  await page.keyboard.press("Meta+Shift+O");
  const panel = page.getByTestId("panel-folders");
  await expect(panel).toBeVisible();
  for (const name of names) await expect(panel.getByTestId("folder-item").filter({ hasText: name })).toHaveCount(1);
  await shot(page, "mac-folders");
  await panel.getByTestId("folder-item").filter({ hasText: names[0]! }).click();
  await expect.poll(here).toBe(path.join(startFolder, names[0]!).normalize());
  // The shell itself is there, not only the header.
  expect(await run(page, 'echo "now in ${PWD##*/}"')).toMatchObject({ state: "ok" });
  await expect.poll(async () => (await text(page)).normalize()).toMatch(/^now in atelier été$/m);
});

test.describe("the shell beside a Claude session", () => {
  test.use({ launch: { env: { FAKE_CLAUDE_SCENARIO: "simple", FAKE_CLAUDE_SPEED: "4" } } });

  test("is a zsh in the session's folder", async ({ szp: { page, startFolder } }) => {
    mkdirSync(path.join(startFolder, "autre dossier é"), { recursive: true });
    await openShell(page, "zsh");
    await run(page, "cd 'autre dossier é'");
    const folder = path.join(startFolder, "autre dossier é").normalize();
    await expect.poll(async () => (await cwd(page)).normalize()).toBe(folder);
    await page.getByTestId("new-menu").click();
    await page.getByTestId("new-claude").click();
    await page.getByTestId("first-prompt").fill("do the work");
    await page.getByTestId("start-session").click();
    await expect.poll(async () => (await sessions(page))[0]?.state.value, { timeout: 60_000 }).toBe("done");
    expect((await sessions(page))[0]!.folder.normalize()).toBe(folder);

    await openClaude(page, "sessions");
    await page.getByTestId("session-terminal-beside").click();
    const beside = page.getByTestId("companion-pane");
    await expect(beside.getByTestId("input-box")).toBeVisible({ timeout: 45_000 });
    const id = (await beside.getAttribute("data-terminal-id"))!;
    await beside.getByTestId("input-box").fill('echo "shell=$ZSH_NAME here=${PWD##*/}"');
    await beside.getByTestId("input-box").press("Enter");
    await expect.poll(async () => (await terminalText(page, id)).normalize()).toMatch(/^shell=zsh here=autre dossier é$/m);
    await shot(page, "mac-beside");
  });
});

/** The number the shell prints for this variable. */
async function counted(page: Page, name: string, tag: string): Promise<number> {
  await run(page, `echo "${tag}=\${${name}:-0}"`);
  const line = new RegExp(`^${tag}=(\\d+)`, "m");
  await expect.poll(() => text(page)).toMatch(line);
  return Number(line.exec(await text(page))![1]);
}

/** What both shells must still do with the user's own setup in place. */
async function userSetupHolds(page: Page): Promise<void> {
  await run(page, "ll");
  await expect.poll(() => text(page)).toMatch(/^alias-works$/m);
  expect(await run(page, "false")).toMatchObject({ command: "false", state: "failed", exitCode: 1 });
  expect(await run(page, "(exit 7)")).toMatchObject({ state: "failed", exitCode: 7 });
  await run(page, "echo \"zdot=${ZDOTDIR-none}\"; zsh -c 'echo \"child=${ZDOTDIR-none}\"'");
  await expect.poll(() => text(page)).toMatch(/^zdot=none\nchild=none$/m);
}

test("zsh with the user's own prompt, alias, history file and precmd", async ({ szp: { page, home } }) => {
  writeFileSync(
    path.join(home, ".zshrc"),
    [
      // What macOS had set for this file to see.
      'echo "seen-hist=${HISTFILE-none}"',
      'HISTFILE="$HOME/mon historique"',
      "PROMPT='my-own-prompt %# '",
      "alias ll='echo alias-works'",
      "precmd() { SZP_THEIRS=$((${SZP_THEIRS:-0}+1)) }",
      "",
    ].join("\n"),
  );
  await openShell(page, "zsh");
  await expect.poll(() => text(page)).toContain("my-own-prompt %");
  // Not beside SZPShell's own startup files.
  expect(await text(page)).toContain(`seen-hist=${path.join(home, ".zsh_history")}`);
  await userSetupHolds(page);
  const before = await counted(page, "SZP_THEIRS", "first");
  expect(await counted(page, "SZP_THEIRS", "second"), "the user's precmd still runs").toBeGreaterThan(before);
  await expect(box(page)).toBeVisible();
  await shot(page, "mac-user-setup-zsh");
});

test("bash with the user's own prompt, alias, PROMPT_COMMAND and DEBUG trap", async ({ szp: { page, home } }) => {
  writeFileSync(
    path.join(home, ".bash_profile"),
    [
      "PS1='my-own-bash\\$ '",
      "alias ll='echo alias-works'",
      // A trailing semicolon, as in the common `PROMPT_COMMAND="history -a; $PROMPT_COMMAND"`.
      "PROMPT_COMMAND='SZP_THEIRS=$((${SZP_THEIRS:-0}+1));'",
      "trap 'SZP_TRAPPED=$((${SZP_TRAPPED:-0}+1))' DEBUG",
      "",
    ].join("\n"),
  );
  await openShell(page, "bash");
  await expect.poll(() => text(page)).toContain("my-own-bash$");
  await userSetupHolds(page);
  const prompts = await counted(page, "SZP_THEIRS", "first");
  expect(await counted(page, "SZP_THEIRS", "second"), "the user's PROMPT_COMMAND still runs").toBeGreaterThan(prompts);
  const traps = await counted(page, "SZP_TRAPPED", "third");
  expect(await counted(page, "SZP_TRAPPED", "fourth"), "the user's DEBUG trap still runs").toBeGreaterThan(traps);
  expect(await text(page)).not.toContain("syntax error");
  await shot(page, "mac-user-setup-bash");
});

test("split with Command+D, a second workspace, and a reload brings all of it back", async ({ szp: { page } }) => {
  const marked = async (marker: string) => {
    await run(page, `echo ${marker}`);
    await expect.poll(() => text(page)).toMatch(new RegExp(`^${marker}$`, "m"));
    return activeId(page);
  };
  await openShell(page, "zsh");
  const left = await marked("left-marker");
  await page.keyboard.press("Meta+d");
  await expect(page.getByTestId("pane")).toHaveCount(2);
  await expect.poll(() => activeId(page)).not.toBe(left);
  await expect.poll(() => terminalState(page)).toBe("prompt");
  const right = await marked("right-marker");
  await shot(page, "mac-split");

  await page.keyboard.press("Meta+n");
  await expect(page.getByTestId("workspace-tab")).toHaveCount(2);
  await openShell(page, "zsh");
  const other = await marked("other-marker");
  // The layout is written a moment after a change: reload once it is.
  await expect
    .poll(() =>
      page.evaluate(async () => {
        const stored = await (window as unknown as { szpshell: { state: { workspaces(): Promise<{ last: { workspaces: unknown[] } | null }> } } }).szpshell.state.workspaces();
        return [stored.last?.workspaces.length, JSON.stringify(stored.last).split('"profileId"').length - 1];
      }),
    )
    .toEqual([2, 3]);
  // Still at work across the reload.
  const previous = await submit(page, "sleep 5; echo after-the-reload");

  await page.reload();
  await page.waitForFunction(() => "__szpTest" in window);
  await expect(page.getByTestId("workspace-tab")).toHaveCount(2);
  await expect(page.getByTestId("pane")).toHaveCount(1);
  expect(await activeId(page)).toBe(other);
  await expect.poll(() => text(page), { timeout: 20_000 }).toMatch(/^after-the-reload$/m);
  await expect.poll(async () => (await blocks(page)).at(-1)).toMatchObject({ command: "sleep 5; echo after-the-reload", state: "ok" });
  expect((await blocks(page)).at(-1)!.id).not.toBe(previous);
  expect(await text(page)).toMatch(/^other-marker$/m);

  await page.getByTestId("workspace-tab").first().click();
  await expect(page.getByTestId("pane")).toHaveCount(2);
  expect((await terminalIds(page)).sort()).toEqual([left, right, other].sort());
  await expect.poll(() => terminalText(page, left)).toMatch(/^left-marker$/m);
  await expect.poll(() => terminalText(page, right)).toMatch(/^right-marker$/m);
  await shot(page, "mac-workspaces");
});

test.describe("a Claude session's terminal in the Sessions view", () => {
  test.use({ launch: { env: { FAKE_CLAUDE_SCENARIO: "simple", FAKE_CLAUDE_SPEED: "4" } } });

  test("Command+V pastes, Command+C copies what is selected, Command+F finds", async ({ szp: { app, page } }) => {
    await openClaude(page);
    await page.getByTestId("new-session-button").click();
    await page.getByTestId("first-prompt").fill("do the work");
    await page.getByTestId("start-session").click();
    await expect.poll(async () => (await sessions(page))[0]?.state.value, { timeout: 60_000 }).toBe("done");
    await openClaude(page, "sessions");
    const id = (await sessions(page))[0]!.terminalId!;
    const cell = page.getByTestId("session-cell");
    await expect.poll(() => terminalText(page, id)).toContain("hello.txt");

    await app.evaluate(({ clipboard }) => clipboard.writeText("texte collé été"));
    await cell.locator(".xterm-helper-textarea").focus();
    await page.keyboard.press("Meta+v");
    await expect.poll(() => terminalText(page, id)).toContain("texte collé été");
    // Once, not twice: the app and the Edit menu must not both paste.
    expect((await terminalText(page, id)).split("texte collé été")).toHaveLength(2);

    // Select everything on screen with the mouse, as a user would.
    await app.evaluate(({ clipboard }) => clipboard.writeText("nothing was copied"));
    const area = (await cell.locator(".xterm-screen").boundingBox())!;
    await page.mouse.move(area.x + 1, area.y + 1);
    await page.mouse.down();
    await page.mouse.move(area.x + area.width - 2, area.y + area.height - 2, { steps: 5 });
    await page.mouse.up();
    await page.keyboard.press("Meta+c");
    await expect.poll(() => app.evaluate(({ clipboard }) => clipboard.readText())).toContain("texte collé été");

    await page.keyboard.press("Meta+f");
    const field = page.getByTestId("find-field");
    await expect(field).toBeFocused();
    await field.fill("hello.txt");
    await expect(page.getByRole("search")).not.toContainText("No match");
    await shot(page, "mac-claude-keys");
    await page.keyboard.press("Escape");
    await expect(field).toHaveCount(0);
    await expect(cell).toBeVisible();
  });
});

/** True while something accepts connections on this port of this computer. */
const listening = (port: number): Promise<boolean> =>
  new Promise((resolve) => {
    const socket = connect({ port, host: "localhost" });
    const answer = (yes: boolean) => {
      socket.destroy();
      resolve(yes);
    };
    socket.once("connect", () => answer(true));
    socket.once("error", () => answer(false));
  });

test("closing a pane ends the server started in it, and frees its port", async ({ szp: { page, startFolder } }) => {
  // Ends by itself after two minutes whatever happens.
  writeFileSync(
    path.join(startFolder, "serveur.js"),
    'const s = require("node:http").createServer();\ns.listen(0, () => console.log("port=" + s.address().port + " pid=" + process.pid));\nsetTimeout(() => process.exit(0), 120000);\n',
  );
  await openShell(page, "zsh");
  await submit(page, "node serveur.js");
  await expect.poll(() => text(page), { timeout: 20_000 }).toMatch(/^port=\d+ pid=\d+/m);
  const [, port, pid] = /^port=(\d+) pid=(\d+)/m.exec(await text(page))!;
  expect(await listening(Number(port))).toBe(true);
  await page.keyboard.press("Meta+w");
  await page.getByTestId("dialog-confirm").click();
  await expect(page.getByTestId("pane")).toHaveCount(0);
  await expect.poll(() => listening(Number(port)), { message: "the port is free" }).toBe(false);
  await expect.poll(() => alive(Number(pid)), { message: "the server has ended" }).toBe(false);
});
