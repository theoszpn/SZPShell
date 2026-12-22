import { describe, expect, it } from "vitest";
import { chordOf, chordsOf, isValidChord, SHORTCUTS, shortcutFor } from "../src/shortcuts";

const key = (k: string, mods: Partial<{ ctrlKey: boolean; shiftKey: boolean; altKey: boolean }> = {}) => ({ key: k, ctrlKey: false, shiftKey: false, altKey: false, metaKey: false, ...mods });

describe("shortcuts", () => {
  it("never uses Ctrl+Alt, which is AltGr on AZERTY", () => {
    for (const { chord } of SHORTCUTS) expect(chord).not.toMatch(/Alt/);
    expect(isValidChord("Ctrl+Alt+T")).toBe(false);
    expect(chordOf(key("t", { ctrlKey: true, altKey: true }))).toBeNull();
    expect(chordOf(key("@", { ctrlKey: true, altKey: true }))).toBeNull();
  });

  it("has no duplicate and only valid defaults", () => {
    const chords = SHORTCUTS.map((s) => s.chord);
    expect(new Set(chords).size).toBe(chords.length);
    expect(chords.every(isValidChord)).toBe(true);
  });

  it("leaves the program's own keys alone", () => {
    for (const k of ["c", "v", "d", "l", "r", "z"]) expect(shortcutFor(key(k, { ctrlKey: true }), {})).toBeNull();
    for (const k of ["a", "@", "{", "~", "Enter", "Escape", "Dead"]) expect(shortcutFor(key(k), {})).toBeNull();
  });

  it("matches the defaults and the user's choices", () => {
    expect(shortcutFor(key("M", { ctrlKey: true, shiftKey: true }), {})).toBe("toggle-mode");
    expect(shortcutFor(key("y", { ctrlKey: true, shiftKey: true }), { "toggle-mode": "Ctrl+Shift+Y" })).toBe("toggle-mode");
    expect(shortcutFor(key("M", { ctrlKey: true, shiftKey: true }), { "toggle-mode": "Ctrl+Shift+Y" })).toBeNull();
    expect(chordsOf({ "toggle-mode": "Ctrl+Alt+Y" })["toggle-mode"]).toBe("Ctrl+Shift+M");
    expect(shortcutFor(key("F1"), {})).toBe("help");
  });
});
