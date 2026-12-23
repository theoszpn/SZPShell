// The places of the Sessions view: up to four sessions side by side. A session keeps its place until the
// user moves it: terminals must not jump around when a state changes.
import type { ClaudeSession } from "@szpshell/core/types";
import { byAttention } from "./order";

export const CELLS = 4;

/** Choosing a session that is not on screen puts it where the chosen one was. */
export function chooseCell(cells: string[], selected: string | null, id: string): string[] {
  if (cells.includes(id)) return cells;
  if (cells.length === 0) return [id];
  const at = Math.max(0, selected === null ? 0 : cells.indexOf(selected));
  return cells.map((each, i) => (i === at ? id : each));
}

export function pinCell(cells: string[], id: string): string[] {
  return cells.includes(id) || cells.length >= CELLS ? cells : [...cells, id];
}

/** The last cell stays: the view always shows a session. */
export function unpinCell(cells: string[], selected: string | null, id: string): { slots: string[]; selected: string | null } {
  const at = cells.indexOf(id);
  if (at < 0 || cells.length < 2) return { slots: cells, selected };
  const slots = cells.filter((each) => each !== id);
  return { slots, selected: selected === id ? slots[Math.max(0, at - 1)]! : selected };
}

/**
 * What is on screen now: the places as they were, without the sessions that are gone or, beside others,
 * have no terminal any more. One terminal is never in two cells. With nothing chosen yet, the one that most needs attention.
 */
export function arrangeCells(sessions: ClaudeSession[], cells: string[], selected: string | null, hasTerminal: (s: ClaudeSession) => boolean): { slots: string[]; selected: string | null } {
  const byId = new Map(sessions.map((s) => [s.id, s]));
  const chosen = selected !== null && byId.has(selected) ? selected : null;
  let slots = [...new Set(cells)].filter((id) => byId.has(id)).slice(0, CELLS);
  if (chosen) slots = chooseCell(slots, chosen, chosen);
  if (slots.length > 1) slots = slots.filter((id) => id === chosen || hasTerminal(byId.get(id)!));
  const taken = new Set([chosen === null ? null : byId.get(chosen)!.terminalId]);
  slots = slots.filter((id) => {
    const terminalId = byId.get(id)!.terminalId;
    if (id === chosen || terminalId === null) return true;
    if (taken.has(terminalId)) return false;
    taken.add(terminalId);
    return true;
  });
  if (slots.length === 0 && sessions.length > 0) slots = [[...sessions].sort(byAttention)[0]!.id];
  return { slots, selected: chosen ?? slots[0] ?? null };
}
