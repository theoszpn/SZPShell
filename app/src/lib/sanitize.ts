// What comes from a terminal or the clipboard is not trusted.

/** A title safe to show: no control or direction-changing characters, short. */
export function cleanTitle(title: string, max = 80): string {
  const clean = title.replace(/[\u0000-\u001f\u007f-\u009f\u200b-\u200f\u2028-\u202e\u2066-\u2069\ufeff]/g, "").trim();
  return clean.length > max ? `${clean.slice(0, max - 1)}…` : clean;
}

/** Pasted text: line endings normalised, control characters (ESC included) removed, tabs kept. */
export function cleanPaste(text: string): string {
  return text.replace(/\r\n?/g, "\n").replace(/[\u0000-\u0008\u000b-\u001f\u007f-\u009f]/g, "");
}

export function lineCount(text: string): number {
  return text.replace(/\n+$/, "").split("\n").length;
}

/**
 * Several lines ask first whenever the program could run them one by one: in plain mode, and anywhere
 * bracketed paste is not on. A full-screen program that asked for bracketed paste is left alone.
 */
export function needsPasteConfirm(text: string, terminal: { mode: "improved" | "plain"; state: string; bracketedPaste: boolean }): boolean {
  if (!text.includes("\n")) return false;
  if (!terminal.bracketedPaste) return true;
  return terminal.mode === "plain" && terminal.state !== "fullscreen";
}
