import { describe, expect, it } from "vitest";
import { leftToBrowser, ON_SESSION_TERMINAL } from "../src/shell/shortcutTargets";

const terminal = { field: false, filled: false, selection: false };
const empty = { field: true, filled: false, selection: false };
const written = { field: true, filled: true, selection: false };

describe("Mac keys and where the keyboard is", () => {
  it("leaves copy and paste to a text field, and to selected page text", () => {
    expect([leftToBrowser(true, "copy", empty), leftToBrowser(true, "paste", empty)]).toEqual([true, true]);
    expect([leftToBrowser(true, "copy", terminal), leftToBrowser(true, "paste", terminal)]).toEqual([false, false]);
    expect(leftToBrowser(true, "copy", { ...terminal, selection: true })).toBe(true);
  });

  it("gives Command+Up and Down to a box that holds text, and to the blocks otherwise", () => {
    for (const id of ["previous-block", "next-block"] as const) {
      expect([leftToBrowser(true, id, written), leftToBrowser(true, id, empty), leftToBrowser(true, id, terminal)]).toEqual([true, false, false]);
    }
  });

  it("changes nothing on Windows", () => {
    for (const id of ["copy", "paste", "previous-block", "next-block"] as const) expect(leftToBrowser(false, id, written)).toBe(false);
  });

  it("lets a session's own terminal be copied from, pasted into and searched", () => {
    expect([...ON_SESSION_TERMINAL].sort()).toEqual(["copy", "find", "paste"]);
  });
});
