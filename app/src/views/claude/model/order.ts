// Which session comes first.
import { attentionRank } from "@szpshell/core/claude/session";
import type { ClaudeSession } from "@szpshell/core/types";

/** Needs you first, the longest waiting first; then by state, the most recent first. */
export function byAttention(a: ClaudeSession, b: ClaudeSession): number {
  const rank = attentionRank(a.state.value) - attentionRank(b.state.value);
  if (rank !== 0) return rank;
  if (a.state.value === "needs-you") return (a.pending[0]?.askedAt ?? a.state.updatedAt) - (b.pending[0]?.askedAt ?? b.state.updatedAt);
  return b.startedAt - a.startedAt || a.id.localeCompare(b.id);
}
