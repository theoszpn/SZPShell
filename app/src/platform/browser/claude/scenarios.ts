// The stories a simulated session can play. Names and projects are invented.
import { HOUR, MINUTE, SECOND, paint, type Kit } from "./kit";
import type { Script } from "./engine";

export type ScenarioName = "simple" | "subagents" | "permission" | "question" | "plan" | "limit" | "error" | "compaction" | "night" | "starting" | "mcp";

export const SCENARIO_NAMES: readonly ScenarioName[] = ["simple", "subagents", "permission", "question", "plan", "limit", "error", "compaction", "night", "starting", "mcp"];

const wait = (ms: number) => ({ type: "wait" as const, ms });
const file = (k: Kit, name: string) => `${k.folder}\\${name}`;

function* begin(k: Kit, prompt: string): Script {
  k.start();
  k.status({ context: 9, five: 24, seven: 31 });
  yield wait(SECOND / 2);
  k.prompt(prompt);
  yield wait(SECOND);
}

export function* simple(k: Kit, first?: string): Script {
  yield* begin(k, first || "Fix the test that picks the nearest station");
  k.todos([["Read the station code", "in_progress"], ["Fix the sort order", "pending"], ["Run the tests", "pending"]]);
  yield* k.tool("Read", { file_path: file(k, "src\\stations.ts") });
  k.grow(7);
  yield* k.tool("Edit", { file_path: file(k, "src\\stations.ts") });
  k.file("src/stations.ts", 2, 1);
  k.grow(5, 2, 1);
  k.todos([["Read the station code", "completed"], ["Fix the sort order", "completed"], ["Run the tests", "in_progress"]]);
  yield* k.tool("Bash", { command: "npm test" }, 3 * SECOND);
  k.todos([["Read the station code", "completed"], ["Fix the sort order", "completed"], ["Run the tests", "completed"]]);
  k.grow(3);
  k.stop("The nearest station is now picked among those that answer. All 11 tests pass.");
}

const AGENTS: Array<[string, string]> = [
  ["Explore", "Map the station modules"],
  ["Explore", "Find every call of the weather service"],
  ["general-purpose", "Write tests for the unit conversion"],
  ["general-purpose", "Handle a station that stops answering"],
  ["reviewer", "Review the caching layer"],
  ["test-runner", "Run the end-to-end tests"],
  ["Explore", "List unused exports"],
  ["general-purpose", "Add the humidity chart"],
  ["general-purpose", "Translate the error messages"],
  ["reviewer", "Check accessibility of the home page"],
  ["test-runner", "Measure the start time"],
];

export function* subagents(k: Kit, first?: string): Script {
  yield* begin(k, first || "Improve the weather app, using subagents where it helps");
  const running: Array<ReturnType<Kit["agent"]>> = [];
  for (const [type, task] of AGENTS) {
    running.push(k.agent(type, task));
    yield wait(600);
  }
  // One of them starts another: the tree has two levels.
  const nested = k.agent("Explore", "Read the chart library documentation", running[7]!.id);
  k.grow(14, 40, 6);
  for (const [i, agent] of running.entries()) {
    yield* k.tool(i % 2 ? "Grep" : "Read", i % 2 ? { pattern: "station" } : { file_path: file(k, "src\\app.ts") }, 300, { agent: agent.id });
  }
  k.stop("The subagents are at work. I will gather their results.");
  yield wait(2 * SECOND);
  k.agentEnd(nested, "The chart library has a built-in time axis.");
  for (const [i, agent] of running.entries()) {
    yield wait(1500);
    if (i === 5) k.agentEnd(agent, "The browser did not start: no display on this machine.", true);
    else k.agentEnd(agent, `Done: ${AGENTS[i]![1].toLowerCase()}.`);
    k.grow(2, 12, 3);
  }
  k.stop("Ten subagents finished their part; the end-to-end run failed and needs a display.");
}

export function* permission(k: Kit, first?: string): Script {
  yield* begin(k, first || "Add a script that exports the readings to CSV");
  yield* k.tool("Read", { file_path: file(k, "package.json") });
  k.grow(6);
  yield* k.permission("Bash", { command: "npm install --save-dev csv-stringify@6\nnode scripts/check-export.mjs --from 2026-01-01 --to 2026-03-31 --out exports/readings-first-quarter.csv" });
  yield wait(SECOND);
  yield* k.permission("Write", { file_path: file(k, "scripts\\export-readings.mjs"), content: "// export\n" });
  k.file("scripts/export-readings.mjs", 38, 0, "added");
  k.grow(5, 38, 0);
  k.stop("The export script is ready: run it with `node scripts/export-readings.mjs`.");
}

/** Claude Code shows its own trust screen: no hook has spoken yet. */
export function* starting(k: Kit): Script {
  k.screen.say(["", "  Do you trust the files in this folder?", `  ${k.folder}`, "", "  1. Yes, proceed", "  2. No, exit"]);
  yield wait(24 * HOUR);
}

/** A tool SZPShell does not know: its arguments arrive as one long line of JSON, shown whole. */
export function* mcp(k: Kit): Script {
  yield* begin(k, "File the calibration problem in the team tracker");
  yield* k.permission("mcp__tracker__create_issue", {
    project: "station-api",
    title: "Soil sensor drifts after a restart",
    body: "Readings start 12 points high and settle after ten minutes.\nSeen on two boards. The threshold alert fires by mistake during that time.",
    labels: ["firmware", "calibration", "alert"],
    assignee: null,
    priority: 2,
    attachments: Array.from({ length: 8 }, (_, i) => ({ name: `readings-2026-03-${String(i + 1).padStart(2, "0")}.csv`, path: `C:\\Projets\\jardin-connecte\\exports\\readings-2026-03-${String(i + 1).padStart(2, "0")}.csv` })),
  });
  k.stop("The issue is filed.");
}

export function* question(k: Kit, first?: string): Script {
  yield* begin(k, first || "Store the readings");
  yield* k.tool("Grep", { pattern: "readings" });
  yield* k.question("Where should the readings be stored?", ["A SQLite file in the project", "One JSON file per day", "Keep them in memory only"]);
  yield* k.tool("Write", { file_path: file(k, "src\\store.ts") });
  k.file("src/store.ts", 54, 0, "added");
  k.grow(8, 54, 0);
  k.stop("Readings are now stored as you chose.");
}

export function* plan(k: Kit, first?: string): Script {
  k.mode = "plan";
  yield* begin(k, first || "Plan how to add an alert when the soil is too dry");
  yield* k.tool("Read", { file_path: file(k, "firmware\\platformio.ini") });
  k.grow(9);
  yield* k.plan("1. Read the soil sensor every 10 minutes\n2. Compare with a threshold kept in the settings\n3. Light the red LED and log the alert\n4. Add a test with recorded values");
  yield* k.tool("Edit", { file_path: file(k, "firmware\\src\\main.cpp") });
  k.file("firmware/src/main.cpp", 31, 4);
  k.grow(6, 31, 4);
  k.stop("The dry-soil alert is in place and tested with the recorded values.");
}

export function* limit(k: Kit, first?: string): Script {
  yield* begin(k, first || "Rewrite the history page");
  yield* k.tool("Read", { file_path: file(k, "src\\pages\\home.ts") });
  k.grow(21);
  const resets = k.now() + 30 * SECOND;
  k.limitHit(resets);
  yield wait(30 * SECOND);
  k.limitResumed();
  yield* k.tool("Edit", { file_path: file(k, "src\\pages\\home.ts") }, 3 * SECOND);
  k.file("src/pages/home.ts", 46, 18);
  k.grow(4, 46, 18);
  k.stop("The history page is rewritten.");
}

export function* error(k: Kit, first?: string): Script {
  yield* begin(k, first || "Summarise the open issues");
  yield* k.tool("Bash", { command: "git log --oneline -20" });
  k.grow(5);
  k.fail("server_error", "Overloaded (529). The request was not completed.");
}

export function* compaction(k: Kit, first?: string): Script {
  yield* begin(k, first || "Refactor the whole station module");
  yield* k.tool("Read", { file_path: file(k, "src\\stations.ts") });
  k.status({ context: 86 });
  yield* k.tool("Edit", { file_path: file(k, "src\\stations.ts") }, 3 * SECOND);
  k.file("src/stations.ts", 120, 95);
  k.compact(24);
  yield* k.tool("Bash", { command: "npm test" }, 2 * SECOND);
  k.stop("The module is split in three files and the tests pass.");
}

const WAVES = [
  "Map the sensor readings", "Write tests for the parser", "Review the alert rules", "Draw the weekly chart", "Handle a missing sensor",
  "Translate the messages", "Check the power use", "Document the wiring", "Simplify the settings page", "Test the offline mode",
];
const TYPES = ["Explore", "general-purpose", "test-runner", "reviewer"];

/** One wave of subagents; they overlap and end at different times. */
function* wave(k: Kit, from: number, count: number, span: number, failed = -1): Script {
  const agents = [];
  for (let i = 0; i < count; i++) {
    const n = from + i;
    agents.push(k.agent(TYPES[n % TYPES.length]!, `${WAVES[n % WAVES.length]} (${n + 1})`));
    yield wait(20 * SECOND);
  }
  for (const [i, agent] of agents.entries()) {
    yield* k.tool("Read", { file_path: file(k, "src\\app.ts") }, SECOND, { agent: agent.id });
    yield wait(span + ((i * 7) % 5) * 40 * SECOND);
    k.agentEnd(agent, i === failed ? "The sensor simulator did not answer." : `Finished: ${WAVES[(from + i) % WAVES.length]!.toLowerCase()}.`, i === failed);
  }
}

/** About six hours: started at 23:10 or so, finished shortly before now. */
export const NIGHT_LENGTH = 6 * HOUR;

export function* night(k: Kit, first?: string): Script {
  k.mode = "auto";
  k.name = "nuit-capteurs";
  yield* begin(k, first || "/goal Finish the alert feature, test it, commit as you go, and write NIGHT_REPORT.md");
  k.todos([["Read the firmware", "in_progress"], ["Alert rules", "pending"], ["Weekly chart", "pending"], ["Tests", "pending"], ["Report", "pending"]]);
  yield* k.tool("Read", { file_path: file(k, "firmware\\platformio.ini") });
  k.status({ context: 18, five: 31, seven: 38 });
  yield* wave(k, 0, 8, 3 * MINUTE);
  k.grow(20, 180, 25);
  k.file("firmware/src/main.cpp", 96, 14);
  yield* k.tool("Bash", { command: "npm test" }, MINUTE, { fail: "2 tests failed" });
  yield wait(4 * MINUTE);
  yield* k.tool("Edit", { file_path: file(k, "firmware\\src\\alerts.cpp") });
  k.file("firmware/src/alerts.cpp", 64, 0, "added");
  yield* k.tool("Bash", { command: "npm test" }, MINUTE);
  yield* k.commit("Add the dry-soil alert rules");
  k.stop("Alert rules are done and committed.");
  yield wait(25 * MINUTE);
  k.prompt("Go on with the weekly chart");
  k.todos([["Read the firmware", "completed"], ["Alert rules", "completed"], ["Weekly chart", "in_progress"], ["Tests", "pending"], ["Report", "pending"]]);
  yield* wave(k, 8, 14, 2 * MINUTE, 3);
  k.grow(34, 420, 80);
  k.file("src/pages/home.ts", 210, 41);
  k.denied("Bash", { command: "git push --force origin main" }, "pushing is not allowed in this session");
  yield* k.tool("Bash", { command: "npm test" }, MINUTE);
  yield* k.commit("Draw the weekly chart");
  yield wait(20 * MINUTE);
  yield* wave(k, 22, 12, 2 * MINUTE);
  k.status({ context: 91, five: 88, seven: 44 });
  k.compact(27);
  yield* wave(k, 34, 6, 2 * MINUTE);
  const resets = k.now() + 52 * MINUTE;
  k.limitHit(resets);
  yield wait(52 * MINUTE);
  k.limitResumed();
  yield wait(2 * MINUTE);
  k.prompt("Finish the tests, then the report");
  k.todos([["Read the firmware", "completed"], ["Alert rules", "completed"], ["Weekly chart", "completed"], ["Tests", "in_progress"], ["Report", "pending"]]);
  yield* wave(k, 40, 14, 3 * MINUTE, 9);
  k.grow(21, 260, 30);
  k.file("tests/alerts.test.ts", 188, 0, "added");
  yield* k.tool("Bash", { command: "npm test" }, MINUTE, { fail: "1 test failed" });
  yield* k.tool("Edit", { file_path: file(k, "tests\\alerts.test.ts") });
  yield* k.tool("Bash", { command: "npm test" }, MINUTE);
  yield* k.commit("Test the alert rules");
  yield* wave(k, 54, 6, 2 * MINUTE);
  yield* k.tool("Write", { file_path: file(k, "NIGHT_REPORT.md") });
  k.file("NIGHT_REPORT.md", 42, 0, "added");
  k.facts.reports.push(file(k, "NIGHT_REPORT.md"));
  yield* k.commit("Write the night report");
  k.todos([["Read the firmware", "completed"], ["Alert rules", "completed"], ["Weekly chart", "completed"], ["Tests", "completed"], ["Report", "completed"]]);
  k.stop("The alert feature is finished, tested and committed. See NIGHT_REPORT.md.");
}

/** After a script: the session waits, and answers any further prompt briefly. */
export function* followUp(k: Kit): Script {
  for (;;) {
    const text = (yield { type: "prompt" }) as string;
    k.prompt(text);
    yield wait(SECOND);
    yield* k.tool("Read", { file_path: file(k, "README.md") });
    k.grow(3);
    k.stop("Done. Tell me what to do next.");
  }
}

export const SCENARIOS: Record<ScenarioName, (k: Kit, prompt?: string) => Script> = { simple, subagents, permission, question, plan, limit, error, compaction, night, starting, mcp };

export const header = (folder: string, model: string): string[] => [`${paint.magenta("✻")} ${paint.bold("Claude Code")} ${paint.dim("(simulation)")}`, paint.dim(`  ${model} · ${folder}`)];
