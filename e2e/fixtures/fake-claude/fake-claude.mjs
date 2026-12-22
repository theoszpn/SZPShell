// Stands in for Claude Code in tests (SPEC 14.4). Started like the real one:
//   fake-claude --settings <file> [--model …] [--permission-mode …] [--name …] [--session-id …] [--resume …] ["prompt"]
// FAKE_CLAUDE_SCENARIO (or --scenario), FAKE_CLAUDE_SPEED (1 = real time), FAKE_CLAUDE_FACTS (file
// describing what was done), FAKE_CLAUDE_NIGHT_END (clean|question), FAKE_CLAUDE_CONFIG_DIR (writes a
// transcript there), FAKE_CLAUDE_AGENTS (JSON file answered to `agents --json`).
import { readFileSync } from "node:fs";
import { Facts } from "./lib/facts.mjs";
import { endAll } from "./lib/hooks.mjs";
import { parseArguments, readSettings, sessionFrom } from "./lib/options.mjs";
import { followUp, SCENARIOS } from "./lib/scenarios.mjs";
import { Interrupted, Session } from "./lib/session.mjs";
import { bold, dim, Screen } from "./lib/ui.mjs";

const options = parseArguments(process.argv.slice(2));
if (options.command === "version") {
  console.log("2.1.355 (Claude Code)");
  process.exit(0);
}
if (options.command === "agents") {
  console.log(process.env.FAKE_CLAUDE_AGENTS ? readFileSync(process.env.FAKE_CLAUDE_AGENTS, "utf8") : "[]");
  process.exit(0);
}

const scenarioName = options.flags.scenario || process.env.FAKE_CLAUDE_SCENARIO || "simple";
const scenario = SCENARIOS[scenarioName];
let settings;
try {
  settings = readSettings(options.flags.settings);
} catch (error) {
  console.error(`Error: cannot read settings: ${error.message}`);
  process.exit(1);
}
if (!scenario) {
  console.error(`Unknown scenario "${scenarioName}" (${Object.keys(SCENARIOS).join(", ")})`);
  process.exit(2);
}

const cwd = process.cwd();
const info = sessionFrom(options, settings);
const facts = new Facts(process.env.FAKE_CLAUDE_FACTS ?? null, { scenario: scenarioName, sessionId: info.id, cwd, argv: process.argv.slice(2) });
const screen = new Screen();
const speed = Math.max(0.01, Number(process.env.FAKE_CLAUDE_SPEED) || 1);
const session = new Session({ info, settings, screen, facts, speed, cwd });

const queue = [];
let busy = false;
let started = false;
let firstDone = false;
let ending = false;
let lastCtrlC = 0;

async function quit(reason, code = 0) {
  if (ending) return;
  ending = true;
  if (busy) session.abort.abort();
  await session.end(reason);
  endAll();
  screen.draw();
  process.stdout.write("\x1b[?2004l\r\n", () => process.exit(code));
}

async function pump() {
  if (busy || ending || !started) return;
  busy = true;
  while (queue.length > 0 && !ending) {
    const prompt = queue.shift();
    // An Esc that arrived as the previous turn was finishing must not cancel this one.
    if (session.abort.signal.aborted) session.abort = new AbortController();
    try {
      await session.prompt(prompt);
      if (firstDone) await followUp(session, prompt);
      else {
        firstDone = true;
        await scenario(session, prompt, process.env.FAKE_CLAUDE_NIGHT_END || "clean");
      }
    } catch (error) {
      if (!(error instanceof Interrupted)) throw error;
      if (!ending) await session.interrupted(error);
    }
  }
  busy = false;
}

function onKey(key) {
  if (key.name === "text") screen.setInput(screen.input + key.text);
  else if (key.name === "backspace") screen.setInput(screen.input.slice(0, -1));
  else if (key.name === "escape") {
    if (busy) session.interrupt();
    else screen.setInput("");
  } else if (key.name === "ctrl-c") {
    if (busy) session.interrupt();
    else if (screen.input) screen.setInput("");
    else if (Date.now() - lastCtrlC < 2000) void quit("prompt_input_exit");
    else {
      lastCtrlC = Date.now();
      screen.print(dim("Press Ctrl-C again to exit"));
    }
  } else if (key.name === "enter") {
    // A trailing backslash continues the line, as in Claude Code.
    if (screen.input.endsWith("\\")) return screen.setInput(`${screen.input.slice(0, -1)}\n`);
    const text = screen.input.trim();
    screen.setInput("");
    if (text === "/exit" || text === "/quit") void quit("prompt_input_exit");
    else if (text) {
      queue.push(text);
      void pump();
    }
  }
}

if (process.stdin.isTTY) process.stdin.setRawMode(true);
process.stdin.setEncoding("utf8");
process.stdin.on("data", (chunk) => session.type(chunk, onKey));
process.stdin.on("error", () => {});
for (const signal of ["SIGINT", "SIGHUP", "SIGTERM", "SIGBREAK"]) process.on(signal, () => void quit("other"));
process.on("exit", endAll);
process.stdout.write("\x1b[?2004h");
screen.print(`${bold("Claude Code (fake)")} v2.1.355\n${info.modelName} · test stand-in, scenario "${scenarioName}"\n${cwd}`);
await session.start();
started = true;
if (options.prompt) queue.push(options.prompt);
void pump();
