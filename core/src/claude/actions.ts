// Turns a tool call into plain words and into the few details that are safe to store
// (SPEC 8.2: tool name, file path, first line of a command — never contents or full output).
import { maskSecrets } from "../security/mask";
import { bag, baseName, clean, firstLine, str } from "./read";

export interface ToolWords {
  /** Translation key of the sentence: "claude.now.editing". */
  key: string;
  /** What the sentence is about: a file name, a command, a count. */
  detail: string;
  /** Short English label stored with the event: "Edit tokens.css". */
  label: string;
  path?: string;
  command?: string;
  /** Set for commands that run tests. */
  testRun?: boolean;
  /** Set for `git commit`. */
  commit?: boolean;
}

const TEST_RUN = /(?:^|[\s;&|(])(?:npm\s+(?:run\s+)?(?:test|verify|unit|e2e)[\w:-]*|npx\s+(?:vitest|jest|playwright\s+test)|pnpm\s+(?:run\s+)?test|yarn\s+test|vitest|jest|pytest|python\s+-m\s+(?:pytest|unittest)|cargo\s+test|go\s+test|dotnet\s+test|pio\s+test)\b/i;
const COMMIT = /(?:^|[\s;&|(])git\s+(?:-C\s+\S+\s+)?commit\b/i;

export function describeTool(toolName: string, input: unknown): ToolWords {
  const tool = clean(toolName, 80) || "Tool";
  const data = bag(input) ?? {};
  const file = str(data.file_path) ?? str(data.path) ?? str(data.notebook_path);
  switch (tool) {
    case "Bash":
    case "PowerShell": {
      const command = maskSecrets(firstLine(str(data.command, 20000) ?? ""));
      const full = str(data.command, 20000) ?? "";
      const testRun = TEST_RUN.test(full);
      const commit = COMMIT.test(full);
      return { key: testRun ? "claude.now.tests" : "claude.now.running", detail: command, label: `Run ${command}`.trim(), command, testRun, commit };
    }
    case "Write":
      return fileWords("claude.now.writing", "Write", file);
    case "Edit":
    case "MultiEdit":
    case "NotebookEdit":
      return fileWords("claude.now.editing", "Edit", file);
    case "Read":
      return fileWords("claude.now.reading", "Read", file);
    case "Glob":
    case "Grep": {
      const pattern = clean(str(data.pattern) ?? "", 80);
      return { key: "claude.now.searching", detail: pattern, label: `Search ${pattern}`.trim() };
    }
    case "WebFetch":
    case "WebSearch": {
      const what = clean(str(data.url) ?? str(data.query) ?? "", 120);
      return { key: "claude.now.web", detail: what, label: `Web ${what}`.trim() };
    }
    case "Agent":
    case "Task": {
      const task = clean(str(data.description) ?? firstLine(str(data.prompt) ?? ""), 120);
      return { key: "claude.now.startingAgent", detail: task, label: `Start agent: ${task}` };
    }
    case "TodoWrite":
    case "TaskCreate":
    case "TaskUpdate":
      return { key: "claude.now.planning", detail: "", label: "Update the task list" };
    case "AskUserQuestion":
      return { key: "claude.now.asking", detail: "", label: "Ask a question" };
    case "ExitPlanMode":
      return { key: "claude.now.plan", detail: "", label: "Present a plan" };
    default:
      return { key: "claude.now.tool", detail: tool, label: tool };
  }
}

function fileWords(key: string, verb: string, file: string | null): ToolWords {
  const path = file ? clean(file, 500) : undefined;
  const name = path ? baseName(path) : "";
  return { key, detail: name, label: `${verb} ${name}`.trim(), path };
}

/** Tools whose request is fully described by one field. Anything else is shown whole. */
const SHOWN_BY: Record<string, string[]> = {
  Bash: ["command"],
  PowerShell: ["command"],
  Write: ["file_path"],
  Edit: ["file_path"],
  MultiEdit: ["file_path"],
  NotebookEdit: ["notebook_path"],
  Read: ["file_path"],
  WebFetch: ["url"],
  WebSearch: ["query"],
};
const MAX_DETAIL = 60000;
/** Fields that describe a request without changing what it does. */
const QUIET_KEYS = new Set(["description", "timeout", "content", "old_string", "new_string", "replace_all", "offset", "limit", "pages", "prompt", "allowed_domains", "blocked_domains", "edits", "new_source", "cell_id", "cell_type", "edit_mode", "run_in_background"]);

/**
 * What a permission request asks for, for the card. Secrets stay: the user must see what he approves.
 * `complete` is false when the text had to be cut: such a request must not be answerable from a card.
 */
export function permissionDetail(toolName: string, input: unknown): { text: string; complete: boolean } {
  const data = bag(input) ?? {};
  const field = SHOWN_BY[toolName]?.find((f) => typeof data[f] === "string");
  let raw: string;
  if (field !== undefined) {
    raw = (data[field] as string).replace(/\r\n/g, "\n");
    // Options that change how the tool runs are part of what is approved.
    const extra = Object.keys(data).filter((k) => k !== field && !QUIET_KEYS.has(k) && (data[k] === true || typeof data[k] === "number"));
    if (extra.length > 0) raw += `\n\n${extra.map((k) => `${k}: ${String(data[k])}`).join("\n")}`;
  }
  else {
    // An unknown tool (MCP and others): every argument matters, so all of them are shown.
    try {
      raw = JSON.stringify(data, null, 2) ?? "";
    } catch {
      raw = "";
    }
    if (raw === "" || raw === "{}") raw = clean(toolName, 80);
  }
  const text = clean(raw, MAX_DETAIL);
  return { text, complete: raw.trim().length <= MAX_DETAIL && raw.trim() !== "" };
}
