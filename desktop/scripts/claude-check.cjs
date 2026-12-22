// End-to-end check of the Claude Code bridge: `npm run check:claude -w desktop`.
// Loads the built main process as the app does (real window, preload, IPC and terminal host) and
// drives it from the page, with the fake Claude Code. Everything lives in .tmp/, with a throw-away
// home; the real `claude` is never started (test mode only accepts SZPSHELL_CLAUDE_BIN, and every
// folder holding one is taken off PATH).
const { app, BrowserWindow } = require("electron");
const { execFileSync } = require("node:child_process");
const fs = require("node:fs");
const path = require("node:path");

const desktop = path.resolve(__dirname, "..");
const repo = path.resolve(desktop, "..");
const base = path.join(repo, ".tmp", "claude-bridge-check");
fs.mkdirSync(base, { recursive: true });
const work = fs.mkdtempSync(path.join(base, "run "));
// A space and an accent, as in many Windows user names: the hooks must cope.
const userData = path.join(work, "user data é");
const home = path.join(work, "home");
const bin = path.join(work, "bin");
const fake = path.join(repo, "e2e", "fixtures", "fake-claude", "fake-claude.cmd");
const fakeScript = fake.replace(/\.cmd$/, ".mjs");
const agentsFile = path.join(work, "agents.json");
for (const folder of [userData, path.join(home, ".claude"), path.join(home, "AppData", "Roaming"), path.join(home, "AppData", "Local"), bin]) fs.mkdirSync(folder, { recursive: true });

const userSettings = JSON.stringify({ statusLine: { type: "command", command: "echo USER-OWN-LINE" }, cleanupPeriodDays: 20, autoContinueAtUsageLimit: true });
fs.writeFileSync(path.join(home, ".claude", "settings.json"), userSettings);
fs.writeFileSync(path.join(home, ".claude.json"), JSON.stringify({ projects: { [work.replace(/\\/g, "/")]: { hasTrustDialogAccepted: true } } }));
fs.writeFileSync(agentsFile, JSON.stringify([{ cwd: "C:\\Projets\\ailleurs", status: "waiting", waitingFor: "permission prompt", sessionId: "outside-1", name: "ailleurs" }]));

const pathKey = Object.keys(process.env).find((k) => k.toUpperCase() === "PATH") ?? "Path";
const folders = (process.env[pathKey] ?? "").split(";").filter((f) => f && !["claude.exe", "claude.cmd", "claude.bat", "claude.ps1", "claude"].some((n) => fs.existsSync(path.join(f, n))));
const node = folders.map((f) => path.join(f, "node.exe")).find((f) => fs.existsSync(f));
const slash = (f) => f.replace(/\\/g, "/");
fs.writeFileSync(path.join(bin, "claude.cmd"), `@echo off\r\n"${node}" "${fakeScript}" %*\r\n`);
fs.writeFileSync(path.join(bin, "claude"), `#!/bin/sh\nexec "${slash(node)}" "${slash(fakeScript)}" "$@"\n`);

for (const key of Object.keys(process.env)) if (/^(CLAUDE_CODE_|CLAUDECODE$|CLAUDE_CONFIG_DIR$|FAKE_CLAUDE_|SZP)/i.test(key)) delete process.env[key];
Object.assign(process.env, {
  [pathKey]: [bin, ...folders].join(";"),
  SZPSHELL_USER_DATA: userData,
  SZPSHELL_HOME: home,
  SZPSHELL_TEST: "1",
  SZPSHELL_CLAUDE_BIN: fake,
  FAKE_CLAUDE_CONFIG_DIR: path.join(home, ".claude"),
  FAKE_CLAUDE_AGENTS: agentsFile,
  HOME: home,
  APPDATA: path.join(home, "AppData", "Roaming"),
  LOCALAPPDATA: path.join(home, "AppData", "Local"),
  GIT_CONFIG_GLOBAL: "NUL",
  GIT_CONFIG_NOSYSTEM: "1",
});

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
let failed = 0;
let passed = 0;
const check = (name, ok, detail = "") => {
  if (ok) passed++;
  else failed++;
  console.log(`${ok ? "PASS" : "FAIL"}  ${name}${detail === "" ? "" : `  (${detail})`}`);
};
const same = (name, actual, expected) => check(name, JSON.stringify(actual) === JSON.stringify(expected), `${JSON.stringify(actual)}${JSON.stringify(actual) === JSON.stringify(expected) ? "" : ` expected ${JSON.stringify(expected)}`}`);

require(path.join(desktop, "dist", "main.cjs"));

let page;
/** Runs a function in the window, through the real preload. */
const inPage = (fn, ...args) => page.executeJavaScript(`(${fn})(...${JSON.stringify(args)})`);
const claude = (method, ...args) => inPage((m, a) => window.szpshell.claude[m](...a), method, args);
const terminals = (method, ...args) => inPage((m, a) => window.szpshell.terminals[m](...a), method, args);

async function until(test, timeout = 60_000) {
  const end = Date.now() + timeout;
  while (Date.now() < end) {
    const value = await test();
    if (value) return value;
    await sleep(50);
  }
  return null;
}
const session = (id) => inPage((i) => window.__log.sessions[i] ?? null, id);
const stateIs = (id, state, timeout) => until(async () => (await session(id))?.state.value === state, timeout);
const events = (id) => claude("events", id);
const screen = async (id) => (await terminals("attach", id))?.screen ?? "";
/** The screen as words only. */
const words = async (id) => (await screen(id)).replace(/\x1b\[[0-9;?]*[A-Za-z]/g, " ").replace(/ +/g, " ");

let runs = 0;
function folder(name, git = false) {
  const made = path.join(work, `${name} é`);
  fs.mkdirSync(made, { recursive: true });
  if (git) execFileSync("git", ["init", "-q"], { cwd: made });
  return made;
}

async function start(scenario, { speed = 10, mode = "default", night = false, git = false, prompt = "do the work" } = {}) {
  const cwd = folder(`${scenario}-${++runs}`, git);
  const facts = path.join(work, `facts-${scenario}-${runs}.json`);
  Object.assign(process.env, { FAKE_CLAUDE_SCENARIO: scenario, FAKE_CLAUDE_SPEED: String(speed), FAKE_CLAUDE_FACTS: facts });
  const info = await claude("start", { folder: cwd, model: "haiku", effort: null, mode, name: `essai ${scenario}`, prompt, night }, 120, 30, null);
  const id = info.claudeSessionId;
  const read = () => {
    try {
      return JSON.parse(fs.readFileSync(facts, "utf8"));
    } catch {
      return null;
    }
  };
  return { id, terminal: info.id, cwd, facts: read, info };
}
const end = async (run) => {
  await terminals("close", run.terminal, true);
  await until(async () => ["ended", "error"].includes((await session(run.id))?.state.value), 10_000);
};
const finished = (run, ending, timeout) => until(() => run.facts()?.ending === ending, timeout);

async function scenarios() {
  same("available", await claude("available"), { installed: true, version: "2.1.355" });
  const info = await inPage(() => window.szpshell.system.info());
  same("home override and no SZPFlow", [info.home, info.szpflow], [home, false]);
  same("command line shown", await claude("commandLine", { folder: work, model: "haiku", effort: "high", mode: "plan", name: null, prompt: "a b" }), 'claude --model haiku --effort high --permission-mode plan "a b"');
  const bypass = await claude("start", { folder: work, model: null, effort: null, mode: "bypassPermissions", name: null, prompt: null }, 80, 24, null).then(() => "started", () => "refused");
  same("bypassPermissions is refused", bypass, "refused");

  // simple, stop, sendPrompt, past
  {
    const run = await start("simple", { speed: 1 });
    check("simple: card before the first hook", (await until(() => session(run.id)))?.source === "connected", run.info.kind);
    check("simple: done", !!(await finished(run, "done")) && !!(await stateIs(run.id, "done")));
    const types = (await events(run.id)).map((e) => e.type);
    check("simple: events stored", ["session-start", "prompt", "tool", "stop"].every((t) => types.includes(t)), types.join(" "));
    check("simple: events file on disk", fs.existsSync(path.join(userData, "claude-events", `${run.id}.jsonl`)));
    check("simple: the user's own status line is shown", !!(await until(async () => (await words(run.terminal)).includes("USER-OWN-LINE"), 10_000)));
    const s = await session(run.id);
    same("simple: name, model, context", [s.name, s.model?.value !== undefined, s.context?.value], ["essai simple", true, 9]);
    check("limits of the account", (await claude("limits"))?.value.fiveHour.usedPercent === 12);
    same("answerQuestion is never answered here", await claude("answerQuestion", run.id, "q1", {}), false);

    same("sendPrompt accepted when idle", await claude("sendPrompt", run.id, "seconde demande été\nsur deux lignes"), true);
    check("sendPrompt arrives whole", !!(await until(() => run.facts()?.prompts === 2 && run.facts()?.ending === "done")), run.facts()?.prompts);
    await stateIs(run.id, "done");
    same("sendPrompt again", await claude("sendPrompt", run.id, "troisième"), true);
    await until(() => run.facts()?.ending === "working", 10_000);
    await until(async () => (await session(run.id))?.state.value === "working", 10_000);
    same("sendPrompt: refused while it works", await claude("sendPrompt", run.id, "pendant"), false);
    same("stop sends Esc", await claude("stop", run.id), true);
    check("stop: the turn is interrupted", !!(await finished(run, "interrupted", 10_000)));
    check("stop: interrupt stored", !!(await until(async () => (await events(run.id)).some((e) => e.type === "interrupt"), 10_000)));

    const past = await claude("past", "seconde été", 10);
    same("past: found by prompt, open elsewhere, cleanup days", [past.sessions.map((p) => [p.id === run.id, p.openElsewhere, p.daysLeft]), past.cleanupDays], [[[true, true, 20]], 20]);
    const preview = await claude("preview", run.id);
    check("preview", preview?.[0]?.role === "user" && preview[0].text === "do the work", preview?.length);

    const copy = await claude("start", { folder: run.cwd, model: "haiku", effort: null, mode: "default", name: null, prompt: null, resumeId: run.id, fork: true }, 100, 30, null);
    check("fork: a new id, known before the first event", copy.claudeSessionId !== run.id && !!(await until(() => session(copy.claudeSessionId))));
    check("fork: the program reports under that id", !!(await until(async () => (await events(copy.claudeSessionId)).some((e) => e.type === "session-start" && e.details.reason === "fork"), 15_000)));
    await terminals("close", copy.id, true);

    await claude("sendPrompt", run.id, "/exit");
    check("simple: ended by /exit", !!(await stateIs(run.id, "ended", 15_000)));
    same("no action on an ended session", [await claude("sendPrompt", run.id, "x"), await claude("stop", run.id)], [false, false]);
    same("remove: an ended session goes, with its events", [await claude("remove", run.id), (await events(run.id)).length, (await claude("sessions")).some((s) => s.id === run.id)], [true, 0, false]);
    same("remove: an unknown one is refused", await claude("remove", run.id), false);

    // A restored Claude pane: not a shell to create, a session to resume.
    const asShell = await inPage(() => window.szpshell.terminals.create({ profileId: "claude", cols: 80, rows: 24 }).then(() => "created", (e) => String(e.message)));
    check("a Claude pane is not created as a shell", asShell.includes("claude.start"), asShell);
    const resumed = await claude("start", { folder: run.cwd, model: "haiku", effort: null, mode: "default", name: null, prompt: null, resumeId: run.id }, 100, 30, null);
    same("resume: the same session, named on its terminal", resumed.claudeSessionId, run.id);
    check("resume: it reports", !!(await until(async () => (await events(run.id)).some((e) => e.type === "session-start"), 15_000)));
    await terminals("close", resumed.id, true);
    await terminals("close", run.terminal, true);
  }

  // outside sessions
  {
    await claude("sessions");
    const outside = await until(async () => (await claude("sessions")).find((s) => s.id === "outside-1"), 20_000);
    same("outside session: limited, not answerable", [outside?.source, outside?.state.value, outside?.pending[0]?.answerable], ["limited", "needs-you", false]);
    same("outside session: no action", [await claude("answerPermission", "outside-1", "agents-outside-1", { behavior: "allow" }), await claude("sendPrompt", "outside-1", "x")], [false, false]);
  }

  // subagents
  {
    const run = await start("subagents", { speed: 8 });
    const busy = await until(async () => {
      const s = await session(run.id);
      return s && s.subagents.some((a) => a.state === "running") ? s.state.value : null;
    });
    same("subagents: working while they run", busy, "working");
    check("subagents: done", !!(await finished(run, "done")) && !!(await until(async () => (await events(run.id)).filter((e) => e.type === "stop").length === 2, 15_000)) && !!(await stateIs(run.id, "done", 10_000)));
    const s = await session(run.id);
    const facts = run.facts();
    same("subagents: count, failed, still running", [s.subagents.length, s.subagents.filter((a) => a.state === "failed").length, s.subagents.filter((a) => a.state === "running").length], [facts.subagents.total, facts.subagents.failed, 0]);
    await end(run);
  }

  // permission: answered by the card
  {
    const run = await start("permission");
    const first = await until(async () => (await session(run.id))?.pending.find((p) => p.answerable));
    same("remove: refused while the session is alive", await claude("remove", run.id), false);
    same("permission: full command on the card", first?.detail, 'npm install left-pad --save && echo "installed: déjà vu"');
    same("permission: nothing answered by itself", run.facts()?.permissions, []);
    same("permission: no prompt while a dialog is open", await claude("sendPrompt", run.id, "oui"), false);
    same("permission: a wrong id answers nothing", await claude("answerPermission", run.id, "r-nothing", { behavior: "allow" }), false);
    same("permission: card allows", await claude("answerPermission", run.id, first.id, { behavior: "allow" }), true);
    same("permission: only once", await claude("answerPermission", run.id, first.id, { behavior: "allow" }), false);
    check("permission: the fake saw the hook allow", !!(await until(async () => (await words(run.terminal)).includes("Allowed by PermissionRequest hook"), 15_000)));
    const second = await until(async () => (await session(run.id))?.pending.find((p) => p.answerable && p.id !== first.id));
    same("permission: card denies", await claude("answerPermission", run.id, second.id, { behavior: "deny", message: "Pas ce fichier" }), true);
    check("permission: done", !!(await finished(run, "done")) && !!(await stateIs(run.id, "done", 10_000)));
    same("permission: who decided", run.facts().permissions.map((p) => [p.answer, p.by, p.message]), [["allow", "hook", null], ["deny", "hook", "Pas ce fichier"]]);
    same("permission: answers stored", (await events(run.id)).filter((e) => /^permission-(answered|denied)$/.test(e.type)).map((e) => [e.type, e.details.by]), [["permission-answered", "card"], ["permission-denied", "card"]]);
    await end(run);
  }

  // permission: answered in the terminal
  {
    const run = await start("permission");
    const first = await until(async () => (await session(run.id))?.pending.find((p) => p.answerable));
    await until(async () => (await words(run.terminal)).includes("Do you want to proceed?"), 15_000);
    await terminals("write", run.terminal, "1");
    check("terminal answer: the card closes", !!(await until(async () => !(await session(run.id))?.pending.some((p) => p.id === first.id), 15_000)));
    same("terminal answer: a late card answer is refused", await claude("answerPermission", run.id, first.id, { behavior: "allow" }), false);
    const second = await until(async () => (await session(run.id))?.pending.find((p) => p.answerable && p.id !== first.id));
    await sleep(500);
    await terminals("write", run.terminal, "\x1b");
    check("terminal answer: interrupted", !!(await finished(run, "interrupted", 15_000)) && !!(await until(async () => (await session(run.id))?.pending.length === 0, 10_000)), !!second);
    same("terminal answer: never allowed by SZPShell", run.facts().permissions.map((p) => [p.answer, p.by]), [["allow", "terminal"], ["deny", "terminal"]]);
    same("terminal answer: stored", (await events(run.id)).filter((e) => e.type === "permission-answered").map((e) => e.details.by), ["terminal"]);
    await end(run);
  }

  // limit
  {
    const run = await start("limit", { speed: 5 });
    const waiting = await until(async () => {
      const s = await session(run.id);
      return s?.state.value === "waiting-limit" && s.limitResetsAt ? s : null;
    });
    check("limit: waiting, with the reset time", !!waiting && waiting.limitResetsAt > Date.now() - 1000, waiting && new Date(waiting.limitResetsAt).toISOString());
    check("limit: working again", !!(await until(async () => (await events(run.id)).some((e) => e.type === "limit-resumed"), 30_000)));
    check("limit: done", !!(await finished(run, "done")) && !!(await stateIs(run.id, "done", 10_000)));
    await end(run);
  }

  // crash
  {
    const run = await start("crash", { speed: 3 });
    check("crash: error", !!(await stateIs(run.id, "error", 30_000)), (await session(run.id))?.lastError);
    await terminals("close", run.terminal, true);
  }

  // night
  {
    same("night: keep awake", await claude("keepAwake", true), true);
    const run = await start("night", { speed: 2000, mode: "auto", night: true, git: true });
    fs.mkdirSync(path.join(run.cwd, ".claude"), { recursive: true });
    check("night: the night ends", !!(await until(() => run.facts()?.prompts === 4 && run.facts().ending === "done", 180_000)));
    const facts = run.facts();
    check("night: every event delivered", !!(await until(async () => (await events(run.id)).filter((e) => e.type === "stop").length === 3 && (await session(run.id))?.state.value === "done", 60_000)));
    await sleep(1500);
    const summary = await claude("summary", run.id);
    const all = await events(run.id);
    same("night summary: prompts", summary.prompts, facts.prompts);
    same("night summary: subagents", summary.subagents, { total: facts.subagents.total, failed: facts.subagents.failed });
    same("night summary: test runs and last result", [summary.testRuns.total, summary.testRuns.lastPassed], [facts.testRuns.total, facts.testRuns.lastPassed]);
    same("night summary: commits", summary.commits.map((c) => c.subject).reverse(), facts.commits.map((c) => c.subject));
    same("night summary: refused", summary.refused.length, facts.refused.length);
    same("night summary: pauses, compactions, errors", [summary.pauses.length, summary.compactions, summary.errors.length], [facts.pauses.length, facts.compactions, facts.errors.length]);
    same("night summary: ending and questions", [summary.ending, summary.openQuestions.length], ["done", facts.openQuestions.length]);
    same("night summary: reports", summary.reports.map((r) => path.basename(r)), facts.reports);
    check("night summary: files", ["MORNING_REPORT.md", "src/parser.ts", "src/header.ts"].every((f) => summary.files.some((x) => x.path === f)), summary.files.map((f) => f.path).join(" "));
    check("night: no file content stored", !JSON.stringify(all).includes("export const parse"), `${all.length} events`);
    const git = await claude("git", run.id);
    same("git facts", [git.available, git.commits.length, git.shared], [true, 4, false]);
    const checks = await claude("nightChecks", run.cwd, "auto");
    console.log(`      ${checks.map((c) => `${c.id}=${c.state}`).join(" ")}`);
    same("night checks: all eight", checks.map((c) => c.id), ["power", "disk", "awake", "windows-update", "permission-mode", "auto-continue", "git-clean", "trusted"]);
    same("night checks: the facts the interface reads", checks.map((c) => Object.keys(c.facts).sort().join()), ["plugged", "freeGb", "on", "paused,restartPending", "deniesQuestions,mode", "value", "changes,repository", "trusted"]);
    same("night checks: from the test home", [checks[2].state, checks[5].state, checks[7].state], ["warning", "ok", "ok"]);
    await end(run);
  }

  // claude typed by hand
  for (const profile of ["powershell", "gitbash"]) {
    const cwd = folder(`typed-${profile}`);
    const info = await terminals("create", { profileId: profile, cwd, cols: 120, rows: 30 });
    await terminals("attach", info.id);
    const prompt = () => until(() => inPage((i) => window.__log.infos[i]?.state === "prompt", info.id), 30_000);
    check(`typed ${profile}: prompt`, !!(await prompt()));
    const submit = async (text) => {
      await terminals("submit", info.id, text);
      await sleep(300);
    };
    const facts = path.join(work, `facts-typed-${profile}.json`);
    const ps = profile === "powershell";
    await submit(ps ? '"at=$((Get-Command claude -CommandType Application)[0].Source)"' : 'echo "at=$(type -P claude)"');
    await prompt();
    const where = (await words(info.id)).replace(/\r?\n/g, "");
    const isFake = ps ? where.includes(`at=${path.join(bin, "claude.cmd")}`) : /at=\/[^$]*\/bin\/claude/.test(where) && where.includes("claude-bridge-check");
    check(`typed ${profile}: claude is the fake`, isFake);
    if (!isFake) continue;
    await submit(ps ? `$env:FAKE_CLAUDE_SCENARIO='simple'; $env:FAKE_CLAUDE_SPEED='4'; $env:FAKE_CLAUDE_FACTS='${facts}'` : `export FAKE_CLAUDE_SCENARIO=simple FAKE_CLAUDE_SPEED=4 FAKE_CLAUDE_FACTS='${slash(facts)}'`);
    await prompt();
    await submit(ps ? 'claude --version; "after=$LASTEXITCODE/$?"' : 'claude --version; echo "after=$?"');
    await prompt();
    check(`typed ${profile}: --version passes unchanged`, (await words(info.id)).includes("2.1.355 (Claude Code)"));
    await submit('claude "travail demandé"');
    const id = await until(() => inPage((i) => window.__log.infos[i]?.claudeSessionId, info.id), 30_000);
    check(`typed ${profile}: the session appears in its terminal`, !!id);
    if (!id) {
      console.log((await words(info.id)).slice(-1500));
      continue;
    }
    const finishedTyped = await until(() => {
      try {
        return JSON.parse(fs.readFileSync(facts, "utf8")).ending === "done";
      } catch {
        return false;
      }
    }, 30_000);
    check(`typed ${profile}: done`, !!finishedTyped && !!(await until(async () => (await session(id))?.lastPrompt && (await session(id)).state.value === "done", 30_000)));
    const s = await session(id);
    same(`typed ${profile}: connected to this terminal`, [s.source, s.terminalId === info.id, s.lastPrompt], ["connected", true, "travail demandé"]);
    const ran = JSON.parse(fs.readFileSync(facts, "utf8"));
    same(`typed ${profile}: arguments unchanged plus --settings`, [ran.argv[0], ran.argv.slice(2)], ["--settings", ["travail demandé"]]);
    await claude("sendPrompt", id, "/exit");
    check(`typed ${profile}: ended`, !!(await stateIs(id, "ended", 20_000)) && !!(await prompt()));
    check(`typed ${profile}: the shell forgets the session once it is over`, !!(await until(() => inPage((i) => window.__log.infos[i]?.claudeSessionId === null, info.id), 10_000)));
    same(`typed ${profile}: nothing is typed into the shell afterwards`, await claude("sendPrompt", id, "echo never"), false);
    // The exit code of the program reaches the block.
    await submit(ps ? "$env:FAKE_CLAUDE_SCENARIO='crash'" : "export FAKE_CLAUDE_SCENARIO=crash");
    await prompt();
    await submit('claude "x"');
    await sleep(1500);
    await prompt();
    const block = (await terminals("attach", info.id)).blocks.at(-1);
    same(`typed ${profile}: exit code of claude on its block`, [block.command, block.exitCode], ['claude "x"', 1]);
    check(`typed ${profile}: crash seen`, !!(await until(async () => (await inPage((i) => Object.values(window.__log.sessions).some((v) => v.terminalId === i && v.state.value === "error"), info.id)), 15_000)));
    await resumedByHand(profile, info.id, submit, prompt);
    await terminals("close", info.id, true);
  }

  await resumedElsewhere();
  await resumedInside();
  await nightWithoutWindow();
  await bridgeOff();

  same("claude data can be deleted", await (async () => {
    await claude("deleteEvents", null);
    return (await inPage(() => window.szpshell.state.stored())).some((s) => s.kind === "claude-events");
  })(), false);
  same("the user's Claude settings are untouched", fs.readFileSync(path.join(home, ".claude", "settings.json"), "utf8"), userSettings);
}

// ── A session that starts again ─────────────────────────────────────────────

/** The session is alive in that terminal, and a card can answer what it asks. */
async function aliveAndAnswerable(label, id, terminalId) {
  const request = await until(async () => (await session(id))?.pending.find((p) => p.answerable), 30_000);
  // Past every delayed "the program is gone" (1.5 s and 3 s).
  await sleep(3500);
  const s = await session(id);
  same(`${label}: alive, in that terminal, its request open`, [s?.state.value, s?.terminalId === terminalId, s?.pending.some((p) => p.id === request?.id && p.answerable)], ["needs-you", true, true]);
  same(`${label}: the card answers it`, request ? await claude("answerPermission", id, request.id, { behavior: "allow" }) : false, true);
}

/** `claude --resume <id>` typed right after the program died without saying goodbye. */
async function resumedByHand(profile, terminalId, submit, prompt) {
  const ps = profile === "powershell";
  await submit(ps ? "$env:FAKE_CLAUDE_SCENARIO='crash'" : "export FAKE_CLAUDE_SCENARIO=crash");
  await prompt();
  await submit('claude "avant la panne"');
  const id = await until(() => inPage((i) => window.__log.infos[i]?.claudeSessionId, terminalId), 30_000);
  await until(async () => (await inPage((i) => window.__log.infos[i]?.state, terminalId)) === "prompt", 30_000);
  check(`resume typed ${profile}: the first life is there`, !!id);
  if (!id) return;
  await submit(ps ? `$env:FAKE_CLAUDE_SCENARIO='permission'; claude --resume ${id} "suite"` : `FAKE_CLAUDE_SCENARIO=permission claude --resume ${id} "suite"`);
  await aliveAndAnswerable(`resume typed ${profile}`, id, terminalId);
}

/** A Claude pane dies, and the session is resumed at once in another one. */
async function resumedElsewhere() {
  const run = await start("crash", { speed: 30 });
  await until(async () => (await inPage((i) => window.__log.infos[i]?.state, run.terminal)) === "exited", 30_000);
  Object.assign(process.env, { FAKE_CLAUDE_SCENARIO: "permission", FAKE_CLAUDE_SPEED: "10", FAKE_CLAUDE_FACTS: path.join(work, "facts-resumed.json") });
  const info = await claude("start", { folder: run.cwd, model: "haiku", effort: null, mode: "default", name: null, prompt: "suite", resumeId: run.id }, 120, 30, null);
  await aliveAndAnswerable("resume in a new pane", run.id, info.id);
  await terminals("close", run.terminal, true);
  await sleep(500);
  check("resume in a new pane: closing the old one leaves it alive", !["ended", "error"].includes((await session(run.id))?.state.value), (await session(run.id))?.state.value);
  await terminals("close", info.id, true);
}

/** What Claude Code sends, sent by hand: `/resume` inside a session, `claude -c`, late messages. */
async function resumedInside() {
  const bridge = path.join(userData, "bridge");
  const token = fs.readFileSync(path.join(bridge, "hdr.txt"), "utf8").split(":")[1].trim();
  const port = /127\.0\.0\.1:(\d+)/.exec(fs.readFileSync(path.join(bridge, fs.readdirSync(bridge).find((f) => f.startsWith("settings-"))), "utf8"))[1];
  const post = (terminal, body) =>
    fetch(`http://127.0.0.1:${port}/hook?t=${terminal}`, { method: "POST", headers: { "X-SZP-Token": token, "Content-Type": "application/json" }, body: JSON.stringify(body) }).then((r) => r.text());
  const cwd = folder("inside");
  const hook = (terminal, id, name, extra = {}) => post(terminal, { hook_event_name: name, session_id: id, cwd, ...extra });
  const shell = async () => {
    const info = await terminals("create", { profileId: "powershell", cwd, cols: 100, rows: 30 });
    await terminals("attach", info.id);
    await until(() => inPage((i) => window.__log.infos[i]?.state === "prompt", info.id), 30_000);
    // A program at work in it, as Claude Code would be.
    await terminals("submit", info.id, "Start-Sleep 60");
    await until(() => inPage((i) => window.__log.infos[i]?.state === "running", info.id), 10_000);
    return info.id;
  };
  const one = await shell();
  const two = await shell();
  const ask = async (label, terminal, id, command) => {
    const answer = hook(terminal, id, "PermissionRequest", { tool_name: "Bash", tool_input: { command } });
    const request = await until(async () => (await session(id))?.pending.find((p) => p.answerable), 10_000);
    same(`${label}: its request is answerable`, [(await session(id))?.state.value, (await session(id))?.terminalId === terminal, !!request], ["needs-you", true, true]);
    same(`${label}: the card answers it`, request ? await claude("answerPermission", id, request.id, { behavior: "allow" }) : false, true);
    check(`${label}: the hook receives the answer`, (await answer).includes('"allow"'));
  };
  await hook(one, "inside-a", "SessionStart", { source: "startup" });
  check("inside: first session", !!(await until(() => inPage((i) => window.__log.infos[i]?.claudeSessionId === "inside-a", one), 10_000)));
  // /resume: the end of one, the start of another, in the same terminal.
  await hook(one, "inside-a", "SessionEnd", { reason: "resume" });
  await hook(one, "inside-b", "SessionStart", { source: "resume" });
  await ask("/resume", one, "inside-b", "echo b");
  same("/resume: the other one is ended, the terminal shows the new one", [(await session("inside-a"))?.state.value, await inPage((i) => window.__log.infos[i]?.claudeSessionId, one)], ["ended", "inside-b"]);
  // Back again, with the two messages the wrong way round.
  await hook(one, "inside-a", "SessionStart", { source: "resume" });
  await hook(one, "inside-b", "SessionEnd", { reason: "resume" });
  await ask("/resume back", one, "inside-a", "echo a");
  same("/resume back: the terminal shows it", await inPage((i) => window.__log.infos[i]?.claudeSessionId, one), "inside-a");
  // `claude -c` in another terminal, then the first one's late goodbye.
  await hook(two, "inside-a", "SessionStart", { source: "resume" });
  await hook(one, "inside-a", "SessionEnd", { reason: "other" });
  await sleep(300);
  await ask("claude -c elsewhere", two, "inside-a", "echo c");
  await terminals("close", one, true);
  await terminals("close", two, true);
}

async function nightWithoutWindow() {
  await claude("keepAwake", false);
  const run = await start("permission", { night: true });
  await until(async () => (await session(run.id))?.pending.find((p) => p.answerable), 30_000);
  const awake = async () => (await claude("nightChecks", run.cwd, "auto")).find((c) => c.id === "awake").facts.on;
  same("night: awake without the window asking, and it cannot turn it off", [await awake(), await claude("keepAwake", false)], [true, true]);
  await end(run);
  check("night: asleep again after the grace period", !!(await until(async () => !(await awake()), 10_000)));
}

async function bridgeOff() {
  const settings = await inPage(() => window.szpshell.state.settings());
  await inPage((b) => window.szpshell.state.saveSettings({ claudeBridge: b }), { ...settings.claudeBridge, enabled: false });
  const run = await start("simple", { speed: 10 });
  check("bridge off: the program ran", !!(await finished(run, "done")));
  same("bridge off: no --settings, shown as limited", [run.facts().argv.includes("--settings"), (await session(run.id))?.source], [false, "limited"]);
  await end(run);
  check("bridge off: over with its terminal", ["ended", "error"].includes((await session(run.id))?.state.value));
  await inPage((b) => window.szpshell.state.saveSettings({ claudeBridge: b }), settings.claudeBridge);
}

/** Last: SZPShell closes while a permission is asked. Nothing may be approved. */
let atQuit = null;
async function closingWithAQuestion() {
  const run = await start("permission", { night: true });
  const request = await until(async () => (await session(run.id))?.pending.find((p) => p.answerable));
  await until(async () => (await words(run.terminal)).includes("Do you want to proceed?"), 15_000);
  check("closing: a permission is pending", !!request);
  atQuit = run;
  await inPage(() => {
    window.szpshell.system.onCloseRequest((running) => (window.__close = running));
  });
  BrowserWindow.getAllWindows()[0].close();
  const asked = await until(() => inPage(() => window.__close ?? null), 10_000);
  same("closing: the question counts the night session", asked?.nightSessions, 1);
  await inPage(() => window.szpshell.system.answerClose("stop"));
}

app.on("will-quit", () => {
  if (atQuit) {
    const facts = atQuit.facts();
    same("closing: nothing approved", [facts?.permissions, facts?.tools?.Bash, facts?.events?.PostToolUse ?? 0], [[], 1, 0]);
    check("closing: the header file is removed", !fs.existsSync(path.join(userData, "bridge", "hdr.txt")));
    const stored = JSON.parse(fs.readFileSync(path.join(userData, "claude-events", "sessions.json"), "utf8")).data.sessions;
    same("closing: the hosted session is remembered as ended", stored.find((s) => s.session.id === atQuit.id)?.session.state.value, "ended");
  } else check("the check ran to its end", false);
  console.log(`\n${passed} passed, ${failed} failed (files in ${work})`);
  app.exit(failed ? 1 : 0);
});

app.whenReady().then(async () => {
  try {
    const window = await until(() => BrowserWindow.getAllWindows()[0], 20_000);
    page = window.webContents;
    await until(() => !page.isLoading() && page.getURL().startsWith("app://"), 20_000);
    await until(() => inPage(() => "szpshell" in window), 10_000);
    await inPage(() => {
      const log = (window.__log = { sessions: {}, infos: {} });
      window.szpshell.claude.onSession((s) => (log.sessions[s.id] = s));
      window.szpshell.terminals.onInfo((i) => (log.infos[i.id] = i));
      window.szpshell.terminals.onData((id, data) => window.szpshell.terminals.ack(id, data.length));
    });
    await scenarios();
    await closingWithAQuestion();
    await sleep(20_000);
    check("closing: the app quits", false);
    app.exit(1);
  } catch (error) {
    check("the check ran to its end", false, String(error?.stack ?? error));
    app.exit(1);
  }
});
