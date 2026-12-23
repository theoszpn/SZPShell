import { newSession } from "@szpshell/core/claude/session";
import type { ClaudeEvent, ClaudeSession, ClaudeState, ClaudeSubagent, NightSummary } from "@szpshell/core/types";
import { describe, expect, it } from "vitest";
import { setLanguage } from "../src/i18n";
import { middlePath } from "../src/lib/paths";
import { ago, elapsed } from "../src/views/claude/model/age";
import { summaryMarkdown } from "../src/views/claude/model/markdown";
import { arrangeCells, chooseCell, pinCell, unpinCell } from "../src/views/claude/model/cells";
import { byAttention } from "../src/views/claude/model/order";
import { clockRange, cluster, packLanes, pauses, rangeFacts, ticks } from "../src/views/claude/model/timeline";
import { errorText, headline, isStale } from "../src/views/claude/model/words";

const MINUTE = 60_000;
const HOUR = 60 * MINUTE;

function session(id: string, state: ClaudeState, startedAt = 0, patch: Partial<ClaudeSession> = {}): ClaudeSession {
  return { ...newSession(id, `C:\\Projets\\${id}`, startedAt).session, state: { value: state, updatedAt: startedAt }, terminalId: `t-${id}`, ...patch };
}

const event = (time: number, type: ClaudeEvent["type"], details: ClaudeEvent["details"] = {}): ClaudeEvent => ({ time, sessionId: "s", subagentId: null, type, label: type, details });

describe("lane packing", () => {
  it("uses a finished lane again and never overlaps", () => {
    const spans = [
      { id: "a", start: 0, end: 10 },
      { id: "b", start: 5, end: 20 },
      { id: "c", start: 12, end: 15 },
      { id: "d", start: 16, end: 18 },
    ];
    const { lanes, of } = packLanes(spans, 1);
    expect(lanes).toBe(2);
    expect(of.get("c")).toBe(of.get("a"));
    expect(of.get("d")).toBe(of.get("a"));
  });

  it("packs sixty agents in waves of six into six lanes", () => {
    const spans = Array.from({ length: 60 }, (_, i) => ({ id: `a${i}`, start: Math.floor(i / 6) * 100 + (i % 6), end: Math.floor(i / 6) * 100 + 80 }));
    const { lanes, of } = packLanes(spans, 2);
    expect(lanes).toBe(6);
    for (const a of spans) for (const b of spans) if (a !== b && of.get(a.id) === of.get(b.id)) expect(a.end + 2 <= b.start || b.end + 2 <= a.start).toBe(true);
  });
});

describe("ticks and clusters", () => {
  const start = new Date(2026, 5, 2, 23, 7).getTime();

  it("picks round clock times, no more than asked", () => {
    const marks = ticks(start, start + 6 * HOUR, 8);
    expect(marks.length).toBeLessThanOrEqual(8);
    expect(marks.map((m) => new Date(m).getMinutes())).toEqual(marks.map(() => 0));
    expect(new Date(marks[0]!).getHours()).toBe(0);
  });

  it("gets finer when there is room", () => {
    expect(ticks(start, start + HOUR, 12)[1]! - ticks(start, start + HOUR, 12)[0]!).toBe(5 * MINUTE);
  });

  it("gathers marks closer than the gap", () => {
    expect(cluster([{ time: 0 }, { time: 5 }, { time: 40 }], 10).map((g) => g.items.length)).toEqual([2, 1]);
  });
});

describe("what happened between two times", () => {
  const start = new Date(2026, 5, 2, 23, 0).getTime();

  it("places the clock times on the night that follows the start", () => {
    const range = clockRange("01:00", "03:00", start)!;
    expect(new Date(range.from).getDate()).toBe(3);
    expect(range.to - range.from).toBe(2 * HOUR);
    expect(clockRange("22:30", "23:30", start)!.from).toBe(start - 30 * MINUTE);
    expect(clockRange("", "03:00", start)).toBeNull();
    expect(clockRange("25:00", "03:00", start)).toBeNull();
  });

  it("counts only what was recorded in the range", () => {
    const events = [event(10, "prompt"), event(20, "test-run", { passed: false }), event(30, "test-run", { passed: true }), event(40, "commit"), event(50, "limit-hit"), event(90, "limit-resumed"), event(200, "commit"), event(25, "tool")];
    const agent = (id: string, startedAt: number, endedAt: number, state: ClaudeSubagent["state"]): ClaudeSubagent => ({ id, parentId: null, type: "Explore", task: "t", state, startedAt, endedAt, model: null, tokens: null, lastAction: null, finalMessage: null });
    const facts = rangeFacts(events, [agent("a", 15, 60, "done"), agent("b", 20, 300, "failed")], 0, 100);
    expect(facts).toMatchObject({ prompts: 1, tests: { total: 2, failed: 1 }, commits: 1, pauses: 1, agents: { started: 2, finished: 1, failed: 0 } });
    expect(facts.items.map((e) => e.type)).toEqual(["prompt", "test-run", "test-run", "commit"]);
    expect(pauses(events, 400)).toEqual([{ id: "pause-50", start: 50, end: 90 }]);
    expect(pauses([event(50, "limit-hit")], 400)[0]!.end).toBe(400);
  });
});

describe("age", () => {
  it("says nothing under a minute", () => {
    setLanguage("en");
    expect(ago(0, 59_000)).toBeNull();
    expect(ago(0, 5 * MINUTE)).toBe("5 min ago");
    expect(ago(0, 3 * HOUR)).toBe("3 h ago");
    expect(elapsed(6 * HOUR + 2 * MINUTE)).toBe("6\u00a0h 02");
  });

  it("marks only a silent working session as old", () => {
    expect(isStale(session("a", "working"), 2 * MINUTE)).toBe(true);
    expect(isStale(session("a", "done"), 2 * MINUTE)).toBe(false);
  });
});

describe("order of the sessions", () => {
  it("puts those that need the user first, the longest waiting first", () => {
    const asking = (id: string, at: number) => session(id, "needs-you", 0, { pending: [{ id, kind: "permission", toolName: "Bash", detail: "", askedAt: at, answerable: true }] });
    const sorted = [session("done", "done"), session("work", "working"), asking("late", 20), session("broken", "error"), asking("early", 10)].sort(byAttention);
    expect(sorted.map((s) => s.id)).toEqual(["early", "late", "broken", "work", "done"]);
  });
});

describe("places of the Sessions view", () => {
  const all = [1, 2, 3, 4, 5].map((n) => session(`s${n}`, "working", n));
  const yes = () => true;

  it("starts with one: the chosen session, else the one that needs attention", () => {
    const asking = [...all.slice(0, 4), session("s5", "needs-you", 5)];
    expect(arrangeCells(asking, [], null, yes)).toEqual({ slots: ["s5"], selected: "s5" });
    expect(arrangeCells(asking, [], "s2", yes)).toEqual({ slots: ["s2"], selected: "s2" });
  });

  it("keeps the places when a state changes", () => {
    const changed = [session("s1", "needs-you", 1), ...all.slice(1)];
    expect(arrangeCells(changed, ["s2", "s3"], "s3", yes)).toEqual({ slots: ["s2", "s3"], selected: "s3" });
  });

  it("puts a session that is not on screen in the chosen cell", () => {
    expect(chooseCell(["s1", "s2", "s3"], "s2", "s5")).toEqual(["s1", "s5", "s3"]);
    expect(chooseCell(["s1", "s2"], "s2", "s1")).toEqual(["s1", "s2"]);
    expect(chooseCell([], null, "s4")).toEqual(["s4"]);
  });

  it("pins up to four, and never takes the last one away", () => {
    expect(pinCell(["s1"], "s2")).toEqual(["s1", "s2"]);
    expect(pinCell(["s1", "s2", "s3", "s4"], "s5")).toEqual(["s1", "s2", "s3", "s4"]);
    expect(unpinCell(["s1", "s2", "s3"], "s2", "s2")).toEqual({ slots: ["s1", "s3"], selected: "s1" });
    expect(unpinCell(["s1", "s2"], "s1", "s2")).toEqual({ slots: ["s1"], selected: "s1" });
    expect(unpinCell(["s1"], "s1", "s1")).toEqual({ slots: ["s1"], selected: "s1" });
  });

  it("drops a removed session, and beside others one without a terminal", () => {
    expect(arrangeCells(all.slice(1), ["s1", "s2"], null, yes).slots).toEqual(["s2"]);
    expect(arrangeCells(all, ["s1", "s2", "s3"], "s2", (s) => s.id !== "s3").slots).toEqual(["s1", "s2"]);
    // The chosen one stays on screen to say why it has no terminal.
    expect(arrangeCells(all, ["s1", "s3"], "s3", (s) => s.id !== "s3").slots).toEqual(["s1", "s3"]);
  });
});

describe("words", () => {
  it("never shows a missing sentence", () => {
    setLanguage("en");
    expect(headline(session("a", "working", 0, { now: { value: { key: "claude.now.unheard", detail: "x" }, updatedAt: 0 } }))).toBe("Working");
    expect(errorText("server_error: Overloaded")).toBe("Claude’s servers did not answer: Overloaded");
    expect(errorText("something new")).toBe("something new");
  });

  it("cuts a long path in the middle and keeps the file name", () => {
    const cut = middlePath("firmware/src/drivers/sensors/soil/moisture/calibration_table.cpp", 34);
    expect(cut.length).toBeLessThanOrEqual(34);
    expect(cut.endsWith("/calibration_table.cpp")).toBe(true);
    expect(cut.startsWith("firmware")).toBe(true);
  });
});

describe("the summary as Markdown", () => {
  const summary: NightSummary = {
    sessionId: "s",
    startedAt: 0,
    endedAt: HOUR,
    durationMs: HOUR,
    pauses: [],
    ending: "done",
    commits: [{ hash: "abc1234", subject: "Fix *stars* <b>", time: 1 }],
    files: [{ path: "src/a_b.ts", added: 3, removed: null, status: "modified" }],
    testRuns: { total: 0, lastPassed: null, lastAt: null },
    subagents: { total: 2, failed: 1 },
    refused: [],
    openQuestions: [],
    reports: ["C:\\Projets\\meteo\\NIGHT_REPORT.md"],
    prompts: 1,
    compactions: 0,
    errors: [],
  };

  it("lists the recorded facts, with text from the session kept as text", () => {
    setLanguage("en");
    const text = summaryMarkdown(summary, session("meteo", "done"));
    expect(text).toContain("What SZPShell saw");
    expect(text).toContain("- abc1234 Fix \\*stars\\* \\<b\\>");
    expect(text).toContain("`src/a_b.ts` (+3 -?)");
    expect(text).toContain("`C:\\Projets\\meteo\\NIGHT_REPORT.md`");
    expect(text).toContain("None seen");
    expect(text).not.toContain("## Errors");
  });

  it("is written in French too", () => {
    setLanguage("fr");
    expect(summaryMarkdown(summary, session("meteo", "done"))).toContain("Ce que SZPShell a vu");
  });
});
