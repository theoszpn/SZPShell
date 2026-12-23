// The Claude Code view over the simulated sessions (SPEC 8). Expected values come from the spec and
// from the stories in app/src/platform/browser/claude/scenarios.ts, written there before any run.
import { expect } from "@playwright/test";
import type { Page } from "@playwright/test";
import { openApp, terminalIds, terminalText, test } from "./support/web";
import { card, named, newSession, openClaude, sessions } from "./support/claude";

async function four(page: Page): Promise<void> {
  await openApp(page, { query: "claude=four" });
  await openClaude(page);
  // The two sessions that ask have reached their question.
  await expect.poll(async () => (await sessions(page)).filter((s) => s.state.value === "needs-you").length).toBe(2);
}

test.describe("three views", () => {
  test("sessions: four real terminals side by side, each saying how it is; the fifth session stays a card", async ({ page }) => {
    await four(page);
    await openClaude(page, "sessions");
    await expect(page.getByTestId("session-cell")).toHaveCount(1);
    await expect(page.getByTestId("mini-card")).toHaveCount(5);
    for (let pinned = 2; pinned <= 4; pinned++) {
      const shown = await page.getByTestId("session-cell").evaluateAll((cells) => cells.map((c) => c.getAttribute("data-session")));
      const next = (await page.getByTestId("mini-card").evaluateAll((cards) => cards.map((c) => c.getAttribute("data-session")))).find((id) => !shown.includes(id))!;
      await page.locator(`[data-testid=mini-pin][data-session="${next}"]`).click();
      await expect(page.getByTestId("session-cell")).toHaveCount(pinned);
    }
    await expect(page.getByTestId("session-cells")).toHaveAttribute("data-count", "4");
    await expect(page.getByTestId("cell-header")).toHaveCount(4);
    await expect(page.getByTestId("claude-sessions").getByTestId("terminal-screen")).toHaveCount(4);
    await expect(page.getByTestId("mini-card")).toHaveCount(5);
    // The one not on screen cannot be pinned: there is no fifth place.
    await expect(page.locator("[data-testid=mini-pin]:disabled")).toHaveCount(1);
  });

  test("sessions: a cell's line gives the state, the subagents running, the context and the model", async ({ page }) => {
    await four(page);
    await openClaude(page, "sessions");
    const station = (await named(page, "station-api"))!;
    await page.locator(`[data-testid=mini-card][data-session="${station.id}"]`).click();
    const header = page.getByTestId("cell-header");
    await expect(header).toContainText("Working");
    await expect(header.getByTitle("2 running")).toHaveText("2");
    await expect(header).toContainText("46%");
    await expect(header).toContainText("Opus 5.5");
  });

  test("dashboard: Needs you first, the longest waiting at the top; plan limits once", async ({ page }) => {
    await four(page);
    await openClaude(page, "dashboard");
    await expect(page.getByTestId("session-card")).toHaveCount(5);
    const states = await page.getByTestId("session-card").evaluateAll((cards) => cards.map((c) => c.querySelector("[data-state]")?.getAttribute("data-state")));
    expect(states.slice(0, 2)).toEqual(["needs-you", "needs-you"]);
    expect(states.slice(2)).not.toContain("needs-you");
    // The permission has been waiting longer than the question.
    await expect(page.getByTestId("session-card").first().getByTestId("request")).toHaveAttribute("data-kind", "permission");
    await expect(page.getByTestId("claude-limits")).toHaveCount(1);
    await expect(page.getByTestId("claude-limits")).toContainText("%");
    await expect(page.getByTestId("claude-attention")).toContainText("2 need you");
  });

  test("dashboard: a session shows its subagents, tasks and lines", async ({ page }) => {
    await four(page);
    await openClaude(page, "dashboard");
    const station = card(page, (await named(page, "station-api"))!.id);
    await expect(station).toContainText("2 of 3");
    await expect(station).toContainText("2/4");
    // 34% at the start, then the story adds 12 points.
    await expect(station).toContainText("46%");
    await expect(station).toContainText("+96");
    await expect(station).toContainText("−23");
    await expect(station).toContainText("Opus 5.5");
    // Waiting only for background subagents is Working, not Done (SPEC 8.3).
    await expect(station.locator("[data-state]").first()).toHaveAttribute("data-state", "working");
  });

  test("a card never scrolls inside itself, at 1440 and at 1000 wide", async ({ page }) => {
    await four(page);
    await openClaude(page, "dashboard");
    for (const size of [{ width: 1440, height: 900 }, { width: 1000, height: 600 }]) {
      await page.setViewportSize(size);
      const hidden = await page.getByTestId("session-card").evaluateAll((cards) => cards.filter((c) => c.scrollHeight > c.clientHeight + 1 || c.scrollWidth > c.clientWidth + 1).length);
      expect(hidden, `cards with hidden content at ${size.width}`).toBe(0);
    }
  });

  test("sessions: one large with its details; a card shows another in its place", async ({ page }) => {
    await four(page);
    await openClaude(page, "sessions");
    await expect(page.getByTestId("session-details")).toHaveCount(1);
    for (const part of ["details-now", "details-subagents", "details-progress", "details-model", "details-files"]) await expect(page.getByTestId(part)).toBeVisible();
    // Every session is in the strip, the one on screen included.
    await expect(page.getByTestId("mini-card")).toHaveCount(5);
    const station = (await named(page, "station-api"))!;
    await page.locator(`[data-testid=mini-card][data-session="${station.id}"]`).click();
    await expect(page.getByTestId("session-cell")).toHaveCount(1);
    await expect(page.getByTestId("session-cell")).toHaveAttribute("data-session", station.id);
    await expect(page.getByTestId("subagent")).toHaveCount(3);
    // Running first (SPEC 8.5).
    await expect(page.getByTestId("subagent").nth(2)).toHaveAttribute("data-state", "done");
    await expect(page.getByTestId("mini-card")).toHaveCount(5);
  });

  test("timeline: a row of subagent bars and marks for the chosen session", async ({ page }) => {
    await four(page);
    const station = (await named(page, "station-api"))!;
    await openClaude(page, "sessions");
    await page.locator(`[data-testid=mini-card][data-session="${station.id}"]`).click();
    await openClaude(page, "timeline");
    await expect(page.getByTestId("timeline-agent")).toHaveCount(3);
    await expect(page.locator("[data-testid=timeline-mark][data-kind=prompts]")).toHaveCount(1);
  });

  test("outside sessions say why there is less information and cannot be answered", async ({ page }) => {
    await openApp(page, { query: "claude=limited" });
    await openClaude(page, "dashboard");
    await expect(page.getByTestId("session-card")).toContainText("Started outside SZPShell");
    await expect(page.getByTestId("allow")).toHaveCount(0);
    await expect(page.getByTestId("open-composer")).toHaveCount(0);
  });

  test("a value with no news for minutes is shown as old", async ({ page }) => {
    await page.clock.install();
    await four(page);
    await openClaude(page, "dashboard");
    const station = card(page, (await named(page, "station-api"))!.id);
    // The story's last event for this session is 11 minutes old, and nothing follows.
    await expect(station).toContainText("11 min ago");
    await page.clock.fastForward("06:00");
    await expect(station).toContainText("17 min ago");
    await expect(page.getByTestId("claude-limits")).toContainText(/updated \d+ min ago/);
  });
});

test.describe("permission card (SPEC 8.6)", () => {
  async function asking(page: Page): Promise<string> {
    await openApp(page, { query: "claude=permission" });
    await newSession(page);
    await openClaude(page, "dashboard");
    await expect(page.getByTestId("request")).toHaveAttribute("data-kind", "permission", { timeout: 20_000 });
    return (await sessions(page))[0]!.id;
  }
  const COMMAND = "npm install --save-dev csv-stringify@6\nnode scripts/check-export.mjs --from 2026-01-01 --to 2026-03-31 --out exports/readings-first-quarter.csv";

  test("shows the tool and the complete command, with no 'always' and nothing focused", async ({ page }) => {
    await asking(page);
    expect(await page.getByTestId("request-detail").textContent()).toBe(COMMAND);
    await expect(page.getByTestId("request")).toContainText("Bash");
    await expect(page.getByTestId("request")).not.toContainText(/always|allow all/i);
    const focused = await page.evaluate(() => (document.activeElement as HTMLElement | null)?.dataset["testid"] ?? "");
    expect(["allow", "deny"]).not.toContain(focused);
    await page.keyboard.press("Enter");
    await expect(page.getByTestId("request")).toHaveCount(1);
  });

  test("Allow once answers this request only; a double click does not answer the next", async ({ page }) => {
    const id = await asking(page);
    const first = (await sessions(page))[0]!.pending[0]!.id;
    await page.getByTestId("allow").dblclick();
    // The next one is the Write: it must still be waiting.
    await expect.poll(async () => (await sessions(page)).find((s) => s.id === id)?.pending[0]?.toolName, { timeout: 20_000 }).toBe("Write");
    const second = (await sessions(page))[0]!.pending[0]!;
    expect(second.id).not.toBe(first);
    await expect(page.getByTestId("request-detail")).toContainText("export-readings.mjs");
    await page.getByTestId("allow").click();
    await expect.poll(async () => (await sessions(page))[0]?.state.value, { timeout: 20_000 }).toBe("done");
  });

  test("Deny takes an optional message, which reaches the session", async ({ page }) => {
    await asking(page);
    const terminal = (await sessions(page))[0]!.terminalId!;
    await page.getByTestId("deny").click();
    await expect(page.getByTestId("deny-message")).toBeFocused();
    await expect(page.getByTestId("request")).toHaveCount(1);
    await page.getByTestId("deny-message").fill("Pas de nouvelle dépendance, s'il te plaît");
    await page.getByTestId("deny").click();
    await expect.poll(() => terminalText(page, terminal)).toContain("Pas de nouvelle dépendance, s'il te plaît");
    await expect.poll(() => terminalText(page, terminal)).toContain("Refused");
  });

  test("answering in the terminal closes the card", async ({ page }) => {
    await asking(page);
    const first = (await sessions(page))[0]!.pending[0]!.id;
    await page.getByTestId("open-terminal").click();
    await expect(page.getByTestId("claude-sessions")).toBeVisible();
    await page.locator("[data-testid=claude-sessions] .xterm-helper-textarea").focus();
    await page.keyboard.press("1");
    await expect.poll(async () => (await sessions(page))[0]?.pending.some((p) => p.id === first)).toBe(false);
  });
});

test("a question card shows its options and only Open terminal", async ({ page }) => {
  await openApp(page, { query: "claude=question" });
  await newSession(page);
  await openClaude(page, "dashboard");
  const request = page.getByTestId("request");
  await expect(request).toHaveAttribute("data-kind", "question", { timeout: 20_000 });
  for (const option of ["A SQLite file in the project", "One JSON file per day", "Keep them in memory only"]) await expect(request).toContainText(option);
  await expect(request.getByRole("button")).toHaveText(["Open terminal"]);
});

test("a plan card shows the plan and is answered in the terminal", async ({ page }) => {
  await openApp(page, { query: "claude=plan" });
  await newSession(page);
  await openClaude(page, "dashboard");
  const request = page.getByTestId("request");
  await expect(request).toHaveAttribute("data-kind", "plan", { timeout: 20_000 });
  await expect(request).toContainText("Read the soil sensor every 10 minutes");
  await expect(page.getByTestId("allow")).toHaveCount(0);
  await expect(request.getByTestId("open-terminal")).toBeVisible();
});

test("twelve subagents: listed with their state; Working until the last has reported, then Done", async ({ page }) => {
  await page.clock.install();
  await openApp(page, { query: "claude=subagents" });
  await newSession(page);
  await openClaude(page, "sessions");
  await expect.poll(async () => { await page.clock.runFor(1000); return (await sessions(page))[0]?.subagents.length; }, { timeout: 30_000 }).toBe(12);
  expect((await sessions(page))[0]!.state.value).toBe("working");
  await expect(page.getByTestId("details-subagents")).toContainText("12 in total");
  await expect.poll(async () => { await page.clock.runFor(2000); return (await sessions(page))[0]?.state.value; }, { timeout: 30_000 }).toBe("done");
  await expect(page.getByTestId("subagent")).toHaveCount(12);
  await expect(page.getByTestId("details-subagents")).toContainText("1 failed");
});

test("limit: Waiting for limit with the reset time and 100%, then Working again", async ({ page }) => {
  await page.clock.install();
  await openApp(page, { query: "claude=limit" });
  await newSession(page);
  await openClaude(page, "dashboard");
  const state = async () => { await page.clock.runFor(500); return (await sessions(page))[0]?.state.value; };
  await expect.poll(state, { timeout: 20_000 }).toBe("waiting-limit");
  await expect(page.getByTestId("session-card")).toContainText("Waiting for limit");
  await expect(page.getByTestId("session-card")).toContainText(/resets at \d/);
  await expect(page.getByTestId("claude-limits")).toContainText("100%");
  await page.clock.fastForward(30_000);
  await expect.poll(state, { timeout: 20_000 }).not.toBe("waiting-limit");
  await expect(page.getByTestId("claude-limits")).not.toContainText("100%");
});

test("error: the state is Error and the card says why", async ({ page }) => {
  await openApp(page, { query: "claude=error" });
  await newSession(page);
  await openClaude(page, "dashboard");
  await expect.poll(async () => (await sessions(page))[0]?.state.value, { timeout: 20_000 }).toBe("error");
  await expect(page.getByTestId("session-card")).toContainText("Overloaded");
});

test("compaction shows on the timeline", async ({ page }) => {
  await openApp(page, { query: "claude=compaction" });
  await newSession(page);
  await openClaude(page, "timeline");
  await expect(page.locator("[data-testid=timeline-mark][data-kind=compactions]")).toHaveCount(1, { timeout: 20_000 });
});

test.describe("new session (SPEC 8.6)", () => {
  test("the exact command is shown, nothing starts before Start, no way to bypass permissions", async ({ page }) => {
    await openApp(page, { query: "claude=simple" });
    await openClaude(page);
    await page.getByTestId("new-session-button").click();
    const dialog = page.getByTestId("new-session");
    const command = page.getByTestId("command-line");
    await expect(command).toHaveText(/^claude/);
    await dialog.getByLabel("Model", { exact: true }).selectOption("haiku");
    await dialog.getByLabel("Effort", { exact: true }).selectOption("high");
    await dialog.getByRole("radiogroup").getByText("Plan", { exact: true }).click();
    await page.getByTestId("session-name").fill("essai");
    await page.getByTestId("first-prompt").fill("relis le code d'été");
    for (const part of ["--model haiku", "--effort high", "--permission-mode plan", "essai", `"relis le code d'été"`]) await expect(command).toContainText(part);
    await expect(dialog.getByRole("radiogroup").getByRole("radio")).toHaveCount(4);
    await expect(dialog).not.toContainText(/bypass|no permission checks|dangerously/i);
    await expect(command).not.toContainText(/bypass|dangerously/);
    expect(await sessions(page)).toEqual([]);
    expect(await terminalIds(page)).toEqual([]);
  });

  test("the choices are remembered for the folder", async ({ page }) => {
    await openApp(page, { query: "claude=simple" });
    await openClaude(page);
    await page.getByTestId("new-session-button").click();
    await page.getByTestId("new-session").getByLabel("Model", { exact: true }).selectOption("haiku");
    await page.getByTestId("start-session").click();
    await expect(page.getByTestId("new-session")).toHaveCount(0);
    await page.getByTestId("new-session-button").click();
    await expect(page.getByTestId("command-line")).toContainText("--model haiku");
  });
});

test.describe("find and resume", () => {
  async function past(page: Page): Promise<void> {
    await openApp(page, { query: "claude=four" });
    await openClaude(page);
    await page.getByTestId("open-past").click();
    await expect(page.getByTestId("past-item")).toHaveCount(5);
  }

  test("search, preview, days left and the 30-day explanation", async ({ page }) => {
    await past(page);
    await page.getByTestId("past-search").fill("csv");
    await expect(page.getByTestId("past-item")).toHaveCount(1);
    const dialog = page.getByTestId("past-sessions");
    await expect(dialog).toContainText("Add a CSV export of the notes");
    await expect(dialog).toContainText("deleted in 3 days");
    await expect(dialog).toContainText("cleanupPeriodDays");
    await page.getByTestId("past-search").fill("zzzz");
    await expect(dialog).toContainText("No session matches.");
  });

  test("a session open elsewhere warns before Resume; a copy does not", async ({ page }) => {
    await past(page);
    await page.getByTestId("past-search").fill("soil sensor");
    await expect(page.getByTestId("past-item")).toHaveCount(1);
    await expect(page.getByTestId("past-sessions")).toContainText("open elsewhere");
    const before = (await sessions(page)).length;
    await page.getByTestId("resume-session").click();
    await expect(page.getByTestId("dialog-confirm")).toBeVisible();
    await page.getByTestId("dialog-cancel").click({ timeout: 5000 });
    expect((await sessions(page)).length).toBe(before);
    await page.getByTestId("fork-session").click();
    // The form with the exact command; nothing runs before its button.
    await expect(page.getByTestId("resume-of")).toContainText("capteur-sol");
    await expect(page.getByTestId("command-line")).toContainText("--resume past-3");
    await expect(page.getByTestId("command-line")).toContainText("--fork-session");
    expect((await sessions(page)).length).toBe(before);
    await page.getByTestId("start-session").click();
    await expect.poll(async () => (await sessions(page)).length).toBe(before + 1);
  });

  test("Resume opens the form in Manual mode, even where the folder remembers another", async ({ page }) => {
    await openApp(page, { query: "claude=four" });
    await openClaude(page);
    await page.getByTestId("new-session-button").click();
    const dialog = page.getByTestId("new-session");
    await dialog.getByLabel("Folder", { exact: true }).selectOption("C:\\Projets\\carnet");
    await dialog.getByRole("radiogroup").getByText("Auto", { exact: true }).click();
    await page.getByTestId("start-session").click();
    await expect(dialog).toHaveCount(0);
    const before = (await sessions(page)).length;
    await page.getByTestId("open-past").click();
    await page.getByTestId("past-search").fill("csv");
    await expect(page.getByTestId("past-item")).toHaveCount(1);
    await page.getByTestId("resume-session").click();
    await expect(page.getByTestId("command-line")).toContainText("--resume past-5");
    await expect(page.getByTestId("command-line")).not.toContainText(/--fork-session|auto/);
    await expect(dialog.getByRole("radio", { name: "Manual" })).toBeChecked();
    expect((await sessions(page)).length).toBe(before);
  });
});

test("library: starters, a saved prompt, and a new session with it (nothing starts)", async ({ page }) => {
  await openApp(page, { query: "claude=simple" });
  await openClaude(page);
  await page.getByTestId("open-library").click();
  const dialog = page.getByTestId("prompt-library");
  for (const title of ["Explore a project", "Plan first", "Fix a bug with a test", "Review my changes", "Autonomous build with a goal", "End-of-session report"]) await expect(dialog).toContainText(title);
  await page.getByTestId("new-prompt").click();
  await page.getByTestId("prompt-title").fill("Relevé du matin");
  await page.getByTestId("prompt-text").fill("Résume les relevés d'été.\nNe change rien.");
  await page.getByTestId("save-prompt").click();
  await expect(page.getByTestId("prompt-item").first()).toContainText("Relevé du matin");
  await page.getByTestId("use-prompt").click();
  await expect(page.getByTestId("first-prompt")).toHaveValue("Résume les relevés d'été.\nNe change rien.");
  expect(await sessions(page)).toEqual([]);
});

test("library: deleting a saved prompt asks, and the question can be answered", async ({ page }) => {
  await openApp(page, { query: "claude=simple" });
  await openClaude(page);
  await page.getByTestId("open-library").click();
  await page.getByTestId("new-prompt").click();
  await page.getByTestId("prompt-title").fill("Essai");
  await page.getByTestId("prompt-text").fill("Un essai");
  await page.getByTestId("save-prompt").click();
  await page.getByTestId("prompt-library").getByRole("button", { name: "Delete" }).click();
  await page.getByTestId("dialog-confirm").click({ timeout: 5000 });
  await expect(page.getByTestId("prompt-item").filter({ hasText: "Essai" })).toHaveCount(0);
});

test("composer: sends only on Ctrl+Enter or the button, and keeps the draft", async ({ page }) => {
  await four(page);
  await openClaude(page, "dashboard");
  const garden = (await named(page, "jardin-connecte"))!;
  await expect.poll(async () => (await named(page, "jardin-connecte"))?.state.value, { timeout: 20_000 }).toBe("done");
  await card(page, garden.id).getByTestId("open-composer").click();
  const text = page.getByTestId("composer-text");
  await text.fill("Première ligne");
  await text.press("Enter");
  await text.pressSequentially("deuxième");
  await expect(text).toHaveValue("Première ligne\ndeuxième");
  await expect(page.getByTestId("composer")).toBeVisible();
  expect(await terminalText(page, garden.terminalId!)).not.toContain("Première ligne");
  await page.keyboard.press("Escape");
  await expect(page.getByTestId("composer")).toHaveCount(0);
  await card(page, garden.id).getByTestId("open-composer").click();
  await expect(text).toHaveValue("Première ligne\ndeuxième");
  await text.press("Control+Enter");
  await expect(page.getByTestId("composer")).toHaveCount(0);
  // Only a session that has been on screen has a buffer to read.
  await card(page, garden.id).getByTestId("card-open").click();
  await expect.poll(() => terminalText(page, garden.terminalId!)).toContain("Première ligne");
});

test("end then Remove: only an ended session can be removed, after a question", async ({ page }) => {
  await four(page);
  await openClaude(page, "dashboard");
  await expect(page.getByTestId("remove-session")).toHaveCount(0);
  const doc = (await named(page, "doc-pages"))!;
  await card(page, doc.id).getByTestId("end-session").click();
  await page.getByTestId("dialog-confirm").click();
  await expect(card(page, doc.id).locator("[data-state]").first()).toHaveAttribute("data-state", "ended");
  await card(page, doc.id).getByTestId("remove-session").click();
  await page.getByTestId("dialog-confirm").click();
  await expect(card(page, doc.id)).toHaveCount(0);
  await expect(page.getByTestId("session-card")).toHaveCount(4);
});

test.describe("night (SPEC 8.7)", () => {
  test("the checklist has a line per check with its real state, and Start the night", async ({ page }) => {
    await openApp(page, { query: "claude=simple" });
    await openClaude(page);
    await page.getByTestId("open-night").click();
    const checks = page.getByTestId("night-checks");
    await expect(checks.locator("li")).toHaveCount(8);
    await expect(page.getByTestId("check-windows-update")).toContainText("Unknown");
    await expect(page.getByTestId("check-awake")).toContainText("lid");
    await expect(page.getByTestId("check-auto-continue")).toHaveAttribute("data-state", "warning");
    await expect(page.getByTestId("command-line")).toContainText("--permission-mode auto");
    await expect(page.getByTestId("start-session")).toHaveText("Start the night");
    expect(await sessions(page)).toEqual([]);
  });

  test("the morning summary states the story's facts, and Markdown carries the same", async ({ page, context }) => {
    await context.grantPermissions(["clipboard-read", "clipboard-write"]);
    await openApp(page, { query: "claude=night" });
    await openClaude(page, "dashboard");
    await page.getByTestId("open-summary").click();
    const summary = page.getByTestId("night-summary");
    // From the story: 3 prompts, 60 subagents of which 2 fail, 5 test runs ending well, 4 commits,
    // one refused push, one compaction, one limit pause, one report.
    const value = (label: string) => summary.locator(`dt:text-is("${label}") + dd`);
    await expect(value("Prompts")).toHaveText("3");
    await expect(value("Subagents")).toHaveText("60 (2 failed)");
    await expect(value("Test runs")).toHaveText(/^5, the last one passed at /);
    await expect(value("Compactions")).toHaveText("1");
    for (const subject of ["Add the dry-soil alert rules", "Draw the weekly chart", "Test the alert rules", "Write the night report"]) await expect(summary).toContainText(subject);
    await expect(summary).toContainText("git push --force");
    await expect(summary).toContainText("Usage limit:");
    await expect(page.getByTestId("open-report")).toContainText("NIGHT_REPORT.md");
    await expect(summary).toContainText("SZPShell saw");
    await page.getByTestId("copy-markdown").click();
    await expect.poll(() => page.evaluate(() => navigator.clipboard.readText())).toContain("Night of nuit-capteurs");
    const markdown = await page.evaluate(() => navigator.clipboard.readText());
    for (const part of ["Prompts: 3", "Subagents: 60 (2 failed)", "Test runs: 5, the last one passed", "Compactions: 1", "Draw the weekly chart", "git push --force", "NIGHT_REPORT.md"]) expect(markdown).toContain(part);
  });

  test("a six-hour night with 60 subagents stays readable: no bar over another, zoom, filters, ranges", async ({ page }) => {
    await openApp(page, { query: "claude=night" });
    await openClaude(page, "timeline");
    const bars = page.getByTestId("timeline-agent");
    await expect(bars).toHaveCount(60);
    const overlaps = () =>
      bars.evaluateAll((elements) => {
        const boxes = elements.map((e) => ({ lane: e.getAttribute("data-lane"), r: e.getBoundingClientRect() }));
        let count = 0;
        for (let i = 0; i < boxes.length; i++)
          for (let j = i + 1; j < boxes.length; j++) {
            const [a, b] = [boxes[i]!, boxes[j]!];
            if (a.lane === b.lane && a.r.left < b.r.right - 0.5 && b.r.left < a.r.right - 0.5) count++;
          }
        return count;
      });
    expect(await overlaps()).toBe(0);
    const width = async () => (await bars.first().boundingBox())!.width;
    const before = await width();
    await page.getByTestId("zoom-in").click();
    await page.getByTestId("zoom-in").click();
    await expect.poll(width).toBeGreaterThan(before);
    expect(await overlaps()).toBe(0);
    await bars.first().dispatchEvent("click");
    await expect(page.getByTestId("timeline-detail")).toContainText("Explore");
    await page.getByTestId("filter-agents").click();
    await expect(bars).toHaveCount(0);
    await page.getByTestId("filter-agents").click();
    await expect(bars).toHaveCount(60);
    await page.getByTestId("range-from").fill("00:00");
    await page.getByTestId("range-to").fill("23:59");
    await expect(page.getByTestId("range-summary")).toContainText("SZPShell saw");
  });
});

test.describe("starting, unknown tools, restored panes, unreadable checks", () => {
  test("a session that has not answered yet is Starting and takes no prompt", async ({ page }) => {
    await openApp(page, { query: "claude=starting" });
    await openClaude(page, "dashboard");
    await expect(page.getByTestId("session-card")).toContainText("Starting");
    await page.getByTestId("open-composer").click();
    await page.getByTestId("composer-text").fill("oui");
    await expect(page.getByTestId("composer-send")).toBeDisabled();
    await page.getByTestId("composer-text").press("Control+Enter");
    const terminal = (await sessions(page))[0]!.terminalId!;
    expect(await terminalText(page, terminal)).not.toMatch(/^oui/m);
  });

  test("a working session takes no prompt from the composer", async ({ page }) => {
    await four(page);
    await openClaude(page, "dashboard");
    await card(page, (await named(page, "station-api"))!.id).getByTestId("open-composer").click();
    await page.getByTestId("composer-text").fill("encore");
    await expect(page.getByTestId("composer-send")).toBeDisabled();
  });

  test("an unknown tool shows every argument", async ({ page }) => {
    await openApp(page, { query: "claude=mcp" });
    await openClaude(page, "dashboard");
    const detail = page.getByTestId("request-detail");
    await expect(detail).toBeVisible({ timeout: 20_000 });
    for (const part of ["Soil sensor drifts after a restart", "Seen on two boards", "calibration", "assignee", "priority", "readings-2026-03-08.csv"]) await expect(detail).toContainText(part);
    await expect(page.getByTestId("allow")).toBeVisible();
  });

  test("Resume where I left off: a Claude pane starts only on Continue", async ({ page }) => {
    await openApp(page);
    await page.getByTestId("new-menu").click();
    await page.getByTestId("new-claude").click();
    await page.getByTestId("start-session").click();
    await expect(page.getByTestId("pane")).toHaveCount(1);
    await expect.poll(() => page.evaluate(() => localStorage.getItem("szpshell.workspaces") ?? "")).toContain("claude");
    await page.reload();
    await page.getByTestId("start-resume").click();
    await expect(page.getByTestId("claude-restore")).toBeVisible();
    expect(await terminalIds(page)).toEqual([]);
    expect(await sessions(page)).toEqual([]);
    await page.getByTestId("claude-continue").click();
    await expect.poll(async () => (await sessions(page)).length).toBe(1);
  });

  test("checks that cannot be read say so, and none is shown as OK", async ({ page }) => {
    await openApp(page, { query: "claude=unread" });
    await openClaude(page);
    await page.getByTestId("open-night").click();
    const lines = page.getByTestId("night-checks").locator("li");
    await expect(lines).toHaveCount(8);
    for (const line of await lines.all()) {
      await expect(line).toHaveAttribute("data-state", "unknown");
      await expect(line).toContainText("could not be read");
    }
  });
});

test("every state has its word; French says them too", async ({ page }) => {
  await openApp(page, { language: "fr", query: "claude=four" });
  await openClaude(page, "dashboard");
  await expect(page.getByTestId("session-card")).toHaveCount(5);
  await expect(page.getByTestId("view-claude")).not.toContainText(/Needs you|Working|Allow once/);
  await expect(page.getByTestId("view-claude")).not.toContainText("⟦");
});
