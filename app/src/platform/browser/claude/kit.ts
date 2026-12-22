// What a scenario is written with: one call per thing Claude Code would report.
import type { ClaudeCommit, ClaudeFileChange } from "@szpshell/core/types";
import type { Answer, Engine, Facts, Run, Screen, Script } from "./engine";

const E = "\x1b[";
export const paint = {
  red: (s: string) => `${E}31m${s}${E}0m`,
  green: (s: string) => `${E}32m${s}${E}0m`,
  yellow: (s: string) => `${E}33m${s}${E}0m`,
  blue: (s: string) => `${E}34m${s}${E}0m`,
  magenta: (s: string) => `${E}35m${s}${E}0m`,
  bold: (s: string) => `${E}1m${s}${E}0m`,
  dim: (s: string) => `${E}90m${s}${E}0m`,
};

export const SECOND = 1000;
export const MINUTE = 60 * SECOND;
export const HOUR = 60 * MINUTE;

type Input = Record<string, unknown>;

export class Kit {
  private counter = 0;
  private readonly agents = new Map<string, string>();
  readonly facts: Facts = { files: [], commits: [], reports: [] };
  private context = 8;
  private added = 0;
  private removed = 0;
  model = "Sonnet 5.5";
  effort = "high";
  mode = "default";
  name: string | null = null;

  constructor(
    private readonly engine: Engine,
    readonly id: string,
    readonly folder: string,
    readonly run: Run,
    readonly screen: Screen,
  ) {}

  now(): number {
    return this.run.now();
  }

  private hook(event: string, data: Input = {}, requestId?: string): void {
    this.engine.hook(this.id, { hook_event_name: event, cwd: this.folder, permission_mode: this.mode, effort: { level: this.effort }, ...data }, this.now(), requestId);
  }

  private next(prefix: string): string {
    return `${prefix}-${this.id}-${++this.counter}`;
  }

  /** The status line: context, lines, model and, when given, the account's limits. */
  status(extra: { context?: number; five?: number; seven?: number; fiveResets?: number; sevenResets?: number } = {}): void {
    if (extra.context !== undefined) this.context = extra.context;
    const limit = (used: number, resets: number) => ({ used_percentage: used, resets_at: Math.round(resets / 1000) });
    this.engine.status(
      this.id,
      {
        cwd: this.folder,
        model: { display_name: this.model },
        effort: { level: this.effort },
        ...(this.name ? { session_name: this.name } : {}),
        context_window: { used_percentage: this.context },
        cost: { total_lines_added: this.added, total_lines_removed: this.removed },
        ...(extra.five !== undefined
          ? { rate_limits: { five_hour: limit(extra.five, extra.fiveResets ?? this.now() + 2 * HOUR), seven_day: limit(extra.seven ?? 31, extra.sevenResets ?? this.now() + 50 * HOUR) } }
          : {}),
      },
      this.now(),
    );
  }

  grow(context: number, added = 0, removed = 0): void {
    this.added += added;
    this.removed += removed;
    this.status({ context: Math.min(99, this.context + context) });
  }

  start(source = "startup"): void {
    this.hook("SessionStart", { source, model: this.model });
    this.status();
  }

  prompt(text: string): void {
    this.screen.say(["", `${paint.dim(">")} ${text}`, ""]);
    this.hook("UserPromptSubmit", { prompt: text, prompt_id: this.next("p") });
  }

  private line(tool: string, input: Input): string {
    const what = String(input["command"] ?? input["file_path"] ?? input["pattern"] ?? input["description"] ?? "").replace(/^.*[\\/](?=[^\\/]+$)/, input["command"] ? "$&" : "");
    return `${paint.green("●")} ${paint.bold(tool)}(${what.length > 68 ? `${what.slice(0, 67)}…` : what})`;
  }

  /** A tool call that starts and, after `ms`, succeeds or fails. `agent` marks a subagent's own call. */
  *tool(tool: string, input: Input, ms = 2 * SECOND, options: { fail?: string; agent?: string } = {}): Script {
    const id = this.next("tu");
    const sub = options.agent ? { agent_id: options.agent } : {};
    if (!options.agent) this.screen.say([this.line(tool, input)]);
    this.hook("PreToolUse", { tool_name: tool, tool_input: input, tool_use_id: id, ...sub });
    yield { type: "wait", ms };
    this.hook(options.fail ? "PostToolUseFailure" : "PostToolUse", { tool_name: tool, tool_input: input, tool_use_id: id, duration_ms: ms, ...(options.fail ? { error: options.fail } : {}), ...sub });
    if (!options.agent && options.fail) this.screen.say([`  ${paint.red(`└ ${options.fail}`)}`]);
  }

  /** Starts a subagent and returns its id. */
  agent(type: string, task: string, parent?: string): { id: string; input: Input } {
    const id = this.next("agent");
    const input = { subagent_type: type, description: task, prompt: task };
    if (!parent) this.screen.say([`${paint.blue("●")} ${paint.bold("Task")}(${task})`]);
    this.hook("PreToolUse", { tool_name: "Agent", tool_input: input, tool_use_id: `use-${id}`, ...(parent ? { agent_id: parent } : {}) });
    this.hook("SubagentStart", { agent_id: id, agent_type: type });
    this.agents.set(id, type);
    return { id, input };
  }

  /** A subagent ends: a failing `Agent` call is what says that it failed. */
  agentEnd(agent: { id: string; input: Input }, message: string, failed = false): void {
    const type = String(agent.input["subagent_type"]);
    this.agents.delete(agent.id);
    if (failed) this.hook("PostToolUseFailure", { tool_name: "Agent", tool_input: agent.input, tool_use_id: `use-${agent.id}`, error: message });
    this.hook("SubagentStop", { agent_id: agent.id, agent_type: type, last_assistant_message: message });
    if (!failed) this.hook("PostToolUse", { tool_name: "Agent", tool_input: agent.input, tool_use_id: `use-${agent.id}`, duration_ms: 1000 });
  }

  /** A permission dialog: in the terminal and on the card at once. */
  *permission(tool: string, input: Input, ms = 2 * SECOND): Script {
    const id = this.next("tu");
    const requestId = this.next("req");
    this.screen.say([this.line(tool, input)]);
    this.hook("PreToolUse", { tool_name: tool, tool_input: input, tool_use_id: id });
    this.screen.say([
      "",
      paint.yellow(`  ${tool} command needs your permission`),
      ...String(input["command"] ?? input["file_path"] ?? JSON.stringify(input)).split("\n").map((l) => `    ${l}`),
      "",
      `  ${paint.bold("1.")} Yes`,
      `  ${paint.bold("3.")} No, and tell Claude what to do differently ${paint.dim("(esc)")}`,
    ]);
    this.hook("PermissionRequest", { tool_name: tool, tool_input: input }, requestId);
    const answer = (yield { type: "answer", requestId, plain: true }) as Answer;
    if (!answer.allowed) {
      this.screen.say([`  ${paint.red("└ Refused")}${answer.message ? `: ${answer.message}` : ""}`]);
      // Refusing in the terminal interrupts the turn; refusing on the card lets Claude go on.
      if (answer.by === "terminal") this.hook("Interrupt", { source: "user", reason: "permission_denied" });
      return;
    }
    yield { type: "wait", ms };
    this.hook("PostToolUse", { tool_name: tool, tool_input: input, tool_use_id: id, duration_ms: ms });
  }

  *question(question: string, options: string[]): Script {
    const input = { questions: [{ question, header: "Choice", options: options.map((label) => ({ label })), multiSelect: false }] };
    const id = this.next("tu");
    this.hook("PreToolUse", { tool_name: "AskUserQuestion", tool_input: input, tool_use_id: id });
    this.screen.say(["", paint.magenta(`  ${question}`), ...options.map((o, i) => `  ${paint.bold(`${i + 1}.`)} ${o}`)]);
    const chosen = (yield { type: "choice" }) as number;
    this.screen.say([`  ${paint.green("└")} ${options[chosen - 1] ?? options[0]}`]);
    this.hook("PostToolUse", { tool_name: "AskUserQuestion", tool_input: input, tool_use_id: id });
  }

  *plan(plan: string): Script {
    const input = { plan };
    const id = this.next("tu");
    const requestId = this.next("req");
    this.hook("PreToolUse", { tool_name: "ExitPlanMode", tool_input: input, tool_use_id: id });
    this.screen.say(["", paint.bold("  Ready to code?"), ...plan.split("\n").map((l) => `  ${l}`), "", `  ${paint.bold("1.")} Yes, proceed`, `  ${paint.bold("3.")} No, keep planning ${paint.dim("(esc)")}`]);
    this.hook("PermissionRequest", { tool_name: "ExitPlanMode", tool_input: input }, requestId);
    const answer = (yield { type: "answer", requestId, plain: true }) as Answer;
    if (!answer.allowed) return void this.hook("Interrupt", { source: "user", reason: "permission_denied" });
    this.mode = "acceptEdits";
    this.hook("PostToolUse", { tool_name: "ExitPlanMode", tool_input: input, tool_use_id: id });
  }

  todos(items: Array<[string, "pending" | "in_progress" | "completed"]>): void {
    this.hook("PreToolUse", { tool_name: "TodoWrite", tool_input: { todos: items.map(([content, status], i) => ({ id: String(i + 1), content, status })) }, tool_use_id: this.next("tu") });
  }

  denied(tool: string, input: Input, reason: string): void {
    this.screen.say([this.line(tool, input), `  ${paint.red(`└ Denied: ${reason}`)}`]);
    this.hook("PermissionDenied", { tool_name: tool, tool_input: input, reason, tool_use_id: this.next("tu") });
  }

  compact(after: number): void {
    this.hook("PreCompact", { trigger: "auto" });
    this.screen.say([paint.dim("✻ Conversation compacted")]);
    this.hook("PostCompact", { trigger: "auto" });
    this.status({ context: after });
  }

  limitHit(resetsAt: number): void {
    this.status({ five: 100, fiveResets: resetsAt, seven: 46 });
    this.screen.say([paint.yellow("  Usage limit reached. Continuing when it resets.")]);
    this.hook("StopFailure", { error: "rate_limit", error_details: "5-hour limit reached" });
    // The status line is drawn again at once, with the reset time the card shows.
    this.status({ five: 100, fiveResets: resetsAt, seven: 46 });
  }

  limitResumed(): void {
    this.status({ five: 3, seven: 46, fiveResets: this.now() + 5 * HOUR });
    this.screen.say([paint.dim("✻ Usage limit reset, continuing")]);
    this.hook("Notification", { notification_type: "quota_auto_resume_fired", message: "Resumed after the usage limit" });
  }

  stop(message: string): void {
    this.screen.say(["", `${paint.green("●")} ${message}`, ""]);
    this.hook("Stop", { last_assistant_message: message, stop_hook_active: false });
  }

  fail(error: string, details: string): void {
    this.screen.say([paint.red(`  API error: ${details}`)]);
    this.hook("StopFailure", { error, error_details: details });
  }

  interrupt(): void {
    this.screen.say([paint.yellow("  Interrupted")]);
    // Esc also stops the subagents that were at work.
    for (const [id, type] of this.agents) this.hook("SubagentStop", { agent_id: id, agent_type: type, last_assistant_message: "Stopped with the session." });
    this.agents.clear();
    this.hook("Interrupt", { source: "user", reason: "user" });
  }

  end(): void {
    this.hook("SessionEnd", { reason: "prompt_input_exit" });
  }

  file(path: string, added: number, removed: number, status: ClaudeFileChange["status"] = "modified"): void {
    const known = this.facts.files.find((f) => f.path === path);
    if (known) Object.assign(known, { added: (known.added ?? 0) + added, removed: (known.removed ?? 0) + removed });
    else this.facts.files.push({ path, added, removed, status });
  }

  *commit(subject: string): Script {
    const hash = (0x1a2b3c + this.facts.commits.length * 0x1f3d7).toString(16).slice(0, 7);
    yield* this.tool("Bash", { command: `git commit -am "${subject}"` }, SECOND);
    const commit: ClaudeCommit = { hash, subject, time: this.now() };
    this.facts.commits.push(commit);
  }
}
