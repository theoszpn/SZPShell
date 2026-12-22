// When a prompt may be sent from SZPShell: only to a session that waits for one. The desktop refuses the
// rest anyway; saying why beforehand is kinder than a refusal.
import type { ClaudeSession } from "@szpshell/core/types";

/** The key of the sentence that explains why nothing can be sent, or null when it can. */
export function sendBlock(session: ClaudeSession): string | null {
  if (session.terminalId === null || session.state.value === "ended") return "claude.composer.ended";
  if (session.state.value === "starting") return "claude.head.starting";
  // A subagent's request counts too: a typed line could answer it.
  if (session.pending.length > 0 || session.state.value === "needs-you") return "claude.composer.asking";
  return session.state.value === "done" ? null : "claude.composer.busy";
}
