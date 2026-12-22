// The morning summary: only facts that were recorded (SPEC 8.7). It never judges quality.
import type { ClaudeCommit, ClaudeEvent, ClaudeFileChange, ClaudeSession, NightSummary } from "../types";

export function buildSummary(
  session: ClaudeSession,
  events: ClaudeEvent[],
  git: { commits: ClaudeCommit[]; files: ClaudeFileChange[] },
  reports: string[],
  now: number,
): NightSummary {
  const sorted = [...events].sort((a, b) => a.time - b.time);
  const pauses: NightSummary["pauses"] = [];
  let open: { from: number } | null = null;
  for (const e of sorted) {
    if (e.type === "limit-hit" && !open) open = { from: e.time };
    else if (open && (e.type === "limit-resumed" || e.type === "prompt" || e.type === "tool" || e.type === "subagent-start")) {
      pauses.push({ from: open.from, to: e.time, reason: "limit" });
      open = null;
    }
  }
  if (open) pauses.push({ from: open.from, to: session.endedAt, reason: "limit" });

  const tests = sorted.filter((e) => e.type === "test-run");
  const lastTest = tests[tests.length - 1];
  const starts = sorted.filter((e) => e.type === "subagent-start");
  const state = session.state.value;
  const ending: NightSummary["ending"] = state === "working" || state === "starting" ? "still-working" : state;

  // A question is open when nothing happened in the session after it was asked.
  const lastActivity = sorted.filter((e) => e.type !== "question" && e.type !== "notification" && e.type !== "status").pop()?.time ?? 0;
  const openQuestions = sorted.filter((e) => e.type === "question" && e.time >= lastActivity).map((e) => ({ time: e.time, label: e.label }));
  for (const p of session.pending) if (!openQuestions.some((q) => q.time === p.askedAt)) openQuestions.push({ time: p.askedAt, label: p.questions?.[0]?.question || p.detail || p.toolName });

  const end = session.endedAt ?? (state === "working" || state === "needs-you" || state === "waiting-limit" ? now : (sorted[sorted.length - 1]?.time ?? now));
  return {
    sessionId: session.id,
    startedAt: session.startedAt,
    endedAt: session.endedAt,
    durationMs: Math.max(0, end - session.startedAt),
    pauses,
    ending,
    commits: git.commits,
    files: git.files,
    testRuns: { total: tests.length, lastPassed: lastTest ? lastTest.details.passed === true : null, lastAt: lastTest?.time ?? null },
    subagents: { total: starts.length, failed: session.subagents.filter((a) => a.state === "failed").length },
    refused: sorted.filter((e) => e.type === "permission-denied").map((e) => ({ time: e.time, label: e.label })),
    openQuestions,
    reports,
    prompts: sorted.filter((e) => e.type === "prompt").length,
    compactions: sorted.filter((e) => e.type === "compact").length,
    errors: sorted.filter((e) => e.type === "error").map((e) => ({ time: e.time, label: e.label })),
  };
}
