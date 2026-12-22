// The simulated Claude feeds the real reducer: each story must end in the state it claims.
import { describe, expect, it } from "vitest";
import { createClaude } from "../src/platform/browser/claude";
import type { Clock } from "../src/platform/browser/claude/engine";
import { createTerminals } from "../src/platform/browser/terminals";

/** A clock moved by hand, so that hours pass at once. */
function manualClock(start = new Date(2026, 5, 2, 7, 0).getTime()) {
  let now = start;
  let pending: Array<{ at: number; fn: () => void }> = [];
  const clock: Clock = {
    now: () => now,
    later(ms, fn) {
      const entry = { at: now + ms, fn };
      pending.push(entry);
      return () => (pending = pending.filter((p) => p !== entry));
    },
  };
  const pass = (ms: number) => {
    const end = now + ms;
    for (;;) {
      const next = pending.filter((p) => p.at <= end).sort((a, b) => a.at - b.at)[0];
      if (!next) break;
      pending = pending.filter((p) => p !== next);
      now = next.at;
      next.fn();
    }
    now = end;
  };
  return { clock, pass };
}

const HOUR = 3_600_000;
const options = { folder: "C:\\Projets\\meteo", model: null, effort: null, mode: "default" as const, name: null, prompt: null };

async function play(scenario: string) {
  const { clock, pass } = manualClock();
  const terminals = createTerminals();
  const { api, engine } = createClaude(terminals, scenario, clock);
  const info = await api.start(options, 80, 24);
  const id = info!.claudeSessionId!;
  const session = () => engine.session(id)!;
  return { api, engine, terminals, pass, id, session };
}

describe("the simulated sessions", () => {
  it.each(["simple", "compaction", "limit"])("%s ends done", async (name) => {
    const run = await play(name);
    run.pass(HOUR);
    expect(run.session().state.value).toBe("done");
    expect(run.session().subagents.filter((a) => a.state === "running")).toEqual([]);
  });

  it("subagents: twelve of them, one nested, one failed, then done", async () => {
    const run = await play("subagents");
    run.pass(5000 + 600 * 11);
    expect(run.session().state.value).toBe("working");
    run.pass(HOUR);
    const agents = run.session().subagents;
    expect(agents).toHaveLength(12);
    expect(agents.filter((a) => a.parentId !== null)).toHaveLength(1);
    expect(agents.filter((a) => a.state === "failed")).toHaveLength(1);
    expect(run.session().state.value).toBe("done");
  });

  it("limit: waits with a reset time, then resumes", async () => {
    const run = await play("limit");
    run.pass(10_000);
    expect(run.session().state.value).toBe("waiting-limit");
    expect(run.session().limitResetsAt).not.toBeNull();
    expect(run.engine.limits?.value.fiveHour?.usedPercent).toBe(100);
    run.pass(HOUR);
    expect(run.session().state.value).toBe("done");
    expect(run.engine.limits?.value.fiveHour?.usedPercent).toBe(3);
  });

  it("error ends in error", async () => {
    const run = await play("error");
    run.pass(HOUR);
    expect(run.session().state.value).toBe("error");
  });

  it("permission: nothing is approved by itself; the card answers each request once", async () => {
    const run = await play("permission");
    run.pass(10 * HOUR);
    expect(run.session().state.value).toBe("needs-you");
    const first = run.session().pending[0]!;
    expect(first.answerable).toBe(true);
    expect(first.detail).toContain("\nnode scripts/check-export.mjs");
    expect(await run.api.answerPermission(run.id, first.id, { behavior: "allow" })).toBe(true);
    expect(await run.api.answerPermission(run.id, first.id, { behavior: "allow" })).toBe(false);
    run.pass(HOUR);
    const second = run.session().pending[0]!;
    expect(second.toolName).toBe("Write");
    await run.api.answerPermission(run.id, second.id, { behavior: "deny", message: "not now" });
    run.pass(HOUR);
    expect(run.session().state.value).toBe("done");
    expect(run.engine.events(run.id).filter((e) => e.type === "permission-denied")).toHaveLength(1);
  });

  it("permission: answering in the terminal closes the card", async () => {
    const run = await play("permission");
    run.pass(HOUR);
    const terminal = run.session().terminalId!;
    run.terminals.write(terminal, "1");
    await Promise.resolve();
    run.pass(HOUR);
    expect(run.session().pending[0]?.toolName).toBe("Write");
    run.terminals.write(terminal, "\x1b");
    await Promise.resolve();
    run.pass(HOUR);
    expect(run.session().pending).toEqual([]);
    expect(run.session().state.value).toBe("done");
  });

  it.each(["question", "plan"])("%s waits for the terminal", async (name) => {
    const run = await play(name);
    run.pass(HOUR);
    expect(run.session().state.value).toBe("needs-you");
    expect(run.session().pending[0]).toMatchObject({ kind: name, answerable: false });
    expect(await run.api.sendPrompt(run.id, "go on")).toBe(false);
    run.terminals.write(run.session().terminalId!, "1");
    await Promise.resolve();
    run.pass(HOUR);
    expect(run.session().state.value).toBe("done");
  });

  it("stop interrupts, and the session takes another prompt", async () => {
    const run = await play("subagents");
    run.pass(3000);
    await run.api.stop(run.id);
    expect(await run.api.sendPrompt(run.id, "start again")).toBe(true);
    run.pass(HOUR);
    expect(run.session().state.value).toBe("done");
  });

  it("closing the terminal ends the session", async () => {
    const run = await play("simple");
    await run.terminals.close(run.session().terminalId!, true);
    expect(run.session().state.value).toBe("ended");
  });

  it("night: six hours, sixty subagents, a pause, a report, and it is over", async () => {
    const { clock } = manualClock();
    const { api, engine } = createClaude(createTerminals(), "night", clock);
    const session = engine.sessions()[0]!;
    expect(session.state.value).toBe("done");
    expect(session.night).toBe(true);
    expect(session.subagents).toHaveLength(60);
    const summary = (await api.summary(session.id))!;
    expect(summary.durationMs).toBeGreaterThan(5.5 * HOUR);
    expect(summary.durationMs).toBeLessThanOrEqual(6.1 * HOUR);
    expect(summary.pauses).toHaveLength(1);
    expect(summary.refused).toHaveLength(1);
    expect(summary.commits).toHaveLength(4);
    expect(summary.compactions).toBe(1);
    expect(summary.testRuns).toMatchObject({ total: 5, lastPassed: true });
    expect(summary.reports).toHaveLength(1);
    const last = Math.max(...engine.events(session.id).map((e) => e.time));
    expect(clock.now() - last).toBeLessThan(HOUR / 2);
    console.log(`night: ${Math.round((last - session.startedAt) / 60_000)} min played`);
  });

  it("four: four different situations and a fifth", () => {
    const { clock } = manualClock();
    const { engine } = createClaude(createTerminals(), "four", clock);
    expect(engine.sessions().map((s) => s.state.value).sort()).toEqual(["done", "error", "needs-you", "needs-you", "working"]);
  });
});
