// What is sent to a shell for a text of the input box, or for a paste.
import type { ShellFamily } from "../types";

/** The chord PowerShell's integration binds to "fetch the box text and run it". */
export const PS_RUN_CHORD = "\x1b[24;6~";
/** The same, inserting without running. */
export const PS_INSERT_CHORD = "\x1b[23;6~";
/** The start of a bracketed paste, as terminals send it. */
export const PASTE_START = "\x1b[200~";
/**
 * What szp.zsh binds to zsh's own paste widget: the box text then reaches the line exactly, even
 * when the user's setup changes what an ordinary paste inserts (oh-my-zsh quotes addresses).
 */
export const ZSH_PASTE_START = "\x1b[299~";

/** CRLF becomes LF; every control character except tab and newline is removed. */
export function sanitizePaste(text: string): string {
  return text.replace(/\r\n?/g, "\n").replace(/[\u0000-\u0008\u000b-\u001f\u007f-\u009f]/g, "");
}

export interface ShellInput {
  family: ShellFamily;
  /** PowerShell reported that PSReadLine can take the box text. */
  box: boolean;
  /** The program asked for bracketed paste. */
  bracketedPaste: boolean;
  /** Keys were typed at this prompt. The line is cleared whatever this says: keys typed while a
   * command ran (Up, for one) reach the next prompt unseen. */
  dirty: boolean;
  /** What opens the paste of the box text, when not the usual sequence (zsh). */
  pasteStart?: string;
  /** Without bracketed paste, type newlines and tabs as quoted characters (bash 3.2 on macOS). */
  quotedInsert?: boolean;
}

export type SubmitPlan =
  /** Hand `text` over the private pipe, then write `keys`. */
  | { method: "pipe"; text: string; keys: string }
  | { method: "paste"; keys: string }
  /** `before` (clearing the line) is written on its own first; then one line per prompt. */
  | { method: "typed"; before: string; lines: string[] };

/** Null when the text cannot be handed over exactly: it must then be refused. */
export function planSubmit(raw: string, shell: ShellInput): SubmitPlan | null {
  const text = sanitizePaste(raw).replace(/\n+$/, "");
  if (shell.family === "powershell") {
    if (!shell.box) return null;
    return text ? { method: "pipe", text, keys: PS_RUN_CHORD } : { method: "typed", before: "", lines: [""] };
  }
  if (shell.family === "bash") {
    // Ctrl+E, Ctrl+U, always: nothing already on the line may join the box text.
    const clear = "\x05\x15";
    if (!text) return { method: "typed", before: clear, lines: [""] };
    if (shell.bracketedPaste) return { method: "paste", keys: `${clear}${shell.pasteStart ?? PASTE_START}${text}\x1b[201~\r` };
    // Ctrl+V takes the next key as a plain character: the line holds the text as it was written.
    if (shell.quotedInsert) return { method: "typed", before: clear, lines: [text.replace(/[\n\t]/g, "\x16$&")] };
    // Typed, a tab would ask for completion instead of being written.
    if (text.includes("\t")) return null;
    return { method: "typed", before: clear, lines: [text.replace(/\n/g, "\r")] };
  }
  // cmd clears its line with Escape and has no multi-line input.
  return { method: "typed", before: "\x1b", lines: text.replace(/\t/g, " ").split("\n") };
}

/**
 * Keys for a paste that must not run anything by itself. At a prompt without bracketed paste a
 * newline would be Enter, so the lines are joined; a running program receives them as typed.
 */
export function pasteKeys(raw: string, options: { bracketedPaste: boolean; atPrompt: boolean }): string {
  const text = sanitizePaste(raw);
  if (options.bracketedPaste) return `\x1b[200~${text.replace(/\n/g, "\r")}\x1b[201~`;
  if (options.atPrompt) return text.replace(/\n+$/, "").replace(/\n+/g, " ");
  return text.replace(/\n/g, "\r");
}
