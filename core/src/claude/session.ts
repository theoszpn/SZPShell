// The session model: one Claude Code session rebuilt from its hook events and status lines.
// Pure and tolerant: events may be missing, repeated, late or hostile (SPEC 8.1, 14.2).
// The rules for states are SPEC 8.3; what each event carries is docs/CLAUDE_CODE_NOTES.md.
import type {
  ClaudeEvent,
  ClaudeEventType,
  ClaudeLimits,
  ClaudePermissionMode,
  ClaudeSession,
  ClaudeState,
  ClaudeSubagent,
  ClaudeTask,
  PendingRequest,
  Timed,
} from "../types";
import { describeTool, permissionDetail } from "./actions";
import { bag, clean, firstLine, hashOf, list, num, str, type Bag } from "./read";

/** Book-keeping that is not shown: kept beside the session. */
export interface SessionMemo {
  /** Keys of recent events, to drop repeats. */
  seen: string[];
  /** Agent tool calls waiting for their SubagentStart, oldest first. */
  agentCalls: Array<{ type: string; task: string; parentId: string | null; at: number }>;
  /** Pending request id → what it waits on. */
  waiting: Record<string, { agent: string; tool: string; input: string }>;
  /** A Stop arrived while subagents still ran: the session is done when the last one ends. */
  stopSeen: boolean;
  nextId: number;
}

export interface Tracked {
  session: ClaudeSession;
  memo: SessionMemo;
}

export type Effect =
  | { type: "request-opened"; request: PendingRequest }
  /** `terminal`: answered in the terminal. `gone`: the session moved on or ended. */
  | { type: "request-closed"; requestId: string; by: "terminal" | "gone" };

export interface Applied {
  tracked: Tracked;
  events: ClaudeEvent[];
  effects: Effect[];
}

const MODES: ClaudePermissionMode[] = ["default", "acceptEdits", "plan", "auto", "dontAsk", "bypassPermissions"];
const MAX_SUBAGENTS = 400;

export function newSession(id: string, folder: string, now: number, source: ClaudeSession["source"] = "connected"): Tracked {
  return {
    session: {
      id,
      folder,
      name: null,
      source,
      terminalId: null,
      state: { value: "starting", updatedAt: now },
      waitingReason: null,
      pending: [],
      now: null,
      lastMessage: null,
      model: null,
      effort: null,
      mode: null,
      context: null,
      goal: null,
      tasks: null,
      subagents: [],
      linesAdded: null,
      linesRemoved: null,
      startedAt: now,
      endedAt: null,
      limitResetsAt: null,
      lastError: null,
      transcriptPath: null,
      lastPrompt: null,
      night: false,
    },
    memo: { seen: [], agentCalls: [], waiting: {}, stopSeen: false, nextId: 1 },
  };
}

/** Session id of a hook or status line message, or null when it is unusable. */
export function sessionIdOf(raw: unknown): string | null {
  const id = str(bag(raw)?.session_id, 100);
  return id !== null && /^[A-Za-z0-9._-]{1,100}$/.test(id) ? id : null;
}

/** Order for lists: Needs you first (SPEC 8.3). */
export function attentionRank(state: ClaudeState): number {
  return ["needs-you", "error", "waiting-limit", "working", "starting", "done", "ended"].indexOf(state);
}

function timed<T>(value: T, now: number): Timed<T> {
  return { value, updatedAt: now };
}

function runningAgents(session: ClaudeSession): ClaudeSubagent[] {
  return session.subagents.filter((a) => a.state === "running");
}

function setState(session: ClaudeSession, state: ClaudeState, now: number): void {
  session.state = timed(state, now);
  if (state !== "needs-you") session.waitingReason = null;
  if (state !== "waiting-limit") session.limitResetsAt = null;
}

/** State when nothing is asked: Working while anything runs, else Done. */
function settle(t: Tracked, now: number): void {
  const s = t.session;
  if (s.state.value === "ended") return;
  if (s.pending.length > 0) {
    setState(s, "needs-you", now);
    s.waitingReason = s.pending[0]!.kind;
    return;
  }
  const running = runningAgents(s).length;
  if (t.memo.stopSeen) {
    if (running > 0) {
      setState(s, "working", now);
      s.now = timed({ key: "claude.now.waitingAgents", detail: String(running) }, now);
    } else {
      setState(s, "done", now);
      s.now = null;
    }
    return;
  }
  setState(s, "working", now);
}

function closePending(t: Tracked, match: (id: string) => boolean, by: "terminal" | "gone", effects: Effect[]): PendingRequest[] {
  const closed = t.session.pending.filter((p) => match(p.id));
  if (closed.length === 0) return closed;
  t.session.pending = t.session.pending.filter((p) => !match(p.id));
  for (const p of closed) {
    delete t.memo.waiting[p.id];
    effects.push({ type: "request-closed", requestId: p.id, by });
  }
  return closed;
}

function readCommon(s: ClaudeSession, data: Bag, now: number): void {
  const mode = str(data.permission_mode, 40);
  if (mode !== null && (MODES as string[]).includes(mode)) s.mode = timed(mode as ClaudePermissionMode, now);
  const effort = str(bag(data.effort)?.level, 20);
  if (effort !== null) s.effort = timed(clean(effort, 20), now);
  const model = str(data.model, 100) ?? str(bag(data.model)?.display_name, 100) ?? str(bag(data.model)?.id, 100);
  if (model !== null && model !== "") s.model = timed(clean(model, 100), now);
  const transcript = str(data.transcript_path, 1000);
  if (transcript !== null) s.transcriptPath = clean(transcript, 1000);
  const cwd = str(data.cwd, 1000);
  if (cwd !== null && s.folder === "") s.folder = clean(cwd, 1000);
}

function readTodos(input: Bag): ClaudeTask[] | null {
  const todos = list(input.todos, 200);
  if (todos.length === 0 && !Array.isArray(input.todos)) return null;
  const tasks: ClaudeTask[] = [];
  todos.forEach((item, i) => {
    const todo = bag(item);
    if (!todo) return;
    const subject = clean(str(todo.content) ?? str(todo.subject) ?? str(todo.title) ?? "", 200);
    const status = str(todo.status, 20);
    tasks.push({ id: str(todo.id, 60) ?? String(i + 1), subject, state: status === "completed" ? "completed" : status === "in_progress" ? "in_progress" : "pending" });
  });
  return tasks;
}

function readQuestions(input: Bag): PendingRequest["questions"] {
  return list(input.questions, 8)
    .map((q) => bag(q))
    .filter((q): q is Bag => q !== null)
    .map((q) => ({
      question: clean(str(q.question) ?? "", 500),
      options: list(q.options, 12)
        .map((o) => clean(str(bag(o)?.label) ?? str(o) ?? "", 200))
        .filter((o) => o !== ""),
      multi: q.multiSelect === true,
    }));
}

export interface HookContext {
  /** Id under which the server holds a synchronous hook's answer (PermissionRequest). */
  requestId?: string;
}

/**
 * Applies one hook message. Returns null when the message is unusable or a repeat.
 * `current` is null for a session never seen before.
 */
export function applyHook(current: Tracked | null, raw: unknown, now: number, context: HookContext = {}): Applied | null {
  const data = bag(raw);
  const id = sessionIdOf(raw);
  const name = str(data?.hook_event_name, 60);
  if (!data || id === null || name === null) return null;

  const t: Tracked = current
    ? { session: { ...current.session, pending: [...current.session.pending], subagents: current.session.subagents.map((a) => ({ ...a })) }, memo: { ...current.memo, seen: [...current.memo.seen], agentCalls: [...current.memo.agentCalls], waiting: { ...current.memo.waiting } } }
    : newSession(id, clean(str(data.cwd, 1000) ?? "", 1000), now);
  const s = t.session;
  const memo = t.memo;

  // Repeats: the same event delivered twice changes nothing. Events without an id of their own
  // are told apart by their content.
  const key = `${name}|${str(data.tool_use_id, 100) ?? ""}|${str(data.agent_id, 100) ?? ""}|${str(data.prompt_id, 100) ?? ""}|${hashOf([data.source, data.tool_input, data.prompt, data.message, data.error, data.reason, data.last_assistant_message, data.notification_type, data.task_id, data.task])}`;
  // These carry no id of their own: a second one in the same turn (the same command asked again, a
  // second compaction or usage limit) is a new fact, not a repeat.
  // A session that ended and is resumed lives again: what it sent in its earlier life is no repeat.
  if (name === "SessionStart" && (s.state.value === "ended" || s.state.value === "error")) memo.seen = [];
  const repeatable = ["Notification", "Stop", "StopFailure", "PreCompact", "PostCompact", "PermissionRequest", "PermissionDenied", "Interrupt"].includes(name);
  if (!repeatable && memo.seen.includes(key)) return null;
  memo.seen.push(key);
  if (memo.seen.length > 300) memo.seen.splice(0, memo.seen.length - 300);

  if (s.state.value === "ended" && name !== "SessionStart") {
    // Late events after the end are stored facts, but never bring the session back to life.
    if (name === "SessionEnd") return null;
  }

  readCommon(s, data, now);
  const events: ClaudeEvent[] = [];
  const effects: Effect[] = [];
  const agentId = str(data.agent_id, 100);
  const agentKey = agentId ?? "";
  const subagent = agentId !== null ? s.subagents.find((a) => a.id === agentId) : undefined;
  const event = (type: ClaudeEventType, label: string, details: ClaudeEvent["details"] = {}) => {
    events.push({ time: now, sessionId: s.id, subagentId: agentId, type, label: clean(label, 200), details });
  };
  const alive = s.state.value !== "ended";
  // The main session moving on says nothing about a dialog one of its subagents still shows:
  // only the main agent's own requests are closed by its prompt, stop or failure.
  const mainOnly = (pid: string) => (memo.waiting[pid]?.agent ?? "") === "";

  switch (name) {
    case "SessionStart": {
      const source = str(data.source, 20) ?? "startup";
      s.endedAt = null;
      // After a compaction the turn simply goes on: requests and running work are untouched.
      if (source !== "compact") {
        memo.stopSeen = true;
        closePending(t, () => true, "gone", effects);
        s.state = timed("done", now);
        s.now = null;
        s.lastError = null;
      }
      event("session-start", `Session ${source}`, { reason: source });
      break;
    }
    case "UserPromptSubmit": {
      const prompt = str(data.prompt, 20000) ?? "";
      s.lastPrompt = firstLine(prompt, 300);
      const goal = /^\s*\/goal\s+([\s\S]+)/.exec(prompt);
      if (goal && !/^clear\s*$/i.test(goal[1]!)) s.goal = timed(clean(goal[1]!, 2000), now);
      memo.stopSeen = false;
      s.lastError = null;
      closePending(t, mainOnly, "gone", effects);
      if (alive) {
        s.now = timed({ key: "claude.now.thinking", detail: "" }, now);
        settle(t, now);
      }
      event("prompt", firstLine(prompt, 160) || "Prompt", {});
      break;
    }
    case "PreToolUse": {
      const tool = str(data.tool_name, 80) ?? "";
      const input = bag(data.tool_input) ?? {};
      const words = describeTool(tool, input);
      if (tool === "Agent" || tool === "Task") {
        memo.agentCalls.push({ type: clean(str(input.subagent_type, 80) ?? "", 80), task: words.detail, parentId: agentId, at: now });
        if (memo.agentCalls.length > 200) memo.agentCalls.shift();
      }
      if (tool === "TodoWrite") {
        const tasks = readTodos(input);
        if (tasks) s.tasks = timed(tasks, now);
      }
      if (subagent) subagent.lastAction = words.label;
      else if (alive) {
        memo.stopSeen = false;
        s.now = timed({ key: words.key, detail: words.detail }, now);
      }
      const already = s.pending.some((p) => memo.waiting[p.id]?.tool === tool && memo.waiting[p.id]?.input === hashOf(input) && memo.waiting[p.id]?.agent === agentKey);
      if (tool === "AskUserQuestion" && alive && !already) {
        // Holding this hook would hide the terminal's own dialog, so the card only shows the question.
        const request: PendingRequest = { id: `q${memo.nextId++}`, kind: "question", toolName: tool, detail: "", questions: readQuestions(input), askedAt: now, answerable: false };
        s.pending.push(request);
        memo.waiting[request.id] = { agent: agentKey, tool, input: hashOf(input) };
        effects.push({ type: "request-opened", request });
        event("question", request.questions?.[0]?.question || "Question", {});
      }
      if (alive) settle(t, now);
      break;
    }
    case "PermissionRequest": {
      const tool = str(data.tool_name, 80) ?? "";
      const input = bag(data.tool_input) ?? {};
      const inputKey = hashOf(input);
      // A question or plan already opened by PreToolUse is the same request.
      const existing = s.pending.find((p) => memo.waiting[p.id]?.tool === tool && memo.waiting[p.id]?.input === inputKey && memo.waiting[p.id]?.agent === agentKey);
      if (existing) break;
      const plan = tool === "ExitPlanMode";
      const question = tool === "AskUserQuestion";
      const shown = plan ? { text: clean(str(input.plan, 20000) ?? "", 20000), complete: true } : permissionDetail(tool, input);
      const request: PendingRequest = {
        id: context.requestId ?? `p${memo.nextId++}`,
        kind: plan ? "plan" : question ? "question" : "permission",
        toolName: clean(tool, 80),
        detail: shown.text,
        ...(question ? { questions: readQuestions(input) } : {}),
        askedAt: now,
        // Only a plain permission held by the server can be answered from a card.
        // And only when the card shows all of what would be approved.
        answerable: !plan && !question && context.requestId !== undefined && shown.complete,
      };
      if (!alive) break;
      s.pending.push(request);
      memo.waiting[request.id] = { agent: agentKey, tool, input: inputKey };
      effects.push({ type: "request-opened", request });
      settle(t, now);
      event("permission-asked", describeTool(tool, input).label, { tool: clean(tool, 80) });
      break;
    }
    case "PostToolUse":
    case "PostToolUseFailure": {
      const tool = str(data.tool_name, 80) ?? "";
      const input = bag(data.tool_input) ?? {};
      const inputKey = hashOf(input);
      const failed = name === "PostToolUseFailure";
      const words = describeTool(tool, input);
      // Still pending here means the user answered in the terminal.
      const closed = closePending(t, (pid) => memo.waiting[pid]?.tool === tool && memo.waiting[pid]?.input === inputKey && memo.waiting[pid]?.agent === agentKey, "terminal", effects);
      for (const p of closed) if (p.kind === "permission") event("permission-answered", words.label, { tool: clean(tool, 80), by: "terminal", ok: !failed });
      const details: ClaudeEvent["details"] = { tool: clean(tool, 80), ok: !failed };
      if (words.path) details.path = words.path;
      if (words.command) details.command = words.command;
      const duration = num(data.duration_ms);
      if (duration !== null) details.durationMs = duration;
      if (failed) details.message = firstLine(str(data.error, 2000) ?? "", 200);
      event(failed ? "tool-failed" : "tool", words.label, details);
      if (words.testRun) event("test-run", words.label, { command: words.command ?? "", passed: !failed });
      if (words.commit && !failed) event("commit", words.label, { command: words.command ?? "" });
      if (subagent) subagent.lastAction = words.label;
      // A failing Agent call is the only thing that says a subagent failed.
      if (failed && (tool === "Agent" || tool === "Task")) {
        const child = [...s.subagents].reverse().find((a) => a.task === words.detail && a.parentId === agentId && a.state !== "failed");
        if (child) {
          child.state = "failed";
          child.endedAt ??= now;
        }
      }
      if (alive) settle(t, now);
      break;
    }
    case "PermissionDenied": {
      const tool = str(data.tool_name, 80) ?? "";
      const words = describeTool(tool, bag(data.tool_input) ?? {});
      event("permission-denied", words.label, { tool: clean(tool, 80), by: "auto", reason: firstLine(str(data.reason, 1000) ?? "", 200) });
      break;
    }
    case "SubagentStart": {
      if (agentId === null) break;
      const type = clean(str(data.agent_type, 80) ?? "", 80);
      if (!s.subagents.some((a) => a.id === agentId)) {
        const index = memo.agentCalls.findIndex((c) => c.type === type || c.type === "");
        const call = index >= 0 ? memo.agentCalls.splice(index, 1)[0]! : memo.agentCalls.shift();
        s.subagents.push({ id: agentId, parentId: call?.parentId ?? null, type: type || "agent", task: call?.task ?? "", state: "running", startedAt: now, endedAt: null, model: null, tokens: null, lastAction: null, finalMessage: null });
        if (s.subagents.length > MAX_SUBAGENTS) s.subagents.splice(0, s.subagents.length - MAX_SUBAGENTS);
      }
      event("subagent-start", `${type || "agent"}: ${s.subagents.find((a) => a.id === agentId)?.task ?? ""}`, { agentType: type });
      if (alive) settle(t, now);
      break;
    }
    case "SubagentStop": {
      // Claude Code's own helpers stop without ever starting: not subagents of the user's task.
      if (agentId === null || !subagent) break;
      const message = str(data.last_assistant_message, 20000);
      // Whatever it was asking can no longer be answered.
      closePending(t, (pid) => memo.waiting[pid]?.agent === agentId, "gone", effects);
      if (subagent.state !== "failed") subagent.state = "done";
      subagent.endedAt = now;
      subagent.finalMessage = message !== null ? clean(message, 2000) : null;
      event("subagent-stop", `${subagent.type}: ${subagent.task}`, { agentType: subagent.type, durationMs: now - subagent.startedAt });
      if (alive) settle(t, now);
      break;
    }
    case "Stop": {
      const message = str(data.last_assistant_message, 20000);
      if (message !== null && message.trim() !== "") s.lastMessage = timed(clean(firstLine(message, 300), 300), now);
      memo.stopSeen = true;
      closePending(t, mainOnly, "gone", effects);
      if (alive) settle(t, now);
      event("stop", s.lastMessage?.value ?? "Turn finished", {});
      break;
    }
    case "StopFailure": {
      const error = clean(str(data.error, 200) ?? "unknown", 80);
      const detail = firstLine(str(data.error_details, 2000) ?? "", 200);
      memo.stopSeen = true;
      closePending(t, mainOnly, "gone", effects);
      if (error === "rate_limit") {
        if (alive) {
          s.state = timed("waiting-limit", now);
          s.now = null;
        }
        event("limit-hit", "Usage limit reached", { reason: error });
      } else {
        s.lastError = detail ? `${error}: ${detail}` : error;
        if (alive) {
          s.state = timed("error", now);
          s.now = null;
        }
        event("error", s.lastError, { reason: error });
      }
      break;
    }
    case "Notification": {
      const kind = str(data.notification_type, 60) ?? "";
      const message = firstLine(str(data.message, 2000) ?? "", 200);
      if (kind === "quota_auto_resume_fired") {
        memo.stopSeen = false;
        if (alive) {
          s.state = timed("working", now);
          s.limitResetsAt = null;
        }
        event("limit-resumed", "Work resumed after the usage limit", {});
      } else if (kind === "quota_auto_resume_stale" || kind === "quota_auto_resume_disabled") {
        event("notification", message || kind, { reason: kind });
      } else if ((kind === "permission_prompt" || kind === "agent_needs_input" || kind === "elicitation_dialog") && alive && s.pending.length === 0) {
        // Something is asked that no other event described: say so, and send the user to the terminal.
        const request: PendingRequest = { id: `n${memo.nextId++}`, kind: "permission", toolName: "", detail: message, askedAt: now, answerable: false };
        s.pending.push(request);
        memo.waiting[request.id] = { agent: "", tool: "", input: "" };
        effects.push({ type: "request-opened", request });
        settle(t, now);
        event("notification", message || kind, { reason: kind });
      } else if (kind !== "idle_prompt") {
        event("notification", message || kind, { reason: kind });
      }
      break;
    }
    case "Interrupt": {
      const reason = clean(str(data.reason, 80) ?? "", 80);
      const closed = closePending(t, () => true, "terminal", effects);
      if (reason === "permission_denied") for (const p of closed) event("permission-denied", p.toolName || "Request", { tool: p.toolName, by: "terminal" });
      memo.stopSeen = true;
      if (alive) settle(t, now);
      event("interrupt", "Interrupted", { reason });
      break;
    }
    case "PreCompact":
    case "PostCompact": {
      const trigger = clean(str(data.trigger, 20) ?? "", 20);
      if (name === "PreCompact") {
        if (alive && s.pending.length === 0) s.now = timed({ key: "claude.now.compacting", detail: "" }, now);
      } else event("compact", "Context compacted", { reason: trigger });
      break;
    }
    case "TaskCreated":
    case "TaskCompleted": {
      const task = bag(data.task) ?? data;
      const taskId = str(task.task_id, 60) ?? str(task.id, 60) ?? "";
      const subject = clean(str(task.subject) ?? str(task.task_subject) ?? str(task.title) ?? str(task.description) ?? "", 200);
      const tasks = [...(s.tasks?.value ?? [])];
      const at = tasks.findIndex((x) => (taskId !== "" && x.id === taskId) || (taskId === "" && x.subject === subject));
      const state: ClaudeTask["state"] = name === "TaskCompleted" ? "completed" : "pending";
      if (at >= 0) tasks[at] = { ...tasks[at]!, state: name === "TaskCompleted" ? "completed" : tasks[at]!.state, subject: subject || tasks[at]!.subject };
      else if (tasks.length < 300) tasks.push({ id: taskId || `t${tasks.length + 1}`, subject, state });
      s.tasks = timed(tasks, now);
      event("task", subject || "Task", { ok: name === "TaskCompleted" });
      break;
    }
    case "SessionEnd": {
      const reason = clean(str(data.reason, 40) ?? "", 40);
      closePending(t, () => true, "gone", effects);
      for (const a of runningAgents(s)) {
        a.state = "unknown";
        a.endedAt = now;
      }
      s.state = timed("ended", now);
      s.waitingReason = null;
      s.endedAt = now;
      s.now = null;
      event("session-end", "Session ended", { reason });
      break;
    }
    default:
      // A new kind of event: keep the session as it is.
      return { tracked: t, events, effects };
  }
  return { tracked: t, events, effects };
}

/** The card answered a permission: the request leaves the session. */
export function answerFromCard(current: Tracked, requestId: string, allowed: boolean, now: number): Applied | null {
  const request = current.session.pending.find((p) => p.id === requestId);
  if (!request || !request.answerable) return null;
  const t: Tracked = { session: { ...current.session, pending: current.session.pending.filter((p) => p.id !== requestId) }, memo: { ...current.memo, waiting: { ...current.memo.waiting } } };
  delete t.memo.waiting[requestId];
  settle(t, now);
  const type: ClaudeEventType = allowed ? "permission-answered" : "permission-denied";
  return { tracked: t, events: [{ time: now, sessionId: t.session.id, subagentId: null, type, label: clean(request.toolName, 80), details: { tool: request.toolName, by: "card", ok: allowed } }], effects: [] };
}

/** The hook waiting for this request is gone: the card can no longer answer, the terminal still can. */
export function loseRequest(current: Tracked, requestId: string): Tracked | null {
  if (!current.session.pending.some((p) => p.id === requestId && p.answerable)) return null;
  return { memo: current.memo, session: { ...current.session, pending: current.session.pending.map((p) => (p.id === requestId ? { ...p, answerable: false } : p)) } };
}

/** The process hosting the session is gone without a SessionEnd (crash, closed terminal). */
export function markGone(current: Tracked, now: number, crashed: boolean): Applied {
  if (current.session.state.value === "ended") return { tracked: current, events: [], effects: [] };
  const effects: Effect[] = [];
  const t: Tracked = { session: { ...current.session, pending: [...current.session.pending], subagents: current.session.subagents.map((a) => (a.state === "running" ? { ...a, state: "unknown" as const, endedAt: now } : a)) }, memo: { ...current.memo, seen: [], waiting: { ...current.memo.waiting } } };
  closePending(t, () => true, "gone", effects);
  const s = t.session;
  s.endedAt = now;
  s.now = null;
  s.waitingReason = null;
  if (crashed) {
    s.lastError = "process-exited";
    s.state = timed("error", now);
  } else s.state = timed("ended", now);
  return { tracked: t, events: [{ time: now, sessionId: s.id, subagentId: null, type: crashed ? "error" : "session-end", label: crashed ? "Claude Code stopped unexpectedly" : "Session ended", details: { reason: crashed ? "process-exited" : "terminal-closed" } }], effects };
}

export interface StatusApplied {
  tracked: Tracked;
  /** Account limits, when the message carried them. */
  limits: ClaudeLimits | null;
}

function readLimit(value: unknown): ClaudeLimits["fiveHour"] {
  const b = bag(value);
  const used = num(b?.used_percentage);
  if (!b || used === null) return null;
  const resets = num(b.resets_at);
  return { usedPercent: Math.max(0, Math.min(100, used)), resetsAt: resets !== null && resets > 0 ? Math.round(resets * 1000) : null };
}

/** Applies one status line message (model, effort, context, limits, name, lines changed). */
export function applyStatusLine(current: Tracked | null, raw: unknown, now: number): StatusApplied | null {
  const data = bag(raw);
  const id = sessionIdOf(raw);
  if (!data || id === null) return null;
  const t: Tracked = current ? { session: { ...current.session }, memo: current.memo } : newSession(id, clean(str(data.cwd, 1000) ?? "", 1000), now);
  const s = t.session;
  readCommon(s, data, now);
  const name = str(data.session_name, 200);
  if (name !== null && name.trim() !== "") s.name = clean(name, 120);
  const used = num(bag(data.context_window)?.used_percentage);
  if (used !== null) s.context = timed(Math.max(0, Math.min(100, used)), now);
  const cost = bag(data.cost);
  const added = num(cost?.total_lines_added);
  const removed = num(cost?.total_lines_removed);
  if (added !== null) s.linesAdded = timed(added, now);
  if (removed !== null) s.linesRemoved = timed(removed, now);
  const rate = bag(data.rate_limits);
  let limits: ClaudeLimits | null = null;
  if (rate) {
    limits = { fiveHour: readLimit(rate.five_hour), sevenDay: readLimit(rate.seven_day) };
    if (limits.fiveHour === null && limits.sevenDay === null) limits = null;
  }
  if (s.state.value === "waiting-limit" && limits) {
    const full = [limits.fiveHour, limits.sevenDay].filter((l) => l !== null && l.usedPercent >= 100 && l.resetsAt !== null);
    const soonest = full.map((l) => l!.resetsAt!).sort((a, b) => a - b)[0];
    if (soonest !== undefined) s.limitResetsAt = soonest;
  }
  return { tracked: t, limits };
}
