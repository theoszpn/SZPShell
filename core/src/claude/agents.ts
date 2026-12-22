// Sessions seen from outside, through `claude agents --json --all` (SPEC 8.1). Every field may be
// missing: what cannot be read is left out, never guessed.
import type { ClaudeSession, ClaudeState, PendingRequest, WaitingReason } from "../types";
import { bag, clean, list, num, str, type Bag } from "./read";
import { newSession, sessionIdOf } from "./session";

export interface OutsideSession {
  id: string;
  folder: string;
  name: string | null;
  startedAt: number | null;
  state: ClaudeState;
  waitingFor: string;
}

const STATUS: Record<string, ClaudeState> = { busy: "working", waiting: "needs-you", idle: "done" };
const BACKGROUND: Record<string, ClaudeState> = {
  working: "working",
  running: "working",
  blocked: "needs-you",
  waiting: "needs-you",
  needs_input: "needs-you",
  done: "done",
  completed: "done",
  failed: "error",
  error: "error",
  stopped: "ended",
};

const own = (map: Record<string, ClaudeState>, key: unknown): ClaudeState | null => {
  const text = str(key, 40)?.toLowerCase();
  return text !== undefined && Object.hasOwn(map, text) ? map[text]! : null;
};

function entry(item: Bag): OutsideSession | null {
  const id = sessionIdOf({ session_id: str(item.sessionId, 100) ?? str(item.id, 100) });
  const folder = clean(str(item.cwd, 1000) ?? "", 1000);
  if (id === null || folder === "") return null;
  const name = clean(str(item.name, 200) ?? "", 120);
  return {
    id,
    folder,
    name: name || null,
    startedAt: num(item.startedAt),
    // A live process says what it does; a finished background session only has its own state.
    state: own(STATUS, item.status) ?? own(BACKGROUND, item.state) ?? "ended",
    waitingFor: clean(str(item.waitingFor, 500) ?? "", 200),
  };
}

/** Empty for anything that is not the expected array. */
export function parseAgents(output: string): OutsideSession[] {
  let data: unknown;
  try {
    data = JSON.parse(output);
  } catch {
    return [];
  }
  const seen = new Set<string>();
  const out: OutsideSession[] = [];
  for (const item of list(data, 500)) {
    const found = bag(item);
    const read = found ? entry(found) : null;
    if (read && !seen.has(read.id)) {
      seen.add(read.id);
      out.push(read);
    }
  }
  return out;
}

function waiting(text: string): WaitingReason {
  if (/permission/i.test(text)) return "permission";
  if (/plan/i.test(text)) return "plan";
  return /question/i.test(text) ? "question" : "input";
}

/** A card for a session seen from outside: it can be looked at, never answered. */
export function outsideSession(seen: OutsideSession, now: number): ClaudeSession {
  const { session } = newSession(seen.id, seen.folder, seen.startedAt ?? now, "limited");
  session.name = seen.name;
  session.state = { value: seen.state, updatedAt: now };
  if (seen.state === "needs-you") {
    const reason = waiting(seen.waitingFor);
    const request: PendingRequest = {
      id: `agents-${seen.id}`,
      kind: reason === "plan" ? "plan" : reason === "permission" ? "permission" : "question",
      toolName: "",
      detail: seen.waitingFor,
      askedAt: now,
      answerable: false,
    };
    session.pending = [request];
    session.waitingReason = reason;
  }
  if (seen.state === "ended") session.endedAt = now;
  return session;
}
