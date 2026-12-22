import { readFileSync } from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";
import { outsideSession, parseAgents } from "../src/claude/agents";
import { applyHook, loseRequest, type Tracked } from "../src/claude/session";
import { buildClaudeSettings } from "../src/claude/settings";
import { daysLeft, matches, pastSession, TranscriptReader } from "../src/claude/transcripts";

const read = (name: string) => {
  const reader = new TranscriptReader();
  for (const line of readFileSync(path.join(__dirname, "fixtures/transcripts", name), "utf8").split(/\r?\n/)) reader.feed(line);
  return reader;
};

describe("transcripts", () => {
  it("keeps what was said and skips the rest", () => {
    const reader = read("plain.jsonl");
    const facts = reader.facts();
    expect(facts).toMatchObject({ folder: "C:\\Projets\\meteo", name: "Forecast work[31m", firstPrompt: "Add a forecast page with three days", messages: 3 });
    expect(facts.startedAt).toBe(Date.parse("2026-12-01T08:00:00.000Z"));
    const shown = JSON.stringify(reader.preview());
    expect(shown).not.toMatch(/SECRET-BODY|TOOL-OUTPUT|meta text|command-name|\\u001b/);
    expect(reader.preview().map((m) => m.role)).toEqual(["user", "assistant", "user"]);
  });

  it("survives unknown shapes and huge lines", () => {
    const reader = read("unknown-shapes.jsonl");
    reader.feed(`{"type":"user","message":{"content":"${"x".repeat(2_000_000)}"}}`);
    expect(reader.facts()).toMatchObject({ folder: null, name: null, firstPrompt: null, messages: 0 });
  });

  it("bounds the preview to the first and last messages", () => {
    const reader = new TranscriptReader();
    for (let i = 0; i < 50; i++) reader.feed(JSON.stringify({ type: "user", message: { content: `prompt ${i}` } }));
    expect(reader.preview()).toHaveLength(12);
    expect(reader.preview().at(-1)?.text).toBe("prompt 49");
  });

  it("searches folder, date, name and prompts, and counts the days left", () => {
    const found = { id: "abc", modified: Date.parse("2026-12-01T09:00:00.000Z"), facts: read("plain.jsonl").facts() };
    for (const query of ["meteo", "2026-12-01", "forecast work", "translate", ""]) expect(matches(found, query)).toBe(true);
    expect(matches(found, "meteo banana")).toBe(false);
    const now = found.modified + 10 * 86_400_000;
    expect(pastSession(found, 30, true, now)).toMatchObject({ id: "abc", daysLeft: 20, openElsewhere: true });
    expect(daysLeft(found.modified, 5, now)).toBe(0);
  });
});

describe("claude agents --json", () => {
  it("maps what is known and drops what is unusable", () => {
    const seen = parseAgents(
      JSON.stringify([
        { cwd: "C:\\a", status: "busy", sessionId: "s1", name: "one", startedAt: 5 },
        { cwd: "C:\\a", status: "waiting", waitingFor: "permission prompt", sessionId: "s2" },
        { cwd: "C:\\a", status: "idle", sessionId: "s3", extra: true },
        { cwd: "C:\\a", kind: "background", state: "failed", id: "s4" },
        { cwd: "C:\\a", state: "__proto__", id: "s5" },
        { cwd: "C:\\a", sessionId: "../bad id" },
        { status: "busy", sessionId: "s6" },
        "junk",
        null,
      ]),
    );
    expect(seen.map((s) => [s.id, s.state])).toEqual([["s1", "working"], ["s2", "needs-you"], ["s3", "done"], ["s4", "error"], ["s5", "ended"]]);
    const card = outsideSession(seen[1]!, 100);
    expect(card).toMatchObject({ source: "limited", waitingReason: "permission", terminalId: null });
    expect(card.pending[0]!.answerable).toBe(false);
  });

  it("answers nothing for anything else", () => {
    for (const output of ["", "not json", "{}", "null", "42"]) expect(parseAgents(output)).toEqual([]);
  });
});

describe("model fixes", () => {
  const base = { session_id: "s", cwd: "C:\\p", prompt_id: "p1" };
  const feed = (messages: object[], ids: string[] = []) => {
    let t: Tracked | null = null;
    const types: string[] = [];
    let now = 0;
    for (const m of messages) {
      const isRequest = (m as { hook_event_name: string }).hook_event_name === "PermissionRequest";
      const out: ReturnType<typeof applyHook> = applyHook(t, { ...base, ...m }, ++now, isRequest ? { requestId: ids.shift()! } : {});
      if (!out) continue;
      t = out.tracked;
      types.push(...out.events.map((e) => e.type));
    }
    return { t: t!, types };
  };
  const ask = { hook_event_name: "PermissionRequest", tool_name: "Bash", tool_input: { command: "npm i" } };

  it("shows the same command asked twice in one turn", () => {
    const r = feed([ask, { hook_event_name: "Interrupt", reason: "permission_denied" }, ask], ["r1", "r2"]);
    expect(r.t.session.pending.map((p) => p.id)).toEqual(["r2"]);
  });

  it("keeps every task, compaction and limit of a turn", () => {
    const r = feed([
      { hook_event_name: "TaskCreated", task_id: "1", subject: "a" },
      { hook_event_name: "TaskCreated", task_id: "2", subject: "b" },
      { hook_event_name: "PostCompact", trigger: "auto" },
      { hook_event_name: "PostCompact", trigger: "auto" },
    ]);
    expect(r.t.session.tasks?.value).toHaveLength(2);
    expect(r.types.filter((x) => x === "compact")).toHaveLength(2);
  });

  it("marks a subagent failed when its Agent call fails", () => {
    const call = { tool_name: "Agent", tool_input: { description: "look", subagent_type: "Explore" }, tool_use_id: "u1" };
    const r = feed([
      { hook_event_name: "PreToolUse", ...call },
      { hook_event_name: "SubagentStart", agent_id: "a1", agent_type: "Explore" },
      { hook_event_name: "SubagentStop", agent_id: "a1", agent_type: "Explore" },
      { hook_event_name: "PostToolUseFailure", ...call, error: "no" },
    ]);
    expect(r.t.session.subagents[0]!.state).toBe("failed");
  });

  it("a lost hook leaves the request shown but not answerable", () => {
    const r = feed([ask], ["r1"]);
    const lost = loseRequest(r.t, "r1")!;
    expect(lost.session.pending[0]).toMatchObject({ id: "r1", answerable: false });
    expect(lost.session.state.value).toBe("needs-you");
    expect(loseRequest(lost, "r1")).toBeNull();
  });

  it("quotes paths with spaces for both shells", () => {
    const headerFile = "C:\\Users\\Ana O'Neil\\bridge\\hdr.txt";
    const bash = buildClaudeSettings({ port: 1, headerFile, shell: "bash", terminal: "t-1" }).statusLine.command;
    expect(bash).toContain(`-H '@C:/Users/Ana O'\\''Neil/bridge/hdr.txt'`);
    expect(bash).toContain("'http://127.0.0.1:1/statusline?t=t-1' || true");
    const ps = buildClaudeSettings({ port: 1, headerFile, shell: "powershell" }).statusLine.command;
    expect(ps).toContain(`-H '@C:/Users/Ana O''Neil/bridge/hdr.txt'`);
    expect(ps).toContain("--data-binary '@-'");
  });
});
