// Where a key pressed in the terminal goes while the input box is on screen. Pure, so that AltGr, dead
// keys and input methods can be checked one by one: a key must never be lost or typed twice.
import type { ClaudeState } from "@szpshell/core/types";

export interface KeyPress {
  key: string;
  ctrlKey: boolean;
  altKey: boolean;
  shiftKey: boolean;
  metaKey: boolean;
  altGraph: boolean;
}

export interface KeyContext {
  boxActive: boolean;
  hasSelection: boolean;
  isClaude: boolean;
  /** On a Mac, Control keys are the shell's: copy and paste are Command keys, handled as app shortcuts. */
  mac?: boolean;
}

export type KeyRoute =
  /** xterm handles it as usual. */
  | "terminal"
  | "copy"
  /** Left to the browser's own paste event. */
  | "paste"
  | "submit"
  /** Shift+Enter: a new line in the box, never a submit. */
  | "newline"
  | "history-up"
  | "history-search"
  /** The box takes the focus and the browser types the key there. */
  | "box"
  /** Same, but the key's default action would move the focus away. */
  | "box-only";

/** Keys that mean nothing to the box and must stay with the terminal. */
const TERMINAL_KEYS = /^(Shift|Control|Alt|AltGraph|Meta|CapsLock|NumLock|ScrollLock|ContextMenu|Escape|PageUp|PageDown|Insert|F\d+)$/;

export function routeKey(press: KeyPress, context: KeyContext): KeyRoute {
  // Windows reports AltGr as Ctrl+Alt, not always with the AltGraph flag. No shortcut uses Ctrl+Alt.
  const altGr = press.altGraph || (press.ctrlKey && press.altKey);
  const plainCtrl = press.ctrlKey && !press.altKey && !press.shiftKey && !altGr;
  const key = press.key.toLowerCase();
  if (!context.mac && plainCtrl && key === "c" && context.hasSelection) return "copy";
  // Claude Code pastes images itself: it gets the key.
  if (!context.mac && plainCtrl && key === "v") return context.isClaude ? "terminal" : "paste";
  if (!context.boxActive) return "terminal";
  if (plainCtrl && key === "r") return "history-search";
  if ((press.ctrlKey && !altGr) || press.metaKey || TERMINAL_KEYS.test(press.key)) return "terminal";
  if (press.key === "Enter") return press.shiftKey ? "newline" : "submit";
  if (press.key === "ArrowUp" && !press.shiftKey && !press.altKey) return "history-up";
  return press.key === "Tab" ? "box-only" : "box";
}

/**
 * Claude Code pastes images itself, so it gets Ctrl+V: but only while its session is alive and on screen.
 * Once `claude` has ended in a shell terminal, or the shell is back at its prompt, Ctrl+V pastes again.
 */
export function claudeHasKeyboard(info: { kind: string; state: string; claudeSessionId: string | null } | undefined, session: ClaudeState | undefined): boolean {
  if (!info || (info.kind !== "claude" && !info.claudeSessionId)) return false;
  if (info.state === "prompt" || info.state === "exited") return false;
  return session !== "ended" && session !== "error";
}
