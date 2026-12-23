// macOS smoke test of the packaged app: run "npm run pack:mac", then "npm run e2e:desktop:smoke".
// A handful of real uses of zsh, bash and the (stand-in) Claude Code, each proven by what the shell
// or the fake did, not by what the app says of itself.
import { expect } from "@playwright/test";
import type { Page } from "@playwright/test";
import { spawnSync } from "node:child_process";
import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import path from "node:path";
import { externalRequests, mac, newTestFolder, projectRoot, shot } from "./support/desktop";
import { activeId, blocks, box, cwd, finished, openShell, run, submit, terminalState, test, text } from "./support/drive";
import { openClaude, sessions } from "./support/claude";

// The other system has its own desktop specs; this file is only in the "mac-smoke" project.
test.skip(!mac, "macOS only");

const block = async (page: Page) => (await blocks(page)).at(-1)!;

/** Collects what reaches the window from now on. */
const record = (page: Page) =>
  page.evaluate(() => {
    const w = window as unknown as { __raw: string; szpshell: { terminals: { onData(listener: (id: string, data: string) => void): void } } };
    w.__raw = "";
    w.szpshell.terminals.onData((_id, data) => void (w.__raw += data));
  });

/** The data received and the host's copy of the screen, escaped so that a log shows every byte. */
async function keepRecord(page: Page, name: string): Promise<void> {
  const id = await activeId(page);
  const kept = await page.evaluate(async (i) => {
    const w = window as unknown as { __raw: string; szpshell: { terminals: { attach(i: string): Promise<{ screen: string } | null> } } };
    return { data: w.__raw, screen: (await w.szpshell.terminals.attach(i))?.screen ?? "" };
  }, id);
  mkdirSync(path.join(projectRoot, "e2e/shots"), { recursive: true });
  writeFileSync(path.join(projectRoot, "e2e/shots", `${name}.json`), JSON.stringify(kept, null, 1));
}

test("the packaged app starts, empty and offline, and offers zsh and bash", async ({ szp }) => {
  const { app, page } = szp;
  await expect(page.getByTestId("start-screen")).toBeVisible();
  await expect(page).toHaveTitle("SZPShell");
  const facts = await page.evaluate(async () => {
    const api = (window as unknown as { szpshell: { system: { info(): Promise<Record<string, unknown>> }; terminals: { profiles(): Promise<Array<{ id: string }>> } } }).szpshell;
    return { info: await api.system.info(), profiles: (await api.terminals.profiles()).map((p) => p.id) };
  });
  expect(facts.info).toMatchObject({ os: "macos", windowsBuild: null, gitBash: false, capabilities: { serial: false, quickTerminal: false } });
  expect(facts.profiles).toEqual(["zsh", "bash"]);
  // Without an Edit menu Cmd+C and Cmd+V do nothing on macOS.
  const roles = await app.evaluate(({ Menu }) => (Menu.getApplicationMenu()?.items ?? []).map((item) => String(item.role).toLowerCase()));
  expect(roles).toContain("editmenu");
  // Command+W, K, comma and D are the app's own keys: no menu item may take them.
  const taken = await app.evaluate(({ Menu }) => {
    type Item = { role?: string; accelerator?: string | null; submenu?: { items: Item[] } | null };
    const all = (items: Item[]): Item[] => items.flatMap((item) => [item, ...all(item.submenu?.items ?? [])]);
    const items = all((Menu.getApplicationMenu()?.items ?? []) as unknown as Item[]);
    return {
      roles: items.map((item) => String(item.role ?? "").toLowerCase()).filter((role) => role === "close" || role === "filemenu"),
      keys: items.map((item) => String(item.accelerator ?? "")).filter((key) => /^(Cmd|Command|CmdOrCtrl|CommandOrControl)\+(W|K|D|,)$/i.test(key)),
    };
  });
  expect(taken).toEqual({ roles: [], keys: [] });
  await shot(page, "mac-start");
  // The real screen too, with the window buttons macOS draws. For the eye only: a runner may refuse it.
  spawnSync("/usr/sbin/screencapture", ["-x", path.join(projectRoot, "e2e/shots/mac-screen.png")], { timeout: 10_000 });
  expect(await externalRequests(app)).toEqual([]);
});

test.describe("a first start", () => {
  test.use({ launch: { welcome: true } });

  test("greets the user", async ({ szp: { page } }) => {
    await expect(page.getByTestId("welcome")).toBeVisible();
    await shot(page, "mac-welcome");
  });
});

test("Command+K empties the terminal, in the window and in what a reload brings back", async ({ szp: { page } }) => {
  await openShell(page, "zsh");
  await run(page, "echo cleared-away-$((40+2))");
  await expect.poll(() => text(page)).toContain("cleared-away-42");
  await page.keyboard.press("Meta+k");
  await expect.poll(() => text(page)).not.toContain("cleared-away-42");
  await page.reload();
  await expect(page.getByTestId("pane")).toHaveCount(1);
  await expect.poll(() => terminalState(page)).toBe("prompt");
  expect(await text(page)).not.toContain("cleared-away-42");
  expect(await run(page, "echo after-the-clear")).toMatchObject({ state: "ok" });
});

for (const shell of ["zsh", "bash"] as const) {
  test.describe(shell, () => {
    test("box, blocks, exit codes, folder, exact text and the user's own startup file", async ({ szp }) => {
      const { page, home, startFolder } = szp;
      writeFileSync(path.join(home, shell === "zsh" ? ".zshrc" : ".bash_profile"), "export SZP_SMOKE_RC=from-user-rc\n");
      mkdirSync(path.join(startFolder, "sous dossier é"), { recursive: true });
      await record(page);
      await openShell(page, shell);
      // What the shell printed to get to its first prompt, kept with the results.
      await keepRecord(page, `first-prompt-${shell}`);

      expect(await run(page, "true")).toMatchObject({ command: "true", state: "ok", exitCode: 0 });
      expect(await run(page, "false")).toMatchObject({ command: "false", state: "failed", exitCode: 1 });
      expect(await run(page, "(exit 7)")).toMatchObject({ state: "failed", exitCode: 7 });

      // What the user's file set is there, the nonce is not, and ZDOTDIR is the user's again.
      await run(page, 'echo "rc=$SZP_SMOKE_RC nonce=${SZP_NONCE-none} zdot=${ZDOTDIR-none} hist=${HISTFILE-none}"');
      await expect.poll(() => text(page)).toContain("rc=from-user-rc nonce=none zdot=none hist=none");

      const unicode = "echo 'é è à ç ô € @ # { } [ ] | \\ ~ \"q\"'";
      expect((await run(page, unicode)).command).toBe(unicode);
      await expect.poll(() => text(page)).toMatch(/^é è à ç ô € @ # \{ \} \[ \] \| \\ ~ "q"$/m);

      const several = "a=20\nb=22\necho sum=$((a+b))";
      expect((await run(page, several)).command).toBe(several);
      await expect.poll(() => text(page)).toMatch(/^sum=42$/m);

      // Longer than the 1,024 bytes a macOS terminal keeps of a line in its own editing mode.
      const long = `s='${"a".repeat(3000)}'; echo "length=\${#s}"`;
      expect((await run(page, long)).command).toBe(long);
      await expect.poll(() => text(page)).toMatch(/^length=3000$/m);

      expect(await run(page, "cd 'sous dossier é'")).toMatchObject({ state: "ok" });
      await expect.poll(async () => (await cwd(page)).normalize()).toBe(path.join(startFolder, "sous dossier é").normalize());
      expect(await block(page)).toMatchObject({ command: "cd 'sous dossier é'" });
      await shot(page, `mac-${shell}`);
    });

    test("Ctrl+C stops sleep, and the prompt returns", async ({ szp: { page } }) => {
      await openShell(page, shell);
      const previous = await submit(page, "echo at-work-now; sleep 100");
      await expect.poll(() => text(page), { timeout: 20_000 }).toMatch(/^at-work-now/m);
      await expect(page.getByTestId("running-line")).toBeVisible();
      await shot(page, `mac-${shell}-running`);
      await page.keyboard.press("Control+c");
      expect(await finished(page, previous, 10_000)).toMatchObject({ state: "stopped" });
      expect(await run(page, "echo still-here")).toMatchObject({ state: "ok" });
    });

    test("a program that asks a question gets the keys", async ({ szp: { page } }) => {
      await openShell(page, shell);
      const previous = await submit(page, shell === "zsh" ? "vared -p 'name? ' -c n; echo \"got=$n\"" : "read -p 'name? ' n; echo \"got=$n\"");
      await expect.poll(() => text(page)).toMatch(/name\?:? *$/m);
      await expect(box(page)).toHaveCount(0);
      await page.keyboard.type("Zoé");
      await page.keyboard.press("Enter");
      await finished(page, previous);
      await expect.poll(() => text(page)).toMatch(/^got=Zoé$/m);
    });
  });
}

const factsFile = path.join(newTestFolder("facts-"), "facts.json");
const permissions = (): Array<{ answer: string; by: string }> => {
  if (!existsSync(factsFile)) return [];
  try {
    return (JSON.parse(readFileSync(factsFile, "utf8")) as { permissions: Array<{ answer: string; by: string }> }).permissions;
  } catch {
    return [];
  }
};

test.describe("Claude Code, permission", () => {
  test.use({ launch: { env: { FAKE_CLAUDE_SCENARIO: "permission", FAKE_CLAUDE_SPEED: "4", FAKE_CLAUDE_FACTS: factsFile } } });

  test("a new session reaches 'needs you', and Allow once answers it", async ({ szp: { page } }) => {
    await openClaude(page);
    await page.getByTestId("new-session-button").click();
    await page.getByTestId("first-prompt").fill("do the work");
    await page.getByTestId("start-session").click();
    await openClaude(page, "dashboard");
    await expect(page.getByTestId("request")).toHaveAttribute("data-kind", "permission", { timeout: 60_000 });
    await expect.poll(async () => (await sessions(page))[0]?.state.value).toBe("needs-you");
    expect(permissions(), "nothing answered by itself").toEqual([]);
    await shot(page, "mac-needs-you");
    await page.getByTestId("allow").click();
    await expect.poll(() => permissions().map((p) => [p.answer, p.by])[0], { timeout: 30_000 }).toEqual(["allow", "hook"]);
    await openClaude(page, "sessions");
    await expect(page.getByTestId("session-cell")).toHaveCount(1);
    await shot(page, "mac-claude-sessions");
  });
});

test.describe("Claude Code typed in zsh", () => {
  test.use({ launch: { env: { FAKE_CLAUDE_SCENARIO: "simple", FAKE_CLAUDE_SPEED: "4" } } });

  test("is connected like a session started from the app", async ({ szp: { page } }) => {
    await openShell(page, "zsh");
    const terminal = await activeId(page);
    await submit(page, "claude 'hello'");
    await expect.poll(async () => (await sessions(page)).map((s) => [s.source, s.terminalId]), { timeout: 60_000 }).toEqual([["connected", terminal]]);
    await expect.poll(async () => (await sessions(page))[0]?.state.value, { timeout: 60_000 }).toBe("done");
    await expect.poll(() => terminalState(page)).not.toBe("prompt");
    await shot(page, "mac-claude-typed");
  });
});
