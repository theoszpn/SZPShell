// `/clear` and `/resume` inside Claude Code start another session in the same terminal. What showed the
// old one (the choice, its cell, the shell beside it) then belongs to the new one.
import type { ClaudeSession } from "@szpshell/core/types";

export interface Shown {
  sessions: Record<string, ClaudeSession>;
  slots: string[];
  selected: string | null;
  beside: Record<string, unknown>;
  owners: Record<string, string>;
}

/** The state once this update of one session is in. */
export function receiveSession<S extends Shown>(state: S, incoming: ClaudeSession): S {
  const { slots, selected, beside, owners } = state;
  const id = incoming.id;
  const terminalId = incoming.terminalId;
  const sessions = { ...state.sessions, [id]: incoming };
  const unchanged = { ...state, sessions };
  if (!terminalId) return unchanged;
  const previous = owners[terminalId];
  if (previous === undefined || previous === id) return { ...unchanged, owners: { ...owners, [terminalId]: id } };
  // A late word from the session that was replaced: it does not get the terminal back.
  if (incoming.state.value === "ended" || state.sessions[id]?.terminalId === terminalId) {
    return { ...unchanged, sessions: { ...sessions, [id]: { ...incoming, terminalId: null } } };
  }
  const old = sessions[previous];
  if (old?.terminalId === terminalId) sessions[previous] = { ...old, terminalId: null };
  const moved = { ...beside };
  if (moved[previous] !== undefined && moved[id] === undefined) {
    moved[id] = moved[previous];
    delete moved[previous];
  }
  return {
    ...state,
    sessions,
    slots: slots.includes(previous) ? slots.filter((each) => each !== id).map((each) => (each === previous ? id : each)) : slots,
    selected: selected === previous ? id : selected,
    beside: moved,
    owners: { ...owners, [terminalId]: id },
  };
}
