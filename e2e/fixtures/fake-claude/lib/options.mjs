// Command line and settings of the fake: the same shape as `claude` (docs/CLAUDE_CODE_NOTES.md).
import { randomUUID } from "node:crypto";
import { readFileSync } from "node:fs";

const WITH_VALUE = new Set(["--settings", "--model", "--effort", "--permission-mode", "--name", "--session-id", "--scenario", "--resume"]);

export function parseArguments(argv) {
  const options = { flags: {}, prompt: null, command: null };
  if (argv[0] === "agents") {
    options.command = "agents";
    return options;
  }
  for (let i = 0; i < argv.length; i++) {
    const argument = argv[i];
    const equals = argument.startsWith("--") ? argument.indexOf("=") : -1;
    const name = equals > 0 ? argument.slice(0, equals) : argument;
    if (WITH_VALUE.has(name)) options.flags[name.slice(2)] = equals > 0 ? argument.slice(equals + 1) : (argv[++i] ?? "");
    else if (name === "--fork-session") options.flags.fork = true;
    else if (name === "--version" || name === "-v") options.command = "version";
    else if (name.startsWith("-")) options.flags[name.replace(/^-+/, "")] = true;
    else options.prompt = argument;
  }
  return options;
}

/** `--settings` takes a file or inline JSON. A file that cannot be read is an error, as for the real one. */
export function readSettings(value) {
  if (!value) return {};
  const text = value.trimStart().startsWith("{") ? value : readFileSync(value, "utf8");
  return JSON.parse(text);
}

const MODELS = {
  haiku: ["claude-haiku-5-5", "Haiku 5.5"],
  sonnet: ["claude-sonnet-5-6", "Sonnet 5.6"],
  opus: ["claude-opus-5-5", "Opus 5.5"],
};

export function sessionFrom(options, settings) {
  const { flags } = options;
  const alias = flags.model || settings.model || "sonnet";
  const [modelId, modelName] = MODELS[alias] ?? [alias, alias];
  const resumed = flags.resume && flags.resume !== true ? flags.resume : null;
  return {
    id: flags["session-id"] || (resumed && !flags.fork ? resumed : randomUUID()),
    source: resumed ? (flags.fork ? "fork" : "resume") : "startup",
    modelId,
    modelName,
    effort: flags.effort || "medium",
    mode: flags["permission-mode"] || "default",
    name: flags.name || null,
  };
}
