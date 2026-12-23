// When a prompt may be sent from SZPShell: only to a session that waits for one. The desktop refuses the
// rest anyway; saying why beforehand is kinder than a refusal.
import type { ClaudeSession } from "@szpshell/core/types";
import { isSilent } from "./bridge";

/**
 * Whether writing to the session makes sense at all: its program runs and it is not over. An error from
 * which Claude Code came back to its prompt still counts. A program that stopped (`endedAt`) may have left
 * its shell behind in the same terminal, where a prompt would run as a command. Sending stays gated by
 * `sendBlock`.
 */
export function canCompose(session: ClaudeSession, exited: boolean): boolean {
  return session.terminalId !== null && !exited && session.endedAt === null && session.state.value !== "ended";
}

/** The key of the sentence that explains why nothing can be sent, or null when it can. */
export function sendBlock(session: ClaudeSession): string | null {
  if (session.terminalId === null || session.endedAt !== null || session.state.value === "ended") return "claude.composer.ended";
  if (session.state.value === "starting") return isSilent(session.state.value) ? "claude.head.bridgeOff" : "claude.head.starting";
  // A subagent's request counts too: a typed line could answer it.
  if (session.pending.length > 0 || session.state.value === "needs-you") return "claude.composer.asking";
  return session.state.value === "done" ? null : "claude.composer.busy";
}
