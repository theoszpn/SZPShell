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

describe("how a chord is written", () => {
  it("uses the key names of the interface's language and leaves the stored chord alone", async () => {
    const { setLanguage } = await import("../src/i18n");
    const { chordText } = await import("../src/shortcuts");
    setLanguage("fr");
    expect(chordText("Ctrl+Shift+ArrowUp")).toBe("Ctrl+Maj+Flèche haut");
    expect(chordText("Ctrl+Shift+PageDown")).toBe("Ctrl+Maj+Page suiv.");
    expect(chordText("Ctrl+Shift+Space")).toBe("Ctrl+Maj+Espace");
    setLanguage("en");
    expect(chordText("Ctrl+Shift+T")).toBe("Ctrl+Shift+T");
    expect(chordText("F1")).toBe("F1");
  });
});
