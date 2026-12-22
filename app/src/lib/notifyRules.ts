// When a Windows notification is worth raising (SPEC 7.6). Pure.
import type { ClaudeState } from "@szpshell/core/types";

export const LONG = 15_000;

export function commandNotice(input: { enabled: boolean; terminalOn: boolean; visible: boolean; duration: number; state: string }): "done" | "failed" | null {
  if (!input.enabled || !input.terminalOn || input.visible || input.duration <= LONG) return null;
  // Stopped by the user: he knows.
  if (input.state === "stopped") return null;
  return input.state === "failed" ? "failed" : "done";
}

/** True when the last line of the output reads like a question waiting for an answer. */
export function looksLikeQuestion(tail: string): boolean {
  const last = tail
    .replace(/\x1b\][^\x07\x1b]*(\x07|\x1b\\)/g, "")
    .replace(/\x1b\[[0-9;?]*[ -/]*[@-~]/g, "")
    .split(/\r?\n|\r/)
    .at(-1)!
    .trimEnd();
  return /(\[[yYnNoO]\/[yYnNoO]\]|\([yY](es)?\/[nN]o?\)|\b(password|passphrase|mot de passe)\b[^:]*:|\?)\s*:?$/i.test(last);
}

export function claudeNotice(input: { enabled: boolean; visible: boolean; before: ClaudeState | null; after: ClaudeState; workingFor: number }): "needs-you" | "done" | "error" | null {
  const { before, after } = input;
  if (!input.enabled || input.visible || before === null || before === after) return null;
  if (after === "needs-you") return "needs-you";
  if (after === "error") return "error";
  return after === "done" && before === "working" && input.workingFor > LONG ? "done" : null;
}
