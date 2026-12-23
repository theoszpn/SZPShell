// GOAL condition 5: the packaged app with the fake Claude Code. What must be true comes from the
// fake's facts file (what it did) and from SPEC 8; the app's own account is compared with it.
// The fake's home, its settings and every session folder are under .tmp/e2e.
import { expect } from "@playwright/test";
import type { Page } from "@playwright/test";
import { spawn, spawnSync, execFileSync } from "node:child_process";
import { copyFileSync, existsSync, mkdirSync, readFileSync, readdirSync, rmSync, writeFileSync } from "node:fs";
import path from "node:path";
import { fakeClaude, launchApp, newTestFolder, type App } from "./support/desktop";
import { openShell, submit, test, finished } from "./support/drive";
import { openClaude, sessions, type Session } from "./support/claude";

interface Facts {
  argv: string[];
  prompts: number;
  subagents: { total: number; failed: number };
  testRuns: { total: number; lastPassed: boolean | null };
  commits: Array<{ subject: string }>;
  refused: unknown[];
  pauses: unknown[];
  compactions: number;
  errors: unknown[];
  reports: string[];
  permissions: Array<{ tool: string; answer: string; by: string; message: string | null }>;
  openQuestions: string[];
  events: Record<string, number>;
  hookProblems: unknown[];
  ending: string;
}

const readFacts = (file: string): Facts | null => {
  try {
    return JSON.parse(readFileSync(file, "utf8")) as Facts;
  } catch {
    return null;
  }
};
const factsFile = () => path.join(newTestFolder("facts-"), "facts.json");
const ending = (file: string, value: string, timeout = 60_000) => expect.poll(() => readFacts(file)?.ending, { message: `the fake reaches "${value}"`, timeout }).toBe(value);

const env = (scenario: string, speed: number, facts: string) => ({ env: { FAKE_CLAUDE_SCENARIO: scenario, FAKE_CLAUDE_SPEED: String(speed), FAKE_CLAUDE_FACTS: facts } });

// ── the user's own files ────────────────────────────────────────────────
const userSettings = (marker: string) =>
  JSON.stringify(
    {
      statusLine: { type: "command", command: "echo USER-OWN-LINE" },
      hooks: { SessionStart: [{ hooks: [{ type: "command", command: `echo ran >> '${marker.replaceAll("\\", "/")}'` }] }] },
      cleanupPeriodDays: 20,
    },
    null,
    2,
  );

async function prepare(szp: App): Promise<() => void> {
  const claude = path.join(szp.home, ".claude");
  mkdirSync(claude, { recursive: true });
  const settings = userSettings(path.join(szp.home, "user-hook.txt"));
  const trusted = JSON.stringify({ projects: { [szp.startFolder.replaceAll("\\", "/")]: { hasTrustDialogAccepted: true } } });
  writeFileSync(path.join(claude, "settings.json"), settings);
  writeFileSync(path.join(szp.home, ".claude.json"), trusted);
  // No real Windows toasts on the owner's screen.
  await szp.page.evaluate(() => (window as unknown as { szpshell: { state: { saveSettings(p: object): Promise<unknown> } } }).szpshell.state.saveSettings({ notifications: false }));
  await szp.page.reload();
  await szp.page.getByTestId("start-screen").waitFor();
  return () => {
    expect(readFileSync(path.join(claude, "settings.json"), "utf8"), "~/.claude/settings.json is byte-identical").toBe(settings);
    expect(readFileSync(path.join(szp.home, ".claude.json"), "utf8"), "~/.claude.json is byte-identical").toBe(trusted);
    // Only the fake's own transcripts may appear beside it.
    expect(readdirSync(claude).filter((name) => name !== "projects")).toEqual(["settings.json"]);
  };
}

/** Starts a session from the dialog, checking that the command was shown first. */
async function start(page: Page, options: { prompt?: string; night?: boolean } = {}): Promise<string> {
  await openClaude(page);
  await page.getByTestId(options.night ? "open-night" : "new-session-button").click();
  const dialog = page.getByTestId("new-session");
  await expect(dialog).toContainText("projet été");
  await page.getByTestId("first-prompt").fill(options.prompt ?? "do the work");
  const command = page.getByTestId("command-line");
  await expect(command).toContainText(/^claude/);
  await expect(command).toContainText(options.prompt ?? "do the work");
  if (options.night) {
    await expect(command).toContainText("--permission-mode auto");
    // This laptop's real power and disk state can be read.
    for (const id of ["power", "disk"]) await expect(page.getByTestId(`check-${id}`)).toBeVisible();
    for (const id of ["power", "disk"]) await expect(page.getByTestId(`check-${id}`)).not.toContainText("could not be read");
  }
  await expect(command).not.toContainText(/bypass|dangerously/);
  expect(await sessions(page), "nothing runs before Start").toEqual([]);
  await page.getByTestId("start-session").click();
  await expect(dialog).toHaveCount(0);
  await expect.poll(async () => (await sessions(page)).length).toBe(1);
  return (await sessions(page))[0]!.id;
}

const session = async (page: Page, id: string): Promise<Session | undefined> => (await sessions(page)).find((s) => s.id === id);
const reaches = (page: Page, id: string, state: string, timeout = 60_000) => expect.poll(async () => (await session(page, id))?.state.value, { message: `state ${state}`, timeout }).toBe(state);
const events = (page: Page, id: string) => page.evaluate((i) => (window as unknown as { szpshell: { claude: { events(i: string): Promise<Array<{ type: string; details: Record<string, unknown> }>> } } }).szpshell.claude.events(i), id);
const screenOf = async (page: Page, id: string) => {
  const terminal = (await session(page, id))!.terminalId!;
  const raw = await page.evaluate(async (i) => (await (window as unknown as { szpshell: { terminals: { attach(i: string): Promise<{ screen: string } | null> } } }).szpshell.terminals.attach(i))?.screen ?? "", terminal);
  return raw.replace(/\x1b\[[0-9;?]*[A-Za-z]/g, " ").replace(/ +/g, " ");
};
const dashboard = (page: Page) => openClaude(page, "dashboard");

// ── scenarios ───────────────────────────────────────────────────────────
const FACTS = {
  subagents: factsFile(),
  permission: factsFile(),
  reload: factsFile(),
  closing: factsFile(),
  question: factsFile(),
  limit: factsFile(),
  crash: factsFile(),
  compaction: factsFile(),
  night: factsFile(),
  mcp: factsFile(),
  long: factsFile(),
  past: factsFile(),
  restore: factsFile(),
};

test.describe("12 subagents", () => {
  test.use({ launch: env("subagents", 5, FACTS.subagents) });
  test("appear with type, task and state in Grid, Focus, Dashboard and Timeline; Working then Done", async ({ szp }) => {
    const unchanged = await prepare(szp);
    const { page } = szp;
    const id = await start(page);
    await expect.poll(async () => (await session(page, id))?.subagents.filter((a) => a.state === "running").length ?? 0, { timeout: 30_000 }).toBeGreaterThan(1);
    expect((await session(page, id))!.state.value).toBe("working");
    await openClaude(page, "grid");
    await expect(page.getByTestId("grid-cell")).toHaveCount(1);
    await expect(page.getByTestId("grid-line")).toContainText("Working");
    await expect.poll(() => screenOf(page, id)).toContain("USER-OWN-LINE");
    await ending(FACTS.subagents, "done");
    await reaches(page, id, "done");
    const facts = readFacts(FACTS.subagents)!;
    expect(facts.subagents).toMatchObject({ total: 12, failed: 1 });
    await expect(page.getByTestId("grid-line")).toContainText("Done");

    await openClaude(page, "focus");
    await expect(page.getByTestId("subagent")).toHaveCount(12);
    const details = page.getByTestId("details-subagents");
    await expect(details).toContainText("12 in total");
    await expect(details).toContainText("1 failed");
    for (const part of ["Explore", "qa-tester", "Map the folder layout", "Run the whole test suite", "Look up the pty options"]) await expect(details).toContainText(part);
    await expect(details.locator("[data-state=failed]")).toHaveCount(1);
    await expect(details.locator("[data-state=done]")).toHaveCount(11);

    await dashboard(page);
    await expect(page.getByTestId("session-card")).toContainText("0 of 12");
    await expect(page.getByTestId("session-card").locator("[data-state]").first()).toHaveAttribute("data-state", "done");

    await openClaude(page, "timeline");
    await expect(page.getByTestId("timeline-agent")).toHaveCount(12);
    await expect(page.locator("[data-testid=timeline-mark][data-kind=tests]")).toHaveCount(1);
    expect(facts.hookProblems).toEqual([]);
    unchanged();
  });
});

test.describe("permission", () => {
  const COMMAND = 'npm install left-pad --save && echo "installed: déjà vu"';
  const pending = async (page: Page, id: string) => (await session(page, id))?.pending.find((p) => p.answerable);

  async function asking(szp: App): Promise<string> {
    const id = await start(szp.page);
    await dashboard(szp.page);
    await expect(szp.page.getByTestId("request")).toHaveAttribute("data-kind", "permission", { timeout: 30_000 });
    await expect(szp.page.getByTestId("allow")).toBeVisible({ timeout: 15_000 });
    return id;
  }

  test.describe("from the card", () => {
    test.use({ launch: env("permission", 4, FACTS.permission) });
    test("tool and complete command; Allow once, then Deny with a message", async ({ szp }) => {
      const unchanged = await prepare(szp);
      const { page } = szp;
      const id = await asking(szp);
      await expect(page.getByTestId("request")).toContainText("Bash");
      expect(await page.getByTestId("request-detail").textContent()).toBe(COMMAND);
      expect(readFacts(FACTS.permission)!.permissions, "nothing answered by itself").toEqual([]);
      await page.getByTestId("allow").click();
      await expect.poll(() => screenOf(page, id), { timeout: 20_000 }).toContain("Allowed by PermissionRequest hook");
      await expect.poll(async () => (await pending(page, id))?.toolName, { timeout: 30_000 }).toBe("Write");
      await page.getByTestId("deny").click();
      await page.getByTestId("deny-message").fill("Pas ce fichier, s'il te plaît");
      await page.getByTestId("deny").click();
      await expect.poll(() => screenOf(page, id), { timeout: 20_000 }).toContain("Pas ce fichier, s'il te plaît");
      await expect.poll(() => screenOf(page, id)).toContain("Denied by PermissionRequest hook");
      await ending(FACTS.permission, "done");
      await reaches(page, id, "done");
      expect(readFacts(FACTS.permission)!.permissions.map((p) => [p.answer, p.by, p.message])).toEqual([
        ["allow", "hook", null],
        ["deny", "hook", "Pas ce fichier, s'il te plaît"],
      ]);
      await expect(page.getByTestId("request")).toHaveCount(0);
      unchanged();
    });

    test("answered in the terminal: the card closes and SZPShell approved nothing", async ({ szp }) => {
      const unchanged = await prepare(szp);
      const { page } = szp;
      const id = await asking(szp);
      const first = (await pending(page, id))!.id;
      await expect.poll(() => screenOf(page, id), { timeout: 20_000 }).toContain("Do you want to proceed?");
      await page.getByTestId("open-terminal").click();
      await page.locator("[data-testid=claude-focus] .xterm-helper-textarea").focus();
      await page.keyboard.press("1");
      await expect.poll(async () => (await session(page, id))?.pending.some((p) => p.id === first), { timeout: 20_000 }).toBe(false);
      await expect.poll(async () => (await events(page, id)).filter((e) => e.type === "permission-answered").map((e) => e.details["by"]), { timeout: 20_000 }).toEqual(["terminal"]);
      expect(readFacts(FACTS.permission)!.permissions.map((p) => [p.answer, p.by])).toEqual([["allow", "terminal"]]);
      unchanged();
    });
  });

  test.describe("reload", () => {
    test.use({ launch: env("permission", 4, FACTS.reload) });
    test("reloading the page answers nothing and the card is still there", async ({ szp }) => {
      const unchanged = await prepare(szp);
      const { page } = szp;
      const id = await asking(szp);
      await page.reload();
      await page.waitForFunction(() => "__szpTest" in window);
      await dashboard(page);
      await expect(page.getByTestId("request")).toHaveAttribute("data-kind", "permission");
      expect(await page.getByTestId("request-detail").textContent()).toBe(COMMAND);
      expect(readFacts(FACTS.reload)!.permissions).toEqual([]);
      expect(readFacts(FACTS.reload)!.ending).toBe("needs-you");
      await page.getByTestId("allow").click();
      await expect.poll(() => readFacts(FACTS.reload)!.permissions.map((p) => [p.answer, p.by]), { timeout: 20_000 }).toEqual([["allow", "hook"]]);
      expect(id).toBeTruthy();
      unchanged();
    });
  });

  test.describe("closing the window", () => {
    test.use({ launch: env("permission", 4, FACTS.closing) });
    test("closing with a permission pending, and stopping, approves nothing", async ({ szp }) => {
      const unchanged = await prepare(szp);
      const { page, app } = szp;
      const id = await asking(szp);
      await expect.poll(() => screenOf(page, id), { timeout: 20_000 }).toContain("Do you want to proceed?");
      const closed = app.waitForEvent("close", { timeout: 30_000 });
      await app.evaluate(({ BrowserWindow }) => BrowserWindow.getAllWindows()[0]!.close());
      await expect(page.getByRole("alertdialog")).toContainText("Close SZPShell?");
      expect(readFacts(FACTS.closing)!.permissions).toEqual([]);
      await page.getByRole("button", { name: "Stop everything" }).click();
      await closed;
      const facts = readFacts(FACTS.closing)!;
      expect(facts.permissions, "nobody answered").toEqual([]);
      expect(facts.events["PostToolUse"] ?? 0, "the command did not run").toBe(0);
      const stored = readFileSync(path.join(szp.userData, "claude-events", `${id}.jsonl`), "utf8");
      expect(stored).not.toContain('"permission-answered"');
      unchanged();
    });
  });
});

test.describe("question", () => {
  test.use({ launch: env("question", 4, FACTS.question) });
  test("the card shows the options and only Open terminal", async ({ szp }) => {
    const unchanged = await prepare(szp);
    const { page } = szp;
    const id = await start(page);
    await dashboard(page);
    const request = page.getByTestId("request");
    await expect(request).toHaveAttribute("data-kind", "question", { timeout: 30_000 });
    for (const option of ["Which test runner should the project use?", "Vitest", "Node test runner", "Jest"]) await expect(request).toContainText(option);
    await expect(request.getByRole("button")).toHaveText(["Open terminal"]);
    await reaches(page, id, "needs-you");
    expect(readFacts(FACTS.question)!.openQuestions).toHaveLength(1);
    unchanged();
  });
});

test.describe("usage limit", () => {
  test.use({ launch: env("limit", 3, FACTS.limit) });
  test("Waiting for limit with its reset time and 100%, then Working again and Done", async ({ szp }) => {
    const unchanged = await prepare(szp);
    const { page } = szp;
    const id = await start(page);
    await dashboard(page);
    await reaches(page, id, "waiting-limit", 30_000);
    await expect(page.getByTestId("session-card")).toContainText("Waiting for limit");
    await expect(page.getByTestId("session-card")).toContainText(/resets at \d{1,2}:\d{2}/);
    await expect(page.getByTestId("claude-limits")).toContainText("100%");
    await reaches(page, id, "working", 30_000);
    await ending(FACTS.limit, "done");
    await reaches(page, id, "done");
    await expect(page.getByTestId("claude-limits")).not.toContainText("100%");
    expect((await events(page, id)).map((e) => e.type)).toContain("limit-resumed");
    unchanged();
  });
});

test.describe("crash", () => {
  test.use({ launch: env("crash", 3, FACTS.crash) });
  test("state Error, the card says the program stopped", async ({ szp }) => {
    const unchanged = await prepare(szp);
    const { page } = szp;
    const id = await start(page);
    await dashboard(page);
    await reaches(page, id, "error", 30_000);
    await expect(page.getByTestId("session-card")).toContainText("Claude Code stopped unexpectedly");
    // The shell is back at its prompt: a prompt sent now would be typed into it and run.
    expect(await page.evaluate((i) => (window as unknown as { szpshell: { claude: { sendPrompt(i: string, t: string): Promise<boolean> } } }).szpshell.claude.sendPrompt(i, "echo never"), id)).toBe(false);
    // No dead button: there is no program left to write to.
    await expect(page.getByTestId("open-composer")).toHaveCount(0);
    unchanged();
  });
});

test.describe("compaction", () => {
  test.use({ launch: env("compaction", 4, FACTS.compaction) });
  test("the timeline shows it", async ({ szp }) => {
    const unchanged = await prepare(szp);
    const { page } = szp;
    const id = await start(page);
    await ending(FACTS.compaction, "done");
    await reaches(page, id, "done");
    await openClaude(page, "timeline");
    await expect(page.locator("[data-testid=timeline-mark][data-kind=compactions]")).toHaveCount(1);
    expect(readFacts(FACTS.compaction)!.compactions).toBe(1);
    unchanged();
  });
});

test.describe("night", () => {
  test.use({ launch: env("night", 2000, FACTS.night) });
  test("the morning summary matches what the fake did, and Markdown carries the same numbers", async ({ szp }) => {
    test.setTimeout(300_000);
    const unchanged = await prepare(szp);
    const { page, app } = szp;
    execFileSync("git", ["init", "-q"], { cwd: szp.startFolder, env: { ...process.env, GIT_CONFIG_GLOBAL: "NUL", GIT_CONFIG_NOSYSTEM: "1" } });
    const id = await start(page, { night: true, prompt: "travaille cette nuit" });
    await expect.poll(() => (readFacts(FACTS.night)?.prompts === 4 ? readFacts(FACTS.night)!.ending : ""), { timeout: 240_000 }).toBe("done");
    await expect.poll(async () => (await events(page, id)).filter((e) => e.type === "stop").length, { timeout: 90_000 }).toBe(3);
    await reaches(page, id, "done", 90_000);
    const facts = readFacts(FACTS.night)!;
    expect(facts.commits.length, "the fake made its commits").toBe(4);

    await dashboard(page);
    await page.getByTestId("open-summary").click();
    const summary = page.getByTestId("night-summary");
    const value = (label: string) => summary.locator(`dt:text-is("${label}") + dd`);
    const listed = (title: string) => summary.locator("section").filter({ has: page.locator(`h3:text-is("${title}")`) }).locator("li");
    await expect(value("Prompts")).toHaveText(String(facts.prompts));
    await expect(value("Subagents")).toHaveText(`${facts.subagents.total} (${facts.subagents.failed} failed)`);
    await expect(value("Test runs")).toHaveText(new RegExp(`^${facts.testRuns.total}, the last one ${facts.testRuns.lastPassed ? "passed" : "failed"} at `));
    await expect(value("Compactions")).toHaveText(String(facts.compactions));
    await expect(value("How it ended")).toHaveText("Finished its turn, waiting for a prompt");
    await expect(listed("Commits")).toHaveCount(facts.commits.length);
    for (const commit of facts.commits) await expect(listed("Commits").filter({ hasText: commit.subject })).toHaveCount(1);
    await expect(listed("Refused actions")).toHaveCount(facts.refused.length);
    await expect(listed("Pauses").filter({ hasText: "Usage limit:" })).toHaveCount(facts.pauses.length);
    await expect(listed("Errors")).toHaveCount(facts.errors.length);
    await expect(listed("Open questions")).toHaveCount(facts.openQuestions.length);
    await expect(page.getByTestId("open-report")).toHaveCount(facts.reports.length);
    for (const report of facts.reports) await expect(page.getByTestId("open-report").filter({ hasText: report })).toHaveCount(1);

    // The clipboard is the owner's: catch the text instead of writing it there.
    await app.evaluate(({ clipboard }) => {
      const copied: string[] = [];
      (globalThis as unknown as { __copied: string[] }).__copied = copied;
      clipboard.writeText = async (text: string) => void copied.push(text);
    });
    await page.getByTestId("copy-markdown").click();
    const copied = () => app.evaluate(() => (globalThis as unknown as { __copied: string[] }).__copied.at(-1) ?? "");
    await expect.poll(copied).toContain("# Night of");
    const markdown = await copied();
    expect(markdown).toContain(`Prompts: ${facts.prompts}`);
    expect(markdown).toContain(`Subagents: ${facts.subagents.total} (${facts.subagents.failed} failed)`);
    expect(markdown).toContain(`Test runs: ${facts.testRuns.total}, the last one ${facts.testRuns.lastPassed ? "passed" : "failed"}`);
    expect(markdown).toContain(`Compactions: ${facts.compactions}`);
    for (const commit of facts.commits) expect(markdown).toContain(commit.subject);
    for (const report of facts.reports) expect(markdown).toContain(report);

    await page.keyboard.press("Escape");
    await openClaude(page, "timeline");
    await expect(page.getByTestId("timeline-agent")).toHaveCount(facts.subagents.total);
    for (const kind of ["tests", "commits", "refusals", "compactions", "errors", "prompts"]) await expect(page.locator(`[data-testid=timeline-mark][data-kind=${kind}]`).first(), kind).toBeVisible();
    unchanged();
  });
});

test.describe("an unknown tool", () => {
  test.use({ launch: env("mcp", 4, FACTS.mcp) });
  test("shows every argument on its card", async ({ szp }) => {
    const unchanged = await prepare(szp);
    const { page } = szp;
    await start(page);
    await dashboard(page);
    const detail = page.getByTestId("request-detail");
    await expect(detail).toBeVisible({ timeout: 30_000 });
    for (const part of ["station-api", "Soil sensor drifts after a restart", "firmware", "calibration", "priority"]) await expect(detail).toContainText(part);
    unchanged();
  });
});

test.describe("a command too long to show whole", () => {
  test.use({ launch: env("longcommand", 4, FACTS.long) });
  test("cannot be approved from the card", async ({ szp }) => {
    const unchanged = await prepare(szp);
    const { page } = szp;
    await start(page);
    await dashboard(page);
    await expect(page.getByTestId("request")).toHaveAttribute("data-kind", "permission", { timeout: 30_000 });
    await expect(page.getByTestId("open-terminal")).toBeVisible();
    await expect(page.getByTestId("allow")).toHaveCount(0);
    expect(readFacts(FACTS.long)!.permissions).toEqual([]);
    unchanged();
  });
});

test.describe("resuming a past session", () => {
  test.use({ launch: env("simple", 5, FACTS.past) });
  test("opens the form with the --resume command and starts only on its button", async ({ szp }) => {
    const unchanged = await prepare(szp);
    const { page } = szp;
    const id = await start(page, { prompt: "première demande d'été" });
    await ending(FACTS.past, "done");
    await reaches(page, id, "done");
    await page.evaluate((i) => (window as unknown as { szpshell: { claude: { sendPrompt(i: string, t: string): Promise<boolean> } } }).szpshell.claude.sendPrompt(i, "/exit"), id);
    await reaches(page, id, "ended", 30_000);
    rmSync(FACTS.past);
    await page.getByTestId("open-past").click();
    await page.getByTestId("past-search").fill("première demande");
    await expect(page.getByTestId("past-item")).toHaveCount(1);
    await page.getByTestId("resume-session").click();
    await expect(page.getByTestId("command-line")).toContainText(`--resume ${id}`);
    // The first, ended program may still write its last facts after the file was removed (seen 1 run
    // in 6), so "the file is absent" proved nothing either way. What must hold: no program was started
    // with --resume, and the app shows no live session, before the button is pressed.
    expect(readFacts(FACTS.past)?.argv.join(" ") ?? "", "nothing was started with --resume").not.toContain("--resume");
    expect((await page.evaluate(() => (window as unknown as { __szpTest: { claudeSessions(): Array<{ state: { value: string } }> } }).__szpTest.claudeSessions())).filter((x) => x.state.value !== "ended"), "no live session before the button").toEqual([]);
    await page.getByTestId("start-session").click();
    await expect.poll(() => readFacts(FACTS.past)?.argv.join(" ") ?? "", { timeout: 30_000 }).toContain(`--resume ${id}`);
    unchanged();
  });
});

test.describe("a restored Claude pane", () => {
  test.use({ launch: env("simple", 5, FACTS.restore) });
  test("after a restart, starts only on Continue this session", async ({ szp }) => {
    const unchanged = await prepare(szp);
    const { page } = szp;
    await page.getByTestId("new-menu").click();
    await page.getByTestId("new-claude").click();
    await page.getByTestId("first-prompt").fill("à reprendre");
    await page.getByTestId("start-session").click();
    await ending(FACTS.restore, "done");
    const id = (await sessions(page))[0]!.id;
    await reaches(page, id, "done");
    await szp.close();
    rmSync(FACTS.restore);
    const again = await launchApp({ userData: szp.userData, ...env("simple", 5, FACTS.restore) });
    try {
      await again.page.getByTestId("start-resume").click();
      await expect(again.page.getByTestId("claude-restore")).toBeVisible();
      expect(existsSync(FACTS.restore), "nothing has started").toBe(false);
      await again.page.getByTestId("claude-continue").click();
      await expect.poll(() => readFacts(FACTS.restore)?.argv.join(" ") ?? "", { timeout: 30_000 }).toContain(`--resume ${id}`);
      expect(again.problems).toEqual([]);
    } finally {
      await again.close();
    }
    unchanged();
  });
});

// ── SZPShell closed in the middle of a session ──────────────────────────
// A session hosted by SZPShell ends with it, so what must be shown is that Claude Code itself,
// still holding the settings SZPShell generated, carries on without a visible hook error once
// nothing listens. A second fake, started by the test with a copy of those settings, is that
// session: it is not a child of the app, and its own log says whether a hook failed.
for (const how of ["killed", "quit"] as const) {
  test.describe(`SZPShell ${how} mid-session`, () => {
    const host = factsFile();
    test.use({ launch: env("simple", 2, host) });
    test("Claude Code goes on without a hook error", async ({ szp }) => {
      const unchanged = await prepare(szp);
      const { page, app } = szp;
      await start(page);
      const pid = app.process().pid;
      const bridge = path.join(szp.userData, "bridge");
      const generated = () => (existsSync(bridge) ? readdirSync(bridge).filter((n) => /^settings-.*\.json$/.test(n)) : []);
      await expect.poll(() => generated().length).toBeGreaterThan(0);
      const folder = newTestFolder("outlives-");
      const settings = path.join(folder, "settings.json");
      copyFileSync(path.join(bridge, generated()[0]!), settings);
      const facts = path.join(folder, "facts.json");
      const other = spawn(process.execPath, [fakeClaude, "--settings", settings, "carry on"], {
        cwd: folder,
        env: { ...process.env, FAKE_CLAUDE_SCENARIO: "subagents", FAKE_CLAUDE_SPEED: "2", FAKE_CLAUDE_FACTS: facts, FAKE_CLAUDE_CONFIG_DIR: path.join(folder, "config") },
        windowsHide: true,
      });
      let output = "";
      other.stdout.on("data", (data) => (output += data));
      other.stderr.on("data", (data) => (output += data));
      const exit = new Promise<number | null>((resolve) => other.on("close", resolve));
      try {
        await expect.poll(() => readFacts(facts)?.events["SubagentStart"] ?? 0, { timeout: 30_000 }).toBeGreaterThan(1);
        const before = readFacts(facts)!.events["SubagentStop"] ?? 0;
        if (how === "killed") {
          const gone = app.waitForEvent("close", { timeout: 30_000 });
          spawnSync("taskkill", ["/pid", String(pid), "/T", "/F"], { stdio: "ignore" });
          await gone;
        } else await szp.close();
        await ending(facts, "done", 90_000);
        expect(readFacts(facts)!.events["SubagentStop"]!).toBeGreaterThan(before);
        other.stdin.write("/exit\r");
        expect(await exit).toBe(0);
        expect(readFacts(facts)!.hookProblems).toEqual([]);
        expect(output).not.toMatch(/hook error/i);
      } finally {
        if (other.exitCode === null) other.kill();
      }
      unchanged();
    });
  });
}

// ── `claude` typed by hand ──────────────────────────────────────────────
for (const profile of ["powershell", "gitbash"] as const) {
  test.describe(`typed in ${profile}`, () => {
    const facts = factsFile();
    test.use({ launch: env("simple", 4, facts) });
    test("is connected; with the user's own --settings it is left alone", async ({ szp }) => {
      const unchanged = await prepare(szp);
      const { page } = szp;
      await openShell(page, profile);
      const ps = profile === "powershell";
      // The user's profile may put the real claude back on PATH: never run anything but the fake.
      const which = ps ? '"at=$((Get-Command claude -CommandType Application)[0].Source)"' : 'echo "at=$(type -P claude)"';
      const previous = await submit(page, which);
      await finished(page, previous);
      const terminal = (await page.evaluate(() => (window as unknown as { __szpTest: { activeTerminalId(): string } }).__szpTest.activeTerminalId()))!;
      const shown = async () => (await page.evaluate((i) => (window as unknown as { __szpTest: { terminalText(i: string): string } }).__szpTest.terminalText(i), terminal)).replace(/\r?\n/g, "");
      await expect.poll(shown).toMatch(ps ? /at=[A-Z]:\\[^"]*\\\.tmp\\e2e\\run-[^\\]+\\bin\\claude\.cmd/ : /at=\/[^ ]*\.tmp\/e2e\/run-[^/]+\/bin\/claude/);

      await openShellCommand(page, 'claude "travail demandé"');
      await expect.poll(async () => (await sessions(page)).map((s) => [s.source, s.terminalId]), { timeout: 30_000 }).toEqual([["connected", terminal]]);
      await ending(facts, "done");
      expect(readFacts(facts)!.argv[0]).toBe("--settings");
      expect(readFacts(facts)!.argv.slice(2)).toEqual(["travail demandé"]);
      const id = (await sessions(page))[0]!.id;
      await reaches(page, id, "done");
      await page.evaluate((i) => (window as unknown as { szpshell: { claude: { sendPrompt(i: string, t: string): Promise<boolean> } } }).szpshell.claude.sendPrompt(i, "/exit"), id);
      await reaches(page, id, "ended", 30_000);

      writeFileSync(path.join(szp.startFolder, "mine.json"), "{}");
      await openShellCommand(page, 'claude --settings mine.json "à moi"');
      await expect.poll(() => readFacts(facts)?.argv, { timeout: 30_000 }).toEqual(["--settings", "mine.json", "à moi"]);
      await ending(facts, "done");
      expect((await sessions(page)).filter((s) => s.id !== id), "no session is connected").toEqual([]);
      await page.keyboard.press("Control+C");
      await page.keyboard.press("Control+C");
      unchanged();
    });
  });
}

/** Submits from the box without waiting for the command to end. */
async function openShellCommand(page: Page, command: string): Promise<void> {
  await submit(page, command);
}
