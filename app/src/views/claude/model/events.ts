// What a recorded event says, in the language on screen. It is built from the event's type and safe
// details; the stored label is English and is only read for what the details do not hold.
import type { ClaudeEvent, ClaudeEventType } from "@szpshell/core/types";
import { t } from "../../../i18n";
import { baseName } from "../../../lib/paths";
import { errorText } from "./words";

/** The English verb each kind of tool is stored with (core/claude/actions.ts). */
const VERBS = [
  { tools: ["Bash", "PowerShell"], prefix: "Run", key: "run", name: "command" },
  { tools: ["Write"], prefix: "Write", key: "write", name: "file" },
  { tools: ["Edit", "MultiEdit", "NotebookEdit"], prefix: "Edit", key: "edit", name: "file" },
  { tools: ["Read"], prefix: "Read", key: "read", name: "file" },
  { tools: ["Glob", "Grep"], prefix: "Search", key: "search", name: "what" },
  { tools: ["WebFetch", "WebSearch"], prefix: "Web", key: "web", name: "what" },
  { tools: ["Agent", "Task"], prefix: "Start agent:", key: "agent", name: "what" },
] as const;

const WHOLE: Record<string, string> = { "Update the task list": "tasks", "Ask a question": "question", "Present a plan": "plan" };

/**
 * A tool call in words. `tool` narrows what the label may mean; without it (a subagent's last action)
 * the label's own beginning says. An unknown shape is shown as it was stored.
 */
export function actionText(label: string, tool?: string, details: ClaudeEvent["details"] = {}): string {
  const whole = WHOLE[label];
  if (whole) return t(`claude.event.action.${whole}`);
  const verb = VERBS.find((v) => (tool ? (v.tools as readonly string[]).includes(tool) : label.startsWith(`${v.prefix} `)));
  if (!verb) return label;
  const rest = label.startsWith(`${verb.prefix} `) ? label.slice(verb.prefix.length + 1) : label === verb.prefix ? "" : null;
  const from = verb.name === "command" ? details.command : verb.name === "file" && details.path ? baseName(details.path) : undefined;
  const value = from || rest;
  // A label that is only the tool's name (an answer given on a card) stays as it is.
  return value ? t(`claude.event.action.${verb.key}`, { [verb.name]: value }) : label;
}

const after = (label: string, start: string) => (label.startsWith(start) ? label.slice(start.length) : label);

function sentence(event: ClaudeEvent): string {
  const { type, label, details } = event;
  const action = () => actionText(label, details.tool, details);
  const fixed = (key: string) => t(`claude.event.${key}`);
  switch (type) {
    case "session-start":
      return fixed(["resume", "clear", "compact"].includes(details.reason ?? "") ? `session-start.${details.reason}` : "session-start");
    case "session-end":
    case "limit-hit":
    case "limit-resumed":
    case "compact":
    case "interrupt":
      return fixed(type);
    case "prompt":
      return label === "Prompt" ? fixed("prompt") : label;
    case "tool":
      return action();
    case "tool-failed":
    case "permission-asked":
    case "permission-answered":
    case "permission-denied":
      return t(`claude.event.${type}`, { action: action() });
    case "question":
      return label === "Question" ? fixed("question") : label;
    case "subagent-start":
    case "subagent-stop": {
      const agent = details.agentType || "agent";
      return t(`claude.event.${type}`, { type: agent, task: after(label, `${agent}:`).trim() });
    }
    case "task":
      return t(details.ok ? "claude.event.task.done" : "claude.event.task", { subject: label === "Task" ? "" : label }).trim();
    case "stop":
      return label === "Turn finished" ? fixed("stop") : label;
    case "error":
      return details.reason === "process-exited" ? t("claude.error.process-exited") : errorText(label);
    case "test-run":
    case "commit":
      return t(`claude.event.${type}`, { command: details.command || after(label, "Run ") });
    case "notification":
    case "status":
      return label;
  }
}

/** One line for a list or a mark: what happened. */
export function eventText(event: ClaudeEvent): string {
  return sentence(event);
}

/**
 * A line of the morning summary (time and label only) read back from the events, so that it can be
 * translated. Under a heading that already says "Refused", only the action is written.
 */
export function summaryText(type: Extract<ClaudeEventType, "permission-denied" | "question" | "error">, item: { time: number; label: string }, events: ClaudeEvent[]): string {
  const event = events.find((e) => e.type === type && e.time === item.time && e.label === item.label);
  if (!event) return type === "error" ? errorText(item.label) : item.label;
  return type === "permission-denied" ? actionText(event.label, event.details.tool, event.details) : eventText(event);
}
