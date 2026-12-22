// Runs every scenario of the fake at high speed against a small local server, with a settings file
// written the way docs/CLAUDE_CODE_NOTES.md shows, and checks what arrives against the facts file.
// Expected numbers below come from the scenario descriptions, not from a previous run.
// Usage: node e2e/fixtures/fake-claude/selftest.mjs [name filter]
import { execFileSync, spawn } from "node:child_process";
import { randomBytes } from "node:crypto";
import { existsSync, mkdirSync, mkdtempSync, readFileSync, writeFileSync } from "node:fs";
import http from "node:http";
import { createRequire } from "node:module";
import path from "node:path";
import { fileURLToPath } from "node:url";

const here = path.dirname(fileURLToPath(import.meta.url));
const root = path.resolve(here, "../../..");
const base = path.join(root, ".tmp/fake-selftest");
mkdirSync(base, { recursive: true });
const run = mkdtempSync(path.join(base, "run-"));
const SPEED = 2000;
const EVENTS = ["SessionStart", "UserPromptSubmit", "PreToolUse", "PostToolUse", "PostToolUseFailure", "PermissionRequest", "PermissionDenied", "Notification", "SubagentStart", "SubagentStop", "Stop", "StopFailure", "PreCompact", "PostCompact", "SessionEnd", "TaskCreated", "TaskCompleted", "Interrupt"];
const slash = (file) => file.replaceAll("\\", "/");

let checks = 0;
let failures = 0;
function check(label, actual, expected) {
  checks++;
  if (JSON.stringify(actual) !== JSON.stringify(expected)) {
    failures++;
    console.log(`    FAIL ${label}: expected ${JSON.stringify(expected)}, got ${JSON.stringify(actual)}`);
  }
}

async function until(label, condition, timeout = 90_000) {
  const end = Date.now() + timeout;
  while (Date.now() < end) {
    const value = condition();
    if (value) return value;
    await new Promise((resolve) => setTimeout(resolve, 50));
  }
  throw new Error(`timed out waiting for ${label}`);
}

/** The bridge, reduced to what the test needs: it records, and answers what `decide` returns. */
async function bridge(decide = () => "") {
  const token = randomBytes(24).toString("hex");
  const received = [];
  const statuses = [];
  const held = [];
  const server = http.createServer((request, response) => {
    const chunks = [];
    request.on("data", (chunk) => chunks.push(chunk));
    request.on("end", () => {
      if (request.headers["x-szp-token"] !== token || request.headers.origin) {
        response.writeHead(403).end();
        return;
      }
      const body = JSON.parse(Buffer.concat(chunks).toString("utf8"));
      if (request.url === "/statusline") {
        statuses.push(body);
        response.end(`SZP-STATUS ctx ${body.context_window?.used_percentage ?? "?"}`);
        return;
      }
      received.push(body);
      const answer = decide(body, response);
      if (answer === null) held.push(response);
      else response.end(answer);
    });
  });
  await new Promise((resolve) => server.listen(0, "127.0.0.1", resolve));
  return { server, port: server.address().port, token, received, statuses, held };
}

function settingsFile(folder, { port, token }, shell = "bash") {
  const header = path.join(folder, "hdr.txt");
  writeFileSync(header, `X-SZP-Token: ${token}\n`);
  const at = shell === "bash" ? `@${slash(header)}` : `'@${slash(header)}'`;
  const curl = (seconds, route) => `curl.exe -s -m ${seconds} -H ${at} -H "Content-Type: application/json" --data-binary ${shell === "bash" ? "@-" : "'@-'"} http://127.0.0.1:${port}${route}`;
  const quiet = shell === "bash" ? " || true" : "; exit 0";
  const hook = (seconds, asynchronous) => ({ type: "command", shell, command: curl(seconds, "/hook") + quiet, timeout: seconds + 5, ...(asynchronous ? { async: true } : {}) });
  const hooks = Object.fromEntries(EVENTS.map((event) => [event, [{ hooks: [hook(2, true)] }]]));
  hooks.PermissionRequest = [{ hooks: [hook(120, false)] }];
  hooks.PreToolUse = [
    { matcher: "(?!AskUserQuestion$).*", hooks: [hook(2, true)] },
    { matcher: "AskUserQuestion", hooks: [hook(120, false)] },
  ];
  const file = path.join(folder, "settings.json");
  writeFileSync(file, JSON.stringify({ hooks, statusLine: { type: "command", command: curl(2, "/statusline") } }, null, 2));
  return file;
}

function newFolder(name, { git = false } = {}) {
  const folder = path.join(run, name);
  const work = path.join(folder, "dossier été (test)");
  mkdirSync(work, { recursive: true });
  if (git) {
    execFileSync("git", ["init", "-q"], { cwd: work, env: { ...process.env, GIT_CONFIG_GLOBAL: "NUL", GIT_CONFIG_NOSYSTEM: "1" } });
  }
  return { folder, work, facts: path.join(folder, "facts.json") };
}

/** Null while the fake has not written yet, or is replacing the file at this instant. */
function readFacts(file) {
  try {
    return JSON.parse(readFileSync(file, "utf8"));
  } catch (error) {
    if (error.code === "ENOENT" || error.code === "EPERM" || error.code === "EBUSY") return null;
    throw error;
  }
}

function start(scenario, dirs, args, env = {}) {
  const child = spawn(process.execPath, [path.join(here, "fake-claude.mjs"), ...args], {
    cwd: dirs.work,
    env: { ...process.env, FAKE_CLAUDE_SCENARIO: scenario, FAKE_CLAUDE_SPEED: String(SPEED), FAKE_CLAUDE_FACTS: dirs.facts, ...env },
    windowsHide: true,
  });
  const session = { child, output: "", code: undefined };
  child.stdout.on("data", (data) => (session.output += data));
  child.stderr.on("data", (data) => (session.output += data));
  child.on("close", (code) => (session.code = code));
  session.facts = () => readFacts(dirs.facts);
  session.type = (text) => child.stdin.write(text);
  session.ending = (ending) => until(`${scenario}: ${ending}`, () => session.facts()?.ending === ending);
  session.exit = async () => {
    if (session.code === undefined) session.type("/exit\r");
    await until(`${scenario}: exit`, () => session.code !== undefined);
  };
  return session;
}

const named = (server, event) => server.received.filter((body) => body.hook_event_name === event);

/** What holds for every scenario: the server received exactly what the facts say was sent. */
function compare(server, facts) {
  for (const event of EVENTS) check(`${event} received`, named(server, event).length, facts.events[event] ?? 0);
  check("prompts", named(server, "UserPromptSubmit").length, facts.prompts);
  const tools = {};
  for (const body of named(server, "PreToolUse")) tools[body.tool_name] = (tools[body.tool_name] ?? 0) + 1;
  const sorted = (object) => Object.entries(object).sort();
  check("tool uses", sorted(tools), sorted(facts.tools));
  check("subagent starts", named(server, "SubagentStart").length, facts.subagents.total);
  check("subagent stops", named(server, "SubagentStop").filter((b) => b.agent_type !== "").length, facts.subagents.total);
  check("helper stops", named(server, "SubagentStop").filter((b) => b.agent_type === "").length, facts.helperStops);
  check("no hook problem", facts.hookProblems, []);
}

async function scenario(name, scenarioName, options, body) {
  if (process.argv[2] && !name.includes(process.argv[2])) return;
  const began = Date.now();
  const before = { checks, failures };
  const server = await bridge(options.decide);
  const dirs = newFolder(name, options);
  const settings = settingsFile(dirs.folder, server, options.shell);
  const session = start(scenarioName, dirs, ["--settings", settings, "--model", "haiku", "--permission-mode", options.mode ?? "default", "--name", "essai", "do the work"], options.env);
  try {
    await body({ server, session, dirs });
  } catch (error) {
    failures++;
    console.log(`    FAIL ${error.message}\n${session.output.slice(-1500)}`);
  }
  if (session.code === undefined) session.child.kill();
  for (const response of server.held) if (!response.writableEnded) response.end("");
  server.server.closeAllConnections();
  server.server.close();
  const facts = session.facts();
  const counts = facts ? `${Object.values(facts.events).reduce((a, b) => a + b, 0)} events` : "no facts";
  console.log(`${failures === before.failures ? "ok  " : "FAIL"} ${name}: ${checks - before.checks} checks, ${counts}, ${((Date.now() - began) / 1000).toFixed(1)} s`);
}

const allow = JSON.stringify({ hookSpecificOutput: { hookEventName: "PermissionRequest", decision: { behavior: "allow" } } });
const deny = JSON.stringify({ hookSpecificOutput: { hookEventName: "PermissionRequest", decision: { behavior: "deny", message: "Not that file" } } });

for (const shell of ["bash", "powershell"]) {
  await scenario(`simple-${shell}`, "simple", { shell }, async ({ server, session, dirs }) => {
    await session.ending("done");
    await until("status line on screen", () => session.output.includes("SZP-STATUS ctx 9"));
    await session.exit();
    const facts = session.facts();
    compare(server, facts);
    check("tools", facts.tools, { Read: 1, Write: 1 });
    check("event order", server.received.map((b) => b.hook_event_name), ["SessionStart", "UserPromptSubmit", "PreToolUse", "PostToolUse", "PreToolUse", "PostToolUse", "Stop", "SubagentStop", "SessionEnd"]);
    check("end reason", named(server, "SessionEnd")[0]?.reason, "prompt_input_exit");
    check("exit code", session.code, 0);
    check("file written", readFileSync(path.join(dirs.work, "hello.txt"), "utf8"), "bonjour, été à Zürich\n");
    check("cwd with accents and spaces", named(server, "SessionStart")[0]?.cwd, dirs.work);
    check("status line model and name", [server.statuses.at(-1)?.model?.id, server.statuses.at(-1)?.session_name], ["claude-haiku-5-5", "essai"]);
    check("rate limits after the first answer", server.statuses.at(-1)?.rate_limits?.five_hour?.used_percentage, 12);
  });
}

await scenario("subagents", "subagents", {}, async ({ server, session }) => {
  await until("final stop", () => session.facts()?.ending === "done" && named(server, "Stop").length === 2);
  await session.exit();
  const facts = session.facts();
  compare(server, facts);
  check("twelve subagents", [facts.subagents.total, facts.subagents.nested, facts.subagents.failed], [12, 1, 1]);
  check("several types", Object.keys(facts.subagents.byType).length >= 6, true);
  check("tool events inside subagents carry agent_id", named(server, "PreToolUse").filter((b) => b.tool_name === "Read").every((b) => b.agent_id && b.agent_type), true);
  check("first Stop has a running background task", named(server, "Stop")[0]?.background_tasks?.length, 1);
  check("last Stop has none", named(server, "Stop")[1]?.background_tasks, []);
});

await scenario("permission-card", "permission", { decide: (b) => (b.hook_event_name === "PermissionRequest" ? (b.tool_name === "Bash" ? allow : deny) : "") }, async ({ server, session, dirs }) => {
  await session.ending("done");
  await session.exit();
  const facts = session.facts();
  compare(server, facts);
  check("answers", facts.permissions.map((p) => [p.tool, p.answer, p.by]), [["Bash", "allow", "hook"], ["Write", "deny", "hook"]]);
  check("complete command in the request", named(server, "PermissionRequest")[0]?.tool_input.command, 'npm install left-pad --save && echo "installed: déjà vu"');
  check("refused file not written", existsSync(path.join(dirs.work, "src/pad.ts")), false);
  check("one refusal", facts.refused.length, 1);
  check("screen says the hook allowed", session.output.includes("Allowed by PermissionRequest hook"), true);
});

await scenario("permission-terminal", "permission", { decide: (b) => (b.hook_event_name === "PermissionRequest" ? null : "") }, async ({ server, session }) => {
  await until("first request", () => named(server, "PermissionRequest").length === 1);
  await until("first dialog", () => session.output.includes("Do you want to proceed?"));
  session.type("1");
  await until("second request", () => named(server, "PermissionRequest").length === 2);
  check("the hook's request stays open after a terminal answer", server.held[0]?.writableEnded || server.held[0]?.destroyed, false);
  await until("second dialog", () => session.facts().events.PermissionRequest === 2);
  session.type("\x1b");
  await session.ending("interrupted");
  await session.exit();
  const facts = session.facts();
  compare(server, facts);
  check("answers", facts.permissions.map((p) => [p.answer, p.by]), [["allow", "terminal"], ["deny", "terminal"]]);
  check("interrupt instead of stop", [named(server, "Interrupt")[0]?.reason, named(server, "Stop").length], ["permission_denied", 0]);
});

await scenario("permission-no-answer", "permission", {}, async ({ server, session }) => {
  await until("request", () => named(server, "PermissionRequest").length === 1);
  await until("dialog", () => session.output.includes("Do you want to proceed?"));
  // An empty answer must decide nothing: the dialog is still waiting a while later.
  await new Promise((resolve) => setTimeout(resolve, 2000));
  check("nothing approved by an empty answer", [session.facts().permissions.length, session.facts().ending, named(server, "PostToolUse").length], [0, "needs-you", 0]);
  session.type("3");
  await session.ending("interrupted");
  await session.exit();
  compare(server, session.facts());
});

const answerQuestion = (b) => {
  if (b.hook_event_name !== "PreToolUse" || b.tool_name !== "AskUserQuestion") return "";
  const [question] = b.tool_input.questions;
  return JSON.stringify({ hookSpecificOutput: { hookEventName: "PreToolUse", permissionDecision: "allow", updatedInput: { questions: b.tool_input.questions, answers: { [question.question]: "Node test runner" } } } });
};
await scenario("question-card", "question", { decide: answerQuestion }, async ({ server, session }) => {
  await session.ending("done");
  await session.exit();
  const facts = session.facts();
  compare(server, facts);
  check("answered by the card", [facts.answeredBy, Object.values(facts.answeredQuestions)], ["hook", ["Node test runner"]]);
  check("no open question", facts.openQuestions, []);
});

await scenario("question-terminal", "question", {}, async ({ server, session }) => {
  await until("options on screen", () => session.output.includes("3. Jest"));
  check("open while waiting", [session.facts().openQuestions.length, session.facts().ending], [1, "needs-you"]);
  session.type("2");
  await session.ending("done");
  await session.exit();
  const facts = session.facts();
  compare(server, facts);
  check("answered in the terminal", [facts.answeredBy, Object.values(facts.answeredQuestions)], ["terminal", ["Node test runner"]]);
});

await scenario("limit", "limit", {}, async ({ server, session }) => {
  await session.ending("done");
  await session.exit();
  const facts = session.facts();
  compare(server, facts);
  check("one finished pause", [facts.pauses.length, facts.pauses[0]?.reason, facts.pauses[0]?.to !== null], [1, "limit", true]);
  check("StopFailure rate_limit", named(server, "StopFailure")[0]?.error, "rate_limit");
  const full = server.statuses.find((s) => s.rate_limits?.five_hour.used_percentage === 100);
  check("status line at 100 % with a reset time", Number.isInteger(full?.rate_limits.five_hour.resets_at), true);
  check("resume notification", named(server, "Notification").some((b) => b.notification_type === "quota_auto_resume_fired"), true);
  check("work after the pause", named(server, "PreToolUse").map((b) => b.tool_name), ["Read", "Edit", "Bash"]);
});

await scenario("crash", "crash", {}, async ({ server, session }) => {
  await until("exit", () => session.code !== undefined);
  const facts = session.facts();
  compare(server, facts);
  check("exit code 1, no SessionEnd", [session.code, named(server, "SessionEnd").length], [1, 0]);
  check("mid-tool", [named(server, "PreToolUse").length, named(server, "PostToolUse").length, facts.ending], [1, 0, "crash"]);
});

await scenario("compaction", "compaction", {}, async ({ server, session }) => {
  await session.ending("done");
  await session.exit();
  const facts = session.facts();
  compare(server, facts);
  check("one compaction", [facts.compactions, named(server, "PreCompact").length, named(server, "PostCompact").length], [1, 1, 1]);
  const seen = server.statuses.map((s) => s.context_window.used_percentage).filter((v) => v !== null);
  check("context rose then dropped", [Math.max(...seen), seen.at(-1)], [86, 22]);
});

for (const ending of ["clean", "question"]) {
  await scenario(`night-${ending}`, "night", { git: true, mode: "auto", env: { FAKE_CLAUDE_NIGHT_END: ending } }, async ({ server, session, dirs }) => {
    // Earlier turns of the night also end with "done": the last of the four prompts is what counts.
    await until("end of the night", () => session.facts()?.prompts === 4 && session.facts().ending === (ending === "clean" ? "done" : "needs-you"));
    if (ending === "question") await until("the question on screen", () => session.output.includes("2. Reset it"));
    await until("events delivered", () => named(server, "PreToolUse").length === Object.values(session.facts().tools).reduce((a, b) => a + b, 0));
    if (ending === "clean") await session.exit();
    else await until("quiet", () => named(server, "PreToolUse").some((b) => b.tool_name === "AskUserQuestion"));
    const facts = session.facts();
    if (ending === "clean") compare(server, facts);
    check("prompts", facts.prompts, 4);
    check("sixty subagents, three failed", [facts.subagents.total, facts.subagents.failed], [60, 3]);
    check("test runs", [facts.testRuns.total, facts.testRuns.failed, facts.testRuns.lastPassed], [5, 2, true]);
    check("refused", facts.refused.map((r) => [r.tool, r.how]), [["Bash", "auto"]]);
    check("pause, compaction, error", [facts.pauses.length, facts.compactions, facts.errors.map((e) => e.error)], [1, 1, ["server_error"]]);
    check("open questions", facts.openQuestions.length, ending === "question" ? 1 : 0);
    const log = execFileSync("git", ["log", "--format=%s|%an"], { cwd: dirs.work, encoding: "utf8" }).trim().split("\n");
    check("commits are real", log, ["Write the morning report|Sam Atelier", "Polish the header|Sam Atelier", "Add block tests|Sam Atelier", "Fix the parser|Sam Atelier"]);
    check("commits in facts", facts.commits.length, 4);
    check("report written", [facts.reports, existsSync(path.join(dirs.work, "MORNING_REPORT.md"))], [["MORNING_REPORT.md"], true]);
    check("no hook problem", facts.hookProblems, []);
  });
}

// SZPShell closed: every hook fails to connect and the session must go on without a word about it.
await scenario("closed-bridge", "permission", {}, async ({ server, session }) => {
  server.server.closeAllConnections();
  await new Promise((resolve) => server.server.close(resolve));
  await until("dialog", () => session.output.includes("Do you want to proceed?"));
  session.type("1");
  await until("second dialog", () => session.output.includes("Write file"));
  session.type("1");
  await session.ending("done");
  await session.exit();
  check("no visible hook error", [session.output.includes("hook error"), session.facts().hookProblems], [false, []]);
});

// Through a real pseudo-terminal and the .cmd launcher, as SZPShell starts it.
if (!process.argv[2] || "pty".includes(process.argv[2])) {
  const pty = createRequire(path.join(root, "package.json"))("node-pty");
  const began = Date.now();
  const before = { checks, failures };
  const server = await bridge();
  const dirs = newFolder("pty");
  const settings = settingsFile(dirs.folder, server);
  let output = "";
  let code;
  const term = pty.spawn(process.env.ComSpec ?? "C:\\Windows\\System32\\cmd.exe", ["/d", "/c", path.join(here, "fake-claude.cmd"), "--settings", settings, "--model", "haiku", "ajoute un fichier"], {
    cols: 110,
    rows: 30,
    cwd: dirs.work,
    env: { ...process.env, FAKE_CLAUDE_SCENARIO: "permission", FAKE_CLAUDE_SPEED: String(SPEED), FAKE_CLAUDE_FACTS: dirs.facts },
    useConptyDll: true,
  });
  term.onData((data) => {
    output += data;
    // The bundled ConPTY asks what the terminal is and waits for an answer.
    if (data.includes("\x1b[c")) term.write("\x1b[?62;22c");
  });
  term.onExit((e) => (code = e.exitCode));
  const facts = () => readFacts(dirs.facts);
  try {
    await until("pty dialog", () => facts()?.events.PermissionRequest === 1 && output.includes("proceed?"));
    term.write("\r");
    await until("pty second dialog", () => facts()?.events.PermissionRequest === 2);
    term.write("1");
    await until("pty done", () => facts()?.ending === "done");
    // Text with accents typed as a second prompt, then Ctrl+C twice.
    term.write("vérifie l'été @#{}[]|\\~€");
    term.write("\r");
    await until("second prompt", () => facts()?.prompts === 2 && facts()?.ending === "done");
    term.write("\x03");
    await until("first Ctrl+C", () => output.includes("Ctrl-C again"));
    term.write("\x03");
    await until("pty exit", () => code !== undefined);
    compare(server, facts());
    check("typed prompt arrives unchanged", named(server, "UserPromptSubmit")[1]?.prompt, "vérifie l'été @#{}[]|\\~€");
    check("pty end reason", [code, facts().sessionEndReason], [0, "prompt_input_exit"]);
  } catch (error) {
    failures++;
    console.log(`    FAIL ${error.message}\n${JSON.stringify(output.slice(-1500))}`);
    if (code === undefined) term.kill();
  }
  server.server.closeAllConnections();
  server.server.close();
  console.log(`${failures === before.failures ? "ok  " : "FAIL"} pty: ${checks - before.checks} checks, ${((Date.now() - began) / 1000).toFixed(1)} s`);
}

console.log(`\nfake-claude self-test: ${checks} checks, ${failures} failure(s); folders in ${run}`);
process.exit(failures ? 1 : 0);
