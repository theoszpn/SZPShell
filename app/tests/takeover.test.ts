// `/clear` and `/resume` give a terminal another session: what showed the old one follows. And the
// places of the Sessions view never keep a session that has no terminal.
import { newSession } from "@szpshell/core/claude/session";
import type { ClaudeSession } from "@szpshell/core/types";
import { describe, expect, it } from "vitest";
import { arrangeCells } from "../src/views/claude/model/cells";
import { receiveSession, type Shown } from "../src/views/claude/model/takeover";

const session = (id: string, terminalId: string | null, state: ClaudeSession["state"]["value"] = "working"): ClaudeSession => ({
  ...newSession(id, "C:\\Projets\\meteo", 0).session,
  terminalId,
  state: { value: state, updatedAt: 0 },
});

const before = (): Shown & { beside: Record<string, string> } => ({
  sessions: { other: session("other", "t2"), old: session("old", "t1") },
  slots: ["other", "old"],
  selected: "old",
  beside: { old: "shell" },
  owners: { t1: "old", t2: "other" },
});

const moved = { slots: ["other", "new"], selected: "new", beside: { new: "shell" }, owners: { t1: "new", t2: "other" } };

describe("a new session in the same terminal", () => {
  it("takes the choice, the place and the shell beside", () => {
    const after = receiveSession(before(), session("new", "t1"));
    expect(after).toMatchObject(moved);
    expect(after.sessions["old"]!.terminalId).toBeNull();
  });

  it("does so when the old one let go of the terminal first", () => {
    const released = receiveSession(before(), session("old", null, "ended"));
    expect(released.slots).toEqual(["other", "old"]);
    expect(receiveSession(released, session("new", "t1"))).toMatchObject(moved);
  });

  it("moves only the place of a session that is pinned and not chosen", () => {
    const after = receiveSession({ ...before(), selected: "other" }, session("new", "t1"));
    expect(after).toMatchObject({ slots: ["other", "new"], selected: "other" });
  });

  it("gives the old one nothing back on a late update", () => {
    const after = receiveSession(before(), session("new", "t1"));
    const late = receiveSession(after, session("old", "t1", "ended"));
    expect(late).toMatchObject(moved);
    expect(late.sessions["old"]!.terminalId).toBeNull();
  });

  it("goes back with /resume, in one place only", () => {
    const after = receiveSession(before(), session("new", "t1"));
    const again = receiveSession(after, session("old", "t1", "done"));
    expect(again).toMatchObject({ slots: ["other", "old"], selected: "old", beside: { old: "shell" } });
  });

  it("changes nothing on an ordinary update", () => {
    const state = before();
    expect(receiveSession(state, session("old", "t1", "done"))).toMatchObject({ slots: state.slots, selected: "old", owners: state.owners });
  });
});

describe("the places", () => {
  const has = (s: ClaudeSession) => s.terminalId !== null;

  it("never show one terminal twice, and keep the chosen one of the two", () => {
    const twice = [session("a", "t1"), session("b", "t1"), session("c", "t2")];
    expect(arrangeCells(twice, ["a", "c", "b"], "b", has).slots).toEqual(["c", "b"]);
    expect(arrangeCells(twice, ["a", "b", "c"], "c", has).slots).toEqual(["a", "c"]);
  });

  it("drop a stored session without a terminal, unless it is the chosen one", () => {
    const all = [session("a", "t1"), session("gone", null, "ended"), session("c", "t2")];
    expect(arrangeCells(all, ["a", "gone", "c"], "a", has).slots).toEqual(["a", "c"]);
    expect(arrangeCells(all, ["a", "gone"], "gone", has).slots).toEqual(["a", "gone"]);
  });
});
