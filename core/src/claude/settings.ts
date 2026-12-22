// Builds what SZPShell hands to Claude Code for ONE session: a settings file (hooks and status
// line) and the argument array. Nothing here touches the user's own settings (SPEC 8.2).
// The method is the one proven in docs/PROOFS.md (e) and (f).
import type { NewSessionOptions } from "../types";

/** Events that only inform: asynchronous, short time-out, can never slow a session. */
export const INFO_EVENTS = [
  "SessionStart",
  "UserPromptSubmit",
  "PreToolUse",
  "PostToolUse",
  "PostToolUseFailure",
  "PermissionDenied",
  "Notification",
  "SubagentStart",
  "SubagentStop",
  "Stop",
  "StopFailure",
  "PreCompact",
  "PostCompact",
  "SessionEnd",
  "TaskCreated",
  "TaskCompleted",
  "Interrupt",
] as const;

export interface BridgeTarget {
  port: number;
  /** File holding the line `X-SZP-Token: <token>`. The token never appears on a command line. */
  headerFile: string;
  /** Git Bash runs hook commands when installed, otherwise PowerShell. */
  shell: "bash" | "powershell";
  /** For `claude` typed by hand: the terminal whose settings file this is, sent with every message. */
  terminal?: string;
}

const forward = (path: string) => path.replace(/\\/g, "/");

/** One argument for the hook's shell. In PowerShell an unquoted `@` is splatting; in both, a user name may hold spaces. */
function quoted(shell: BridgeTarget["shell"], value: string): string {
  return `'${value.replace(/'/g, shell === "bash" ? `'\\''` : "''")}'`;
}

function curl(target: BridgeTarget, route: string, seconds: number): string {
  // On Windows a refused local connection is retried for about 2 s: cap the wait so a closed
  // SZPShell costs a session nothing noticeable.
  const q = (value: string) => quoted(target.shell, value);
  const marker = target.terminal ? `?t=${target.terminal.replace(/[^A-Za-z0-9-]/g, "")}` : "";
  const base = `curl.exe -s --connect-timeout 0.3 -m ${seconds} -H ${q(`@${forward(target.headerFile)}`)} -H ${q("Content-Type: application/json")} --data-binary ${q("@-")} ${q(`http://127.0.0.1:${target.port}${route}${marker}`)}`;
  // A closed SZPShell must stay invisible: the command always succeeds.
  return target.shell === "bash" ? `${base} || true` : `${base}; exit 0`;
}

export interface GeneratedSettings {
  hooks: Record<string, Array<{ hooks: Array<Record<string, unknown>> }>>;
  statusLine: { type: "command"; command: string };
}

export function buildClaudeSettings(target: BridgeTarget): GeneratedSettings {
  const hooks: GeneratedSettings["hooks"] = {};
  for (const event of INFO_EVENTS) {
    hooks[event] = [{ hooks: [{ type: "command", shell: target.shell, command: curl(target, "/hook", 2), timeout: 7, async: true }] }];
  }
  // The only hook Claude Code waits for. No answer (closed app, time-out) leaves its own dialog waiting.
  hooks.PermissionRequest = [{ hooks: [{ type: "command", shell: target.shell, command: curl(target, "/hook", 86000), timeout: 86400 }] }];
  return { hooks, statusLine: { type: "command", command: curl(target, "/statusline", 3) } };
}

// Never starting with "-": a value must not be read as an option.
const MODELS = /^[A-Za-z0-9][A-Za-z0-9._\-[\]]{0,79}$/;
const SESSION_ID = /^[A-Za-z0-9][A-Za-z0-9._-]{0,99}$/;
const EFFORTS = ["low", "medium", "high", "xhigh", "max"];
const MODES = ["default", "acceptEdits", "plan", "auto"];

/** Argument array for `claude`. Unknown or unsafe values are left out, never passed on. */
export function buildClaudeArgs(options: NewSessionOptions, settingsFile: string | null, sessionId: string | null): string[] {
  const args: string[] = [];
  if (settingsFile) args.push("--settings", settingsFile);
  if (options.resumeId && SESSION_ID.test(options.resumeId)) {
    args.push("--resume", options.resumeId);
    // A copy may be given its id in advance, so that its card exists before the first event.
    if (options.fork) args.push("--fork-session", ...(sessionId ? ["--session-id", sessionId] : []));
  } else if (sessionId) args.push("--session-id", sessionId);
  if (options.model && MODELS.test(options.model)) args.push("--model", options.model);
  if (options.effort && EFFORTS.includes(options.effort)) args.push("--effort", options.effort);
  // bypassPermissions is never offered (SPEC 8.6).
  if (MODES.includes(options.mode)) args.push("--permission-mode", options.mode);
  const name = (options.name ?? "").replace(/[\u0000-\u001f\u007f]/g, "").trim();
  if (name) args.push("--name", name.slice(0, 120));
  const prompt = (options.prompt ?? "").trim();
  // A prompt beginning with "-" would be read as an option (one of them skips every permission).
  if (prompt) args.push(prompt.startsWith("-") ? ` ${prompt}` : prompt);
  return args;
}

/** The command as the user would type it, for display before starting. */
export function displayCommand(args: string[]): string {
  const quote = (a: string) => (/^[A-Za-z0-9._\-/:=\\]+$/.test(a) ? a : `"${a.replace(/(["\\$`])/g, "\\$1")}"`);
  const shown: string[] = [];
  for (let i = 0; i < args.length; i++) {
    // The generated settings file and session id are SZPShell's own plumbing.
    if (args[i] === "--settings" || args[i] === "--session-id") {
      i++;
      continue;
    }
    shown.push(quote(args[i]!));
  }
  return ["claude", ...shown].join(" ");
}
