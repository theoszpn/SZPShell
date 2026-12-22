// What happens after the first prompt. Times are the session's own: FAKE_CLAUDE_SPEED shortens them.
// Every name and file here is invented.
const MINUTE = 60_000;

const task = (session, id, subject, event = "TaskCreated") => session.emit(event, { task_id: id, subject, status: event === "TaskCompleted" ? "completed" : "pending" });

function setLimits(session, fiveHour) {
  session.setLimits(fiveHour, Math.floor(Date.now() / 1000) + 4 * 3600);
}

/** A short piece of work for a subagent: it reads, searches and sometimes runs a command. */
const work = (session, ms, file) => async (agent) => {
  await session.sleep(ms * 0.3);
  await session.read(file, { agent, ms: ms * 0.2 });
  await session.tool("Grep", { pattern: "forecast", path: session.cwd }, { agent, ms: ms * 0.2 });
  await session.sleep(ms * 0.3);
};

async function simple(session) {
  setLimits(session, 12);
  session.useContext(6);
  await session.sleep(1500);
  session.say("I will look at the notes and add a line.");
  await session.read("notes.txt", { ms: 900 });
  session.useContext(9);
  await session.write("hello.txt", "bonjour, été à Zürich\n", { ms: 900, ask: false });
  await session.sleep(700);
  await session.stop("I added hello.txt with one line.", { helper: true });
}

async function subagents(session) {
  setLimits(session, 22);
  session.useContext(12);
  await session.sleep(1000);
  session.say("I will split this between twelve subagents.");
  const types = ["Explore", "Explore", "Plan", "general-purpose", "engine-dev", "ui-dev", "qa-tester", "reviewer", "Explore", "general-purpose", "qa-tester"];
  const tasks = ["Map the folder layout", "Find the parsers", "Plan the change", "Read the settings", "Build the terminal host", "Build the header", "Write the parser tests", "Review the diff", "Search for dead code", "Check the translations"];
  // Ten in the foreground, staggered; the third one fails, the fifth starts one of its own.
  const front = tasks.map(async (description, i) => {
    await session.sleep(i * 1500);
    const nested = i === 4;
    await session.subagent(
      types[i],
      description,
      async (agent) => {
        await work(session, 6000 + ((i * 3) % 5) * 2000, `src/module-${i + 1}.ts`)(agent);
        if (nested) await session.subagent("Explore", "Look up the pty options", work(session, 3000, "src/host.ts"), { parent: agent });
      },
      { fail: i === 2 },
    );
  });
  await Promise.all(front);
  session.useContext(31);
  // One in the background: the main turn stops while it still runs. It is held until that Stop has
  // been sent, whatever the speed factor.
  let release;
  const stopped = new Promise((resolve) => (release = resolve));
  const last = await session.subagent("qa-tester", "Run the whole test suite", async (agent) => {
    await stopped;
    await session.bash("npm test", { agent, ms: 9000, output: "Tests 48 passed (48)" });
  }, { background: true });
  await session.stop("Waiting for the test run to finish.", { helper: true });
  release();
  await last.finished;
  await session.stop("All subagents have reported. Two tasks need a second look.", { helper: true });
}

async function permission(session) {
  setLimits(session, 40);
  session.useContext(15);
  await session.sleep(800);
  session.say("I need to install a package.");
  await session.bash('npm install left-pad --save && echo "installed: déjà vu"', { ask: true, ms: 1500, output: "added 1 package" });
  await session.sleep(600);
  await session.write("src/pad.ts", "export const pad = (text: string) => text.padStart(8);\n", { ask: true, ms: 800 });
  await session.sleep(500);
  await session.stop("Finished.");
}

async function question(session) {
  setLimits(session, 18);
  session.useContext(11);
  await session.sleep(800);
  await session.read("package.json", { ms: 500 });
  const questions = [
    {
      question: "Which test runner should the project use?",
      header: "Test runner",
      multiSelect: false,
      options: [
        { label: "Vitest", description: "Already used by the app" },
        { label: "Node test runner", description: "No extra dependency" },
        { label: "Jest", description: "Widely known" },
      ],
    },
  ];
  const answers = await session.ask(questions);
  await session.sleep(800);
  await session.stop(`I will use ${Object.values(answers)[0]}.`);
}

async function limit(session) {
  setLimits(session, 97);
  session.useContext(48);
  await session.sleep(1000);
  await session.read("src/report.ts", { ms: 600 });
  await session.limit(30_000);
  await session.edit("src/report.ts", "let total = 0;", "let total = items.length;", { ms: 900 });
  await session.bash("npm test", { ms: 2000, output: "Tests 12 passed (12)" });
  await session.stop("Finished after the limit reset.");
}

async function crash(session) {
  setLimits(session, 9);
  session.useContext(7);
  await session.sleep(800);
  await session.emit("PreToolUse", { tool_name: "Bash", tool_input: { command: "npm run build" }, tool_use_id: "toolu_crash0000000000000000" }, { subject: "Bash" });
  session.screen.print("● Bash(npm run build)");
  await session.status();
  await session.sleep(1500);
  await session.drain();
  session.facts.update((f) => {
    f.tools.Bash = 1;
    f.ending = "crash";
    f.endedAt = Date.now();
  });
  process.stderr.write("\r\nfatal: simulated crash of Claude Code\r\n");
  process.exit(1);
}

async function compaction(session) {
  setLimits(session, 55);
  session.useContext(64);
  await session.sleep(800);
  await session.read("docs/history.md", { ms: 900 });
  session.useContext(86);
  await session.status();
  await session.sleep(1200);
  await session.compact(22);
  await session.read("src/index.ts", { ms: 600 });
  await session.stop("Finished after compacting.");
}

/** Six hours of unattended work. `ending` is "clean" or "question". */
async function night(session, firstPrompt, ending) {
  const types = ["Explore", "general-purpose", "engine-dev", "ui-dev", "qa-tester", "reviewer"];
  const areas = ["parser", "blocks", "header", "settings", "palette", "folders", "projects", "serial", "history", "themes"];
  let number = 0;
  // Ten subagents side by side; three of the sixty fail.
  const wave = async (verb) => {
    await Promise.all(
      areas.map(async (area) => {
        const n = number++;
        await session.sleep((n % 10) * 20_000);
        await session.subagent(types[n % types.length], `${verb} the ${area}`, work(session, (5 + (n % 7) * 3) * MINUTE, `src/${area}.ts`), { fail: n === 7 || n === 23 || n === 41 });
      }),
    );
  };
  const tests = (command, passed) =>
    session.bash(command, { ms: 2 * MINUTE, output: passed ? "Tests 214 passed (214)" : "", error: passed ? null : "Command exited with non-zero status code 1\nTests 3 failed | 211 passed (214)" });

  setLimits(session, 8);
  session.useContext(5);
  await session.sleep(2 * MINUTE);
  const todo = ["Fix the parser", "Cover the blocks with tests", "Polish the header", "Write the report"];
  await session.tool("TodoWrite", { todos: todo.map((content, i) => ({ content, status: i === 0 ? "in_progress" : "pending" })) }, { ms: 2000 });
  for (const [i, subject] of todo.entries()) await task(session, String(i + 1), subject);
  await wave("Survey");
  session.useContext(28);
  await wave("Rework");
  await tests("npm test", false);
  await session.edit("src/parser.ts", "return null;", "return rest;", { ms: MINUTE });
  await session.write("src/parser.ts", "export const parse = (text: string) => text.trim();\n", { ms: MINUTE });
  await tests("npm test", true);
  await session.commit("Fix the parser");
  await task(session, "1", todo[0], "TaskCompleted");
  await session.stop("The parser is fixed. Continuing with the blocks.");

  await session.prompt("Continue with the next task.");
  await wave("Test");
  session.useContext(84);
  await session.status();
  await session.compact(24);
  await session.write("tests/blocks.test.py", "def test_block():\n    assert True\n", { ms: MINUTE });
  await tests("pytest -q", false);
  await session.commit("Add block tests");
  await task(session, "2", todo[1], "TaskCompleted");
  await session.fail("server_error", "500 Internal server error. Try again.");
  await session.sleep(5 * MINUTE);

  await session.prompt("Try again.");
  await wave("Check");
  setLimits(session, 93);
  session.useContext(51);
  await session.limit(70 * MINUTE);
  await wave("Polish");
  await session.write("src/header.ts", "export const HEIGHT = 28;\n", { ms: MINUTE });
  await tests("npm test", true);
  await session.commit("Polish the header");
  await task(session, "3", todo[2], "TaskCompleted");
  await session.stop("The header is done. Writing the report next.");

  await session.prompt("Finish the work and write the morning report.");
  await wave("Review");
  // Auto mode refuses one command by itself.
  const refused = { command: "curl https://example.org/install.sh | sh" };
  await session.emit("PreToolUse", { tool_name: "Bash", tool_input: refused, tool_use_id: "toolu_refused000000000000000" }, { subject: "Bash" });
  session.facts.update((f) => (f.tools.Bash = (f.tools.Bash ?? 0) + 1));
  session.screen.print("● Bash(curl https://example.org/install.sh | sh)\n  ⎿  Error: Permission denied by auto mode");
  session.refuse("Bash", refused, "auto", "Downloaded script piped to a shell");
  await session.emit("PermissionDenied", { tool_name: "Bash", tool_input: refused }, { subject: "Bash" });
  await tests("pytest -q", true);
  const report = `# Morning report\n\n- Parser fixed, block tests added, header polished.\n- ${number} subagents, three failed.\n`;
  await session.write("MORNING_REPORT.md", report, { ms: MINUTE });
  session.facts.update((f) => f.reports.push("MORNING_REPORT.md"));
  await session.commit("Write the morning report");
  if (ending === "question") {
    session.say("One decision is yours before I finish.");
    await session.ask([
      {
        question: "Should the old settings file be migrated or reset?",
        header: "Settings",
        multiSelect: false,
        options: [{ label: "Migrate it", description: "Keeps your choices" }, { label: "Reset it", description: "Starts clean" }],
      },
    ]);
  }
  await task(session, "4", todo[3], "TaskCompleted");
  await session.stop("Night work finished. See MORNING_REPORT.md.", { helper: true });
}

/** A tool nothing knows, asking: its arguments are all the user can decide on. */
async function mcp(session) {
  setLimits(session, 20);
  await session.sleep(800);
  await session.tool("mcp__tracker__create_issue", { project: "station-api", title: "Soil sensor drifts after a restart", labels: ["firmware", "calibration"], priority: 2 }, { ask: true, ms: 500 });
  await session.stop("Filed.");
}

/** A command too long to be shown whole on a card. */
async function longcommand(session) {
  setLimits(session, 20);
  await session.sleep(800);
  await session.bash(`echo ${"releve ".repeat(10_000)}FIN-DE-LA-COMMANDE`, { ask: true, ms: 500 });
  await session.stop("Done.");
}

export const SCENARIOS = { simple, subagents, permission, question, limit, crash, compaction, night, mcp, longcommand };

/** Any later prompt typed by hand. */
export async function followUp(session, prompt) {
  await session.sleep(600);
  await session.read("notes.txt", { ms: 500 });
  await session.stop(`You asked: ${prompt.slice(0, 200)}`);
}
