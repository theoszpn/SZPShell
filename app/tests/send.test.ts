import type { ClaudeSession, ClaudeState, PendingRequest } from "@szpshell/core/types";
import { describe, expect, it } from "vitest";
import { isSilent } from "../src/views/claude/model/bridge";
import { prettyDetail } from "../src/lib/detail";
import { canCompose, sendBlock } from "../src/views/claude/model/send";

const session = (state: ClaudeState, pending: PendingRequest[] = [], terminalId: string | null = "t") => ({ terminalId, pending, endedAt: null, state: { value: state, updatedAt: 0 } }) as unknown as ClaudeSession;

describe("sending a prompt", () => {
  it("is possible only for a session that is done and asks nothing", () => {
    expect(sendBlock(session("done"))).toBeNull();
    for (const state of ["starting", "needs-you", "working", "waiting-limit", "error", "ended"] as const) expect(sendBlock(session(state)), state).not.toBeNull();
    // A subagent's request, while the main session looks done.
    expect(sendBlock(session("done", [{ id: "r" } as PendingRequest]))).toBe("claude.composer.asking");
    expect(sendBlock(session("done", [], null))).toBe("claude.composer.ended");
    expect(sendBlock(session("starting"))).toBe("claude.head.starting");
    const unheard = { ...session("starting"), source: "limited" as const };
    expect(sendBlock(unheard)).toBe("claude.head.bridgeOff");
    expect(isSilent(unheard)).toBe(true);
    expect(isSilent(session("starting"))).toBe(false);
    // Known to be limited, but heard from: it says its state.
    expect(isSilent({ ...session("done"), source: "limited" })).toBe(false);
  });
});

describe("offering to write to a session", () => {
  it("needs a running program in a session that is not over", () => {
    for (const state of ["starting", "needs-you", "working", "waiting-limit", "done", "error"] as const) expect(canCompose(session(state), false), state).toBe(true);
    expect(canCompose(session("ended"), false)).toBe(false);
    expect(canCompose(session("error"), true)).toBe(false);
    // Claude Code crashed: its shell may be waiting in the same terminal.
    expect(canCompose({ ...session("error"), endedAt: 5 }, false)).toBe(false);
    expect(canCompose(session("error", [], null), false)).toBe(false);
  });
});

describe("the arguments of an unknown tool", () => {
  it("are laid out without changing a character of any value", () => {
    const raw = '{"id":12345678901234567890,"text":"a, {b}: \\"c\\"\\n","list":[1,[]],"none":{}}';
    const shown = prettyDetail("mcp__x__y", raw);
    expect(shown).toBe('{\n  "id": 12345678901234567890,\n  "text": "a, {b}: \\"c\\"\\n",\n  "list": [\n    1,\n    []\n  ],\n  "none": {}\n}');
  });
  it("leaves commands, paths and what is not JSON exactly as they are", () => {
    expect(prettyDetail("Bash", '{"a":1}')).toBe('{"a":1}');
    expect(prettyDetail("Write", "C:\\p\\a.txt")).toBe("C:\\p\\a.txt");
    expect(prettyDetail("mcp__x", "{not json")).toBe("{not json");
  });
});
