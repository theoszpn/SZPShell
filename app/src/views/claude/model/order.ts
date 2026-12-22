// Which session comes first, and which terminals the grid shows.
import { attentionRank } from "@szpshell/core/claude/session";
import type { ClaudeSession } from "@szpshell/core/types";

export const GRID_SIZE = 4;

/** Needs you first, the longest waiting first; then by state, the most recent first. */
export function byAttention(a: ClaudeSession, b: ClaudeSession): number {
  const rank = attentionRank(a.state.value) - attentionRank(b.state.value);
  if (rank !== 0) return rank;
  if (a.state.value === "needs-you") return (a.pending[0]?.askedAt ?? a.state.updatedAt) - (b.pending[0]?.askedAt ?? b.state.updatedAt);
  return b.startedAt - a.startedAt || a.id.localeCompare(b.id);
}

/**
 * The places of the grid. A session keeps its place while it has a terminal: terminals must not jump
 * around when a state changes. Free places go to the sessions started first.
 */
export function gridSlots(sessions: ClaudeSession[], previous: string[], hasTerminal: (s: ClaudeSession) => boolean): string[] {
  const usable = sessions.filter(hasTerminal).sort((a, b) => a.startedAt - b.startedAt);
  const kept = previous.filter((id) => usable.some((s) => s.id === id)).slice(0, GRID_SIZE);
  // A live session takes the place of an ended one when all places are taken.
  const free = usable.filter((s) => !kept.includes(s.id));
  for (const session of free) {
    if (kept.length < GRID_SIZE) kept.push(session.id);
    else if (session.state.value !== "ended") {
      const at = kept.findIndex((id) => usable.find((s) => s.id === id)?.state.value === "ended");
      if (at >= 0) kept[at] = session.id;
    }
  }
  return kept;
}

/** Puts a session in the grid, in the place of the one that needs the user least. */
export function bringIntoGrid(slots: string[], id: string, sessions: ClaudeSession[]): string[] {
  if (slots.includes(id)) return slots;
  if (slots.length < GRID_SIZE) return [...slots, id];
  const order = sessions.filter((s) => slots.includes(s.id)).sort(byAttention);
  const out = order[order.length - 1]?.id;
  return slots.map((each) => (each === out ? id : each));
}
