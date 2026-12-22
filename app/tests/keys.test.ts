import { describe, expect, it } from "vitest";
import { claudeHasKeyboard, routeKey, type KeyPress } from "../src/terminal/keys";

const press = (key: string, extra: Partial<KeyPress> = {}): KeyPress => ({ key, ctrlKey: false, altKey: false, shiftKey: false, metaKey: false, altGraph: false, ...extra });
const shown = { boxActive: true, hasSelection: false, isClaude: false };
const hidden = { ...shown, boxActive: false };

// A routed "box" key is never also sent to the program, and the browser types it once into the box: the
// route alone decides that nothing is lost or doubled.
describe("keys pressed in the terminal while the box is shown", () => {
  it("sends every character to the box, AltGr ones included", () => {
    for (const key of ["a", "é", " ", "Backspace"]) expect(routeKey(press(key), shown)).toBe("box");
    for (const key of ["@", "#", "{", "}", "[", "]", "|", "\\", "~", "€"]) {
      expect(routeKey(press(key, { ctrlKey: true, altKey: true }), shown)).toBe("box");
      expect(routeKey(press(key, { altGraph: true }), shown)).toBe("box");
    }
  });

  it("sends dead keys and input methods to the box, where the composition then happens", () => {
    for (const key of ["Dead", "Process", "Compose"]) expect(routeKey(press(key), shown)).toBe("box");
    expect(routeKey(press("Dead", { shiftKey: true }), shown)).toBe("box");
  });

  it("leaves everything to the terminal when the box is away", () => {
    for (const key of ["a", "Dead", "Enter", "ArrowUp", "Tab"]) expect(routeKey(press(key), hidden)).toBe("terminal");
    expect(routeKey(press("r", { ctrlKey: true }), hidden)).toBe("terminal");
  });

  it("keeps the program's keys and the box's own", () => {
    expect(routeKey(press("c", { ctrlKey: true }), shown)).toBe("terminal");
    expect(routeKey(press("c", { ctrlKey: true }), { ...shown, hasSelection: true })).toBe("copy");
    expect(routeKey(press("v", { ctrlKey: true }), shown)).toBe("paste");
    expect(routeKey(press("v", { ctrlKey: true }), { ...shown, isClaude: true })).toBe("terminal");
    expect(routeKey(press("r", { ctrlKey: true }), shown)).toBe("history-search");
    expect(routeKey(press("ArrowUp"), shown)).toBe("history-up");
    expect(routeKey(press("Enter"), shown)).toBe("submit");
    expect(routeKey(press("Tab"), shown)).toBe("box-only");
    for (const key of ["Shift", "Escape", "PageUp", "F5", "AltGraph"]) expect(routeKey(press(key), shown)).toBe("terminal");
  });
});

describe("Shift+Enter in the terminal while the box is shown", () => {
  it("adds a line and never submits", () => {
    expect(routeKey(press("Enter", { shiftKey: true }), shown)).toBe("newline");
    expect(routeKey(press("Enter", { shiftKey: true }), hidden)).toBe("terminal");
  });
});

describe("who gets Ctrl+V", () => {
  const info = { kind: "powershell", state: "running", claudeSessionId: "s" };
  it("is Claude Code only while its session is alive and the shell is not at its prompt", () => {
    expect(claudeHasKeyboard(info, "working")).toBe(true);
    expect(claudeHasKeyboard({ ...info, kind: "claude", claudeSessionId: null }, undefined)).toBe(true);
    expect(claudeHasKeyboard(info, "ended")).toBe(false);
    expect(claudeHasKeyboard(info, "error")).toBe(false);
    expect(claudeHasKeyboard({ ...info, state: "prompt" }, "done")).toBe(false);
    expect(claudeHasKeyboard({ ...info, claudeSessionId: null }, undefined)).toBe(false);
  });
});
