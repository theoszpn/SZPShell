import { describe, expect, it } from "vitest";
import { answerFromCard, applyHook, applyStatusLine, attentionRank, markGone, newSession, type Tracked } from "../src/claude/session";
import { buildClaudeArgs, buildClaudeSettings, displayCommand, INFO_EVENTS } from "../src/claude/settings";
import { buildSummary } from "../src/claude/summary";
import { describeTool, permissionDetail } from "../src/claude/actions";
import type { ClaudeEvent } from "../src/types";

const SID = "11111111-2222-3333-4444-555555555555";
const base = { session_id: SID, cwd: "C:\\Projets\\meteo", transcript_path: "C:\\x\\t.jsonl", permission_mode: "default" };

/** Feeds events in order and keeps everything that came out. */
function run(messages: Array<Record<string, unknown>>, start: Tracked | null = null, ids: string[] = []) {
  let tracked = start;
  const events: ClaudeEvent[] = [];
  const effects: string[] = [];
  let now = 1000;
  for (const m of messages) {
    now += 1000;
    const out = applyHook(tracked, { ...base, ...m }, now, m.hook_event_name === "PermissionRequest" && ids.length > 0 ? { requestId: ids.shift()! } : {});
    if (!out) continue;
    tracked = out.tracked;
    events.push(...out.events);
    effects.push(...out.effects.map((e) => (e.type === "request-opened" ? `open:${e.request.id}` : `close:${e.requestId}:${e.by}`)));
  }
  return { tracked: tracked!, events, effects, now };
}

const write = { tool_name: "Write", tool_input: { file_path: "C:\\Projets\\meteo\\note.txt", content: "secret body" }, tool_use_id: "tu1" };

describe("session states", () => {
  it("goes from ready to working to done on a simple turn", () => {
    const a = run([{ hook_event_name: "SessionStart", source: "startup" }]);
    expect(a.tracked.session.state.value).toBe("done");
    // Before Claude Code has said anything, the session is not "ready": it may be showing its own trust screen.
    expect(newSession("s1", "C:\\Projets\\meteo", 1).session.state.value).toBe("starting");
    const b = run([{ hook_event_name: "UserPromptSubmit", prompt: "Add a readme", prompt_id: "p1" }, { hook_event_name: "PreToolUse", ...write }], a.tracked);
    expect(b.tracked.session.state.value).toBe("working");
    expect(b.tracked.session.now?.value).toEqual({ key: "claude.now.writing", detail: "note.txt" });
    const c = run([{ hook_event_name: "PostToolUse", ...write }, { hook_event_name: "Stop", last_assistant_message: "Done.\nMore" }], b.tracked);
    expect(c.tracked.session.state.value).toBe("done");
    expect(c.tracked.session.lastMessage?.value).toBe("Done.");
    expect(c.tracked.session.lastPrompt).toBe("Add a readme");
  });

  it("never stores file contents", () => {
    const r = run([{ hook_event_name: "PreToolUse", ...write }, { hook_event_name: "PostToolUse", ...write, tool_response: { content: "secret body" } }]);
    expect(JSON.stringify(r.events)).not.toContain("secret body");
    expect(r.events.find((e) => e.type === "tool")?.details.path).toBe("C:\\Projets\\meteo\\note.txt");
  });

  it("needs you on a permission, and the card can answer it", () => {
    const r = run([{ hook_event_name: "PreToolUse", ...write }, { hook_event_name: "PermissionRequest", tool_name: "Write", tool_input: write.tool_input }], null, ["req-1"]);
    const s = r.tracked.session;
    expect(s.state.value).toBe("needs-you");
    expect(s.waitingReason).toBe("permission");
    expect(s.pending[0]).toMatchObject({ id: "req-1", kind: "permission", answerable: true, detail: "C:\\Projets\\meteo\\note.txt" });
    const answered = answerFromCard(r.tracked, "req-1", true, r.now + 1)!;
    expect(answered.tracked.session.pending).toHaveLength(0);
    expect(answered.tracked.session.state.value).toBe("working");
    expect(answered.events[0]).toMatchObject({ type: "permission-answered", details: { by: "card" } });
    // The tool result afterwards closes nothing twice.
    const after = run([{ hook_event_name: "PostToolUse", ...write }], answered.tracked);
    expect(after.effects).toEqual([]);
  });

  it("closes the card when the user answers in the terminal", () => {
    const r = run([{ hook_event_name: "PreToolUse", ...write }, { hook_event_name: "PermissionRequest", tool_name: "Write", tool_input: write.tool_input }, { hook_event_name: "PostToolUse", ...write }], null, ["req-1"]);
    expect(r.effects).toEqual(["open:req-1", "close:req-1:terminal"]);
    expect(r.tracked.session.state.value).toBe("working");
    expect(r.events.some((e) => e.type === "permission-answered" && e.details.by === "terminal")).toBe(true);
  });

  it("records a refusal made with Esc in the terminal and returns to ready", () => {
    const r = run([{ hook_event_name: "PreToolUse", ...write }, { hook_event_name: "PermissionRequest", tool_name: "Write", tool_input: write.tool_input }, { hook_event_name: "Interrupt", source: "user", reason: "permission_denied" }], null, ["req-1"]);
    expect(r.effects).toEqual(["open:req-1", "close:req-1:terminal"]);
    expect(r.tracked.session.state.value).toBe("done");
    expect(r.events.filter((e) => e.type === "permission-denied")).toHaveLength(1);
  });

  it("a permission without a held request cannot be answered from a card", () => {
    const r = run([{ hook_event_name: "PermissionRequest", tool_name: "Bash", tool_input: { command: "npm install" } }]);
    expect(r.tracked.session.pending[0]?.answerable).toBe(false);
    expect(answerFromCard(r.tracked, r.tracked.session.pending[0]!.id, true, 9)).toBeNull();
  });

  it("shows a question with its options, to be answered in the terminal", () => {
    const q = { tool_name: "AskUserQuestion", tool_use_id: "q1", tool_input: { questions: [{ question: "Which database?", options: [{ label: "SQLite" }, { label: "Postgres" }], multiSelect: false }] } };
    const r = run([{ hook_event_name: "PreToolUse", ...q }]);
    expect(r.tracked.session.state.value).toBe("needs-you");
    expect(r.tracked.session.waitingReason).toBe("question");
    expect(r.tracked.session.pending[0]).toMatchObject({ kind: "question", answerable: false, questions: [{ question: "Which database?", options: ["SQLite", "Postgres"], multi: false }] });
    const done = run([{ hook_event_name: "PostToolUse", ...q }], r.tracked);
    expect(done.tracked.session.pending).toHaveLength(0);
  });

  it("a plan to approve sends the user to the terminal", () => {
    const r = run([{ hook_event_name: "PermissionRequest", tool_name: "ExitPlanMode", tool_input: { plan: "1. Do this" } }], null, ["req-9"]);
    expect(r.tracked.session.pending[0]).toMatchObject({ kind: "plan", answerable: false });
    expect(r.tracked.session.waitingReason).toBe("plan");
  });

  it("is Working, not Done, while only background subagents run", () => {
    const agent = { tool_name: "Agent", tool_use_id: "a1", tool_input: { description: "Review the styles", prompt: "…", subagent_type: "reviewer" } };
    const r = run([
      { hook_event_name: "UserPromptSubmit", prompt: "go", prompt_id: "p1" },
      { hook_event_name: "PreToolUse", ...agent },
      { hook_event_name: "SubagentStart", agent_id: "ag1", agent_type: "reviewer" },
      { hook_event_name: "PostToolUse", ...agent },
      { hook_event_name: "PreToolUse", agent_id: "ag1", agent_type: "reviewer", tool_name: "Read", tool_use_id: "r1", tool_input: { file_path: "C:\\Projets\\meteo\\tokens.css" } },
      { hook_event_name: "Stop", last_assistant_message: "Waiting", background_tasks: [{ id: "ag1" }] },
    ]);
    const s = r.tracked.session;
    expect(s.state.value).toBe("working");
    expect(s.now?.value).toEqual({ key: "claude.now.waitingAgents", detail: "1" });
    expect(s.subagents[0]).toMatchObject({ id: "ag1", type: "reviewer", task: "Review the styles", state: "running", lastAction: "Read tokens.css", model: null, tokens: null });
    const end = run([{ hook_event_name: "SubagentStop", agent_id: "ag1", agent_type: "reviewer", last_assistant_message: "All good" }], r.tracked);
    expect(end.tracked.session.state.value).toBe("done");
    expect(end.tracked.session.subagents[0]).toMatchObject({ state: "done", finalMessage: "All good" });
  });

  it("keeps a subagent's permission when the main session stops or gets a new prompt", () => {
    const sub = { agent_id: "ag1", agent_type: "builder" };
    const bash = { tool_name: "Bash", tool_input: { command: "npm install" } };
    const r = run(
      [
        { hook_event_name: "SubagentStart", ...sub },
        { hook_event_name: "PreToolUse", ...sub, ...bash, tool_use_id: "s1" },
        { hook_event_name: "PermissionRequest", ...sub, ...bash },
        { hook_event_name: "Stop", last_assistant_message: "Waiting for the agent" },
        { hook_event_name: "UserPromptSubmit", prompt: "and also this", prompt_id: "p2" },
      ],
      null,
      ["req-sub"],
    );
    expect(r.effects).toEqual(["open:req-sub"]);
    expect(r.tracked.session.pending.map((p) => p.id)).toEqual(["req-sub"]);
    expect(r.tracked.session.state.value).toBe("needs-you");
    const done = run([{ hook_event_name: "PostToolUse", ...sub, ...bash, tool_use_id: "s1" }], r.tracked);
    expect(done.effects).toEqual(["close:req-sub:terminal"]);
  });

  it("shows every argument of an unknown tool, and refuses a card answer when the text had to be cut", () => {
    const mcp = run([{ hook_event_name: "PermissionRequest", tool_name: "mcp__files__remove", tool_input: { path: "C:\\data", action: "delete", recursive: true } }], null, ["r1"]);
    const detail = mcp.tracked.session.pending[0]!.detail;
    expect(detail).toContain("delete");
    expect(detail).toContain("recursive");
    expect(mcp.tracked.session.pending[0]!.answerable).toBe(true);
    const args = run([{ hook_event_name: "PermissionRequest", tool_name: "Run", tool_input: { command: "git", args: ["push", "--force"] } }], null, ["r2"]);
    expect(args.tracked.session.pending[0]!.detail).toContain("--force");
    const huge = run([{ hook_event_name: "PermissionRequest", tool_name: "Bash", tool_input: { command: "echo " + "x".repeat(70000) } }], null, ["r3"]);
    expect(huge.tracked.session.pending[0]!.answerable).toBe(false);
  });

  it("comes back to life when an ended session is resumed, and shows its requests again", () => {
    const bash = { tool_name: "Bash", tool_input: { command: "npm install" } };
    const first = run([{ hook_event_name: "SessionStart", source: "startup" }, { hook_event_name: "SessionEnd", reason: "prompt_input_exit" }]);
    expect(first.tracked.session.state.value).toBe("ended");
    const again = run([{ hook_event_name: "SessionStart", source: "resume" }, { hook_event_name: "UserPromptSubmit", prompt: "go on", prompt_id: "p9" }, { hook_event_name: "PermissionRequest", ...bash }], first.tracked, ["req-r"]);
    expect(again.tracked.session.state.value).toBe("needs-you");
    expect(again.tracked.session.pending).toHaveLength(1);
    expect(again.tracked.session.endedAt).toBeNull();
    // The same start delivered twice in one life is still dropped.
    const twice = run([{ hook_event_name: "SessionStart", source: "startup" }, { hook_event_name: "UserPromptSubmit", prompt: "x", prompt_id: "p1" }, { hook_event_name: "SessionStart", source: "startup" }]);
    expect(twice.tracked.session.state.value).toBe("working");
  });

  it("a compaction in the middle of a turn changes neither the state nor the requests", () => {
    const sub = { agent_id: "ag1", agent_type: "builder" };
    const bash = { tool_name: "Bash", tool_input: { command: "npm install" } };
    const r = run([
      { hook_event_name: "UserPromptSubmit", prompt: "build", prompt_id: "p1" },
      { hook_event_name: "SubagentStart", ...sub },
      { hook_event_name: "PermissionRequest", ...sub, ...bash },
      { hook_event_name: "SessionStart", source: "compact", prompt_id: "p1" },
    ], null, ["req-c"]);
    expect(r.effects).toEqual(["open:req-c"]);
    expect(r.tracked.session.pending).toHaveLength(1);
    expect(r.tracked.session.state.value).toBe("needs-you");
    const other = run([{ hook_event_name: "UserPromptSubmit", prompt: "build", prompt_id: "p1" }, { hook_event_name: "SubagentStart", ...sub }, { hook_event_name: "SessionStart", source: "compact", prompt_id: "p1" }, { hook_event_name: "SubagentStop", ...sub }]);
    expect(other.tracked.session.state.value).toBe("working");
  });

  it("a subagent that stops takes its request with it, and a question is one card whatever the order", () => {
    const sub = { agent_id: "ag1", agent_type: "builder" };
    const bash = { tool_name: "Bash", tool_input: { command: "npm install" } };
    const r = run([{ hook_event_name: "SubagentStart", ...sub }, { hook_event_name: "PermissionRequest", ...sub, ...bash }, { hook_event_name: "SubagentStop", ...sub }], null, ["req-s"]);
    expect(r.effects).toEqual(["open:req-s", "close:req-s:gone"]);
    expect(r.tracked.session.pending).toHaveLength(0);
    const q = { tool_name: "AskUserQuestion", tool_input: { questions: [{ question: "Which?", options: [{ label: "A" }] }] } };
    const both = run([{ hook_event_name: "PermissionRequest", ...q }, { hook_event_name: "PreToolUse", ...q, tool_use_id: "q1" }]);
    expect(both.tracked.session.pending).toHaveLength(1);
  });

  it("shows the options that change how a known tool runs, and no hidden reading-direction characters", () => {
    const r = run([{ hook_event_name: "PermissionRequest", tool_name: "Bash", tool_input: { command: "npm test \u202Ecod.exe", dangerouslyDisableSandbox: true, description: "x" } }], null, ["r1"]);
    const detail = r.tracked.session.pending[0]!.detail;
    expect(detail).toContain("dangerouslyDisableSandbox: true");
    expect(detail).not.toContain("description");
    expect(detail).not.toMatch(/[\u202a-\u202e\u2066-\u2069]/);
  });

  it("ignores the stop of a helper that never started", () => {
    const r = run([{ hook_event_name: "SessionStart" }, { hook_event_name: "SubagentStop", agent_id: "zz", agent_type: "" }]);
    expect(r.tracked.session.subagents).toHaveLength(0);
    expect(r.events.filter((e) => e.type === "subagent-stop")).toHaveLength(0);
  });

  it("waits for a usage limit with its reset time, then resumes", () => {
    const hit = run([{ hook_event_name: "UserPromptSubmit", prompt: "x", prompt_id: "p" }, { hook_event_name: "StopFailure", error: "rate_limit" }]);
    expect(hit.tracked.session.state.value).toBe("waiting-limit");
    const status = applyStatusLine(hit.tracked, { session_id: SID, rate_limits: { five_hour: { used_percentage: 100, resets_at: 1800000000 }, seven_day: { used_percentage: 41, resets_at: 1800500000 } } }, 5000)!;
    expect(status.limits).toEqual({ fiveHour: { usedPercent: 100, resetsAt: 1800000000000 }, sevenDay: { usedPercent: 41, resetsAt: 1800500000000 } });
    expect(status.tracked.session.limitResetsAt).toBe(1800000000000);
    const back = run([{ hook_event_name: "Notification", notification_type: "quota_auto_resume_fired", message: "Continuing" }], status.tracked);
    expect(back.tracked.session.state.value).toBe("working");
    expect(back.tracked.session.limitResetsAt).toBeNull();
    expect(back.events.map((e) => e.type)).toContain("limit-resumed");
  });

  it("shows other failures as errors", () => {
    const r = run([{ hook_event_name: "StopFailure", error: "server_error", error_details: "overloaded" }]);
    expect(r.tracked.session.state.value).toBe("error");
    expect(r.tracked.session.lastError).toBe("server_error: overloaded");
  });

  it("ends, and late events never bring it back", () => {
    const r = run([{ hook_event_name: "SessionEnd", reason: "prompt_input_exit" }, { hook_event_name: "PreToolUse", ...write }, { hook_event_name: "Stop" }]);
    expect(r.tracked.session.state.value).toBe("ended");
    expect(r.tracked.session.endedAt).not.toBeNull();
  });

  it("marks a vanished process as an error, a closed terminal as ended", () => {
    const r = run([{ hook_event_name: "UserPromptSubmit", prompt: "x", prompt_id: "p" }]);
    expect(markGone(r.tracked, 9000, true).tracked.session.state.value).toBe("error");
    expect(markGone(r.tracked, 9000, false).tracked.session.state.value).toBe("ended");
  });

  it("orders states with Needs you first", () => {
    const order = (["done", "working", "ended", "needs-you", "waiting-limit", "error"] as const).slice().sort((a, b) => attentionRank(a) - attentionRank(b));
    expect(order[0]).toBe("needs-you");
    expect(order[order.length - 1]).toBe("ended");
  });
});

describe("tolerance", () => {
  it("drops repeats", () => {
    const r = run([{ hook_event_name: "PreToolUse", ...write }, { hook_event_name: "PostToolUse", ...write }, { hook_event_name: "PostToolUse", ...write }]);
    expect(r.events.filter((e) => e.type === "tool")).toHaveLength(1);
  });

  it("accepts a result without its start, and unknown events", () => {
    const r = run([{ hook_event_name: "PostToolUse", ...write }, { hook_event_name: "SomethingNew", extra: { deep: [1, 2] } }]);
    expect(r.tracked.session.state.value).toBe("working");
    expect(r.events).toHaveLength(1);
  });

  it("refuses unusable messages", () => {
    expect(applyHook(null, null, 1)).toBeNull();
    expect(applyHook(null, "text", 1)).toBeNull();
    expect(applyHook(null, { hook_event_name: "Stop" }, 1)).toBeNull();
    expect(applyHook(null, { session_id: "../../etc", hook_event_name: "Stop" }, 1)).toBeNull();
    expect(applyHook(null, { session_id: SID }, 1)).toBeNull();
    expect(applyStatusLine(null, [], 1)).toBeNull();
  });

  it("survives hostile and wrongly typed fields", () => {
    const hostile = { hook_event_name: "PreToolUse", tool_name: { a: 1 }, tool_input: "rm", permission_mode: 42, effort: "x", model: ["m"], agent_id: 7, tool_use_id: null };
    const r = run([hostile, { hook_event_name: "Stop", last_assistant_message: "ok \u001b]0;title\u0007\u001b[31m red" }, { hook_event_name: "UserPromptSubmit", prompt: "a".repeat(100000) }]);
    expect(r.tracked.session.lastMessage?.value).not.toMatch(/[\u0000-\u001f]/);
    expect(r.tracked.session.lastPrompt!.length).toBeLessThanOrEqual(300);
    // The wrongly typed mode of the first message alone is ignored, not stored.
    expect(run([hostile]).tracked.session.mode).toBeNull();
    expect(r.tracked.session.mode?.value).toBe("default");
  });

  it("reads the status line and keeps what is missing as unknown", () => {
    const first = applyStatusLine(null, { session_id: SID, cwd: "C:\\Projets\\meteo", model: { id: "m-1", display_name: "Model One" }, effort: { level: "high" }, context_window: { used_percentage: null }, cost: { total_lines_added: 12, total_lines_removed: 3 } }, 100)!;
    expect(first.limits).toBeNull();
    expect(first.tracked.session.context).toBeNull();
    expect(first.tracked.session.model).toEqual({ value: "Model One", updatedAt: 100 });
    expect(first.tracked.session.linesAdded?.value).toBe(12);
    const second = applyStatusLine(first.tracked, { session_id: SID, session_name: "meteo-fix", context_window: { used_percentage: 83.5 } }, 200)!;
    expect(second.tracked.session.context).toEqual({ value: 83.5, updatedAt: 200 });
    expect(second.tracked.session.name).toBe("meteo-fix");
    expect(second.tracked.session.model?.updatedAt).toBe(100);
  });

  it("reads the goal and the task list", () => {
    const r = run([
      { hook_event_name: "UserPromptSubmit", prompt: "/goal Ship version 1 with tests", prompt_id: "g" },
      { hook_event_name: "PreToolUse", tool_name: "TodoWrite", tool_use_id: "t", tool_input: { todos: [{ content: "Write tests", status: "completed" }, { content: "Fix lint", status: "in_progress" }, { content: "Release", status: "pending" }] } },
    ]);
    expect(r.tracked.session.goal?.value).toBe("Ship version 1 with tests");
    expect(r.tracked.session.tasks?.value.map((t) => t.state)).toEqual(["completed", "in_progress", "pending"]);
  });
});

describe("tool words", () => {
  it("names test runs and commits, and masks secrets in stored commands", () => {
    expect(describeTool("Bash", { command: "npm run test -- --run" })).toMatchObject({ key: "claude.now.tests", testRun: true });
    expect(describeTool("Bash", { command: "git add -A && git commit -m 'x'" }).commit).toBe(true);
    expect(describeTool("Bash", { command: "echo commit" }).commit).toBe(false);
    const masked = describeTool("Bash", { command: 'curl -H "Authorization: Bearer abcdef1234567890abcdef" https://example.test\nsecond line' });
    expect(masked.command).not.toContain("abcdef1234567890abcdef");
    expect(masked.command).not.toContain("second line");
  });

  it("shows a permission's command complete", () => {
    const long = `python build.py ${"--flag ".repeat(200)}`.trim();
    expect(permissionDetail("Bash", { command: long })).toEqual({ text: long, complete: true });
  });
});

describe("generated settings", () => {
  it("uses silent curl commands, one waiting hook, and no token on the command line", () => {
    const s = buildClaudeSettings({ port: 4567, headerFile: "C:\\data\\bridge\\hdr.txt", shell: "bash" });
    expect(Object.keys(s.hooks).sort()).toEqual([...INFO_EVENTS, "PermissionRequest"].sort());
    for (const event of INFO_EVENTS) {
      const h = s.hooks[event]![0]!.hooks[0]!;
      expect(h).toMatchObject({ type: "command", async: true, shell: "bash" });
      expect(h.command).toMatch(/^curl\.exe -s --connect-timeout 0\.3 -m 2 -H '@C:\/data\/bridge\/hdr\.txt' .*'http:\/\/127\.0\.0\.1:4567\/hook' \|\| true$/);
    }
    expect(s.hooks.PermissionRequest![0]!.hooks[0]!.async).toBeUndefined();
    expect(JSON.stringify(s)).not.toMatch(/subagentStatusLine|"http"/);
    const ps = buildClaudeSettings({ port: 1, headerFile: "C:\\h.txt", shell: "powershell" });
    expect(ps.hooks.Stop![0]!.hooks[0]!.command).toMatch(/; exit 0$/);
  });

  it("builds arguments as an array and never offers bypass", () => {
    const args = buildClaudeArgs({ folder: "C:\\Projets\\meteo", model: "haiku", effort: "high", mode: "plan", name: "night run", prompt: 'Fix "it"; rm -rf /' }, "C:\\s.json", "abc-123");
    expect(args).toEqual(["--settings", "C:\\s.json", "--session-id", "abc-123", "--model", "haiku", "--effort", "high", "--permission-mode", "plan", "--name", "night run", 'Fix "it"; rm -rf /']);
    const bad = buildClaudeArgs({ folder: "x", model: "m; calc", effort: "extreme", mode: "bypassPermissions" as never, name: null, prompt: null }, null, null);
    expect(bad).toEqual([]);
    expect(buildClaudeArgs({ folder: "x", model: null, effort: null, mode: "default", name: null, prompt: null, resumeId: "abc", fork: true }, null, "ignored")).toEqual(["--resume", "abc", "--fork-session", "--permission-mode", "default"]);
    expect(displayCommand(args)).toBe('claude --model haiku --effort high --permission-mode plan --name "night run" "Fix \\"it\\"; rm -rf /"');
  });
});

describe("morning summary", () => {
  it("counts only what was recorded", () => {
    const test = (cmd: string) => ({ tool_name: "Bash", tool_input: { command: cmd } });
    const r = run([
      { hook_event_name: "SessionStart" },
      { hook_event_name: "UserPromptSubmit", prompt: "build it", prompt_id: "p1" },
      { hook_event_name: "PostToolUse", ...test("npm test"), tool_use_id: "b1" },
      { hook_event_name: "PostToolUseFailure", ...test("npm test -- again"), tool_use_id: "b2", error: "1 failed" },
      { hook_event_name: "PreToolUse", tool_name: "Agent", tool_use_id: "a", tool_input: { description: "A", subagent_type: "x" } },
      { hook_event_name: "SubagentStart", agent_id: "s1", agent_type: "x" },
      { hook_event_name: "SubagentStop", agent_id: "s1", agent_type: "x" },
      { hook_event_name: "PermissionDenied", tool_name: "Bash", tool_input: { command: "git push" }, reason: "not allowed" },
      { hook_event_name: "StopFailure", error: "rate_limit" },
      { hook_event_name: "Notification", notification_type: "quota_auto_resume_fired" },
      { hook_event_name: "PostCompact", trigger: "auto" },
      { hook_event_name: "PostToolUse", ...test("npm test -- final"), tool_use_id: "b3" },
      { hook_event_name: "Stop", last_assistant_message: "Finished" },
    ]);
    const sum = buildSummary(r.tracked.session, r.events, { commits: [{ hash: "abc1234", subject: "feat: x", time: 5 }], files: [] }, ["MORNING_REPORT.md"], r.now);
    expect(sum).toMatchObject({ ending: "done", prompts: 1, compactions: 1, testRuns: { total: 3, lastPassed: true }, subagents: { total: 1, failed: 0 }, reports: ["MORNING_REPORT.md"] });
    expect(sum.refused).toHaveLength(1);
    expect(sum.pauses).toHaveLength(1);
    expect(sum.pauses[0]!.to).not.toBeNull();
    expect(sum.openQuestions).toHaveLength(0);
    expect(sum.commits).toHaveLength(1);
  });
});
