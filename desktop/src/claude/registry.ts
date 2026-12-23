// Every Claude Code session SZPShell knows: applies what arrives, stores the events, tells the
// window, and remembers the sessions across restarts. The rules themselves are in core.
import { answerFromCard, applyHook, applyStatusLine, loseRequest, markGone, newSession, sessionIdOf, type Applied, type Tracked } from "@szpshell/core/claude/session.ts";
import type { ClaudeEvent, ClaudeLimits, ClaudeSession, ClaudeState, Timed } from "@szpshell/core/types";
import type { Storage } from "../storage";
import { isSessionId, maskEvent, masked, type EventStore } from "./store";

export interface SessionRecord {
  tracked: Tracked;
  /** Commit that was HEAD when the session started, "empty" for a repository without one. */
  startHead: string | null;
  /** What was already not committed then: not counted as the session's changes. */
  startDirty?: Record<string, string>;
}

export interface RegistryOutput {
  session(session: ClaudeSession): void;
  event(event: ClaudeEvent): void;
  limits(limits: Timed<ClaudeLimits>): void;
  /** A held request must be let go of, without any decision. */
  release(requestId: string): void;
  /** A session appeared that nobody announced (typed by hand, or after /clear). */
  discovered(session: ClaudeSession): void;
}

const STATES: ClaudeState[] = ["starting", "needs-you", "working", "waiting-limit", "done", "error", "ended"];
const SAVE_DELAY_MS = 500;
const MAX_REMEMBERED = 500;

/** The copy written to disk: no pending request, and texts shortened and masked. */
function stored(record: SessionRecord): unknown {
  const s = record.tracked.session;
  const short = (text: string) => masked(text).slice(0, 300);
  return {
    startHead: record.startHead,
    startDirty: record.startDirty,
    session: {
      ...s,
      pending: [],
      now: null,
      terminalId: null,
      waitingReason: null,
      lastPrompt: s.lastPrompt === null ? null : short(s.lastPrompt),
      lastError: s.lastError === null ? null : short(s.lastError),
      lastMessage: s.lastMessage && { ...s.lastMessage, value: short(s.lastMessage.value) },
      goal: s.goal && { ...s.goal, value: short(s.goal.value) },
      subagents: s.subagents.map((a) => ({ ...a, task: short(a.task), lastAction: a.lastAction && short(a.lastAction), finalMessage: a.finalMessage && short(a.finalMessage) })),
    },
  };
}

function restored(value: unknown): SessionRecord | null {
  const item = value as { startHead?: unknown; startDirty?: unknown; session?: Partial<ClaudeSession> } | null;
  const s = item?.session;
  if (!s || !isSessionId(s.id) || typeof s.folder !== "string" || typeof s.startedAt !== "number") return null;
  const base = newSession(s.id, s.folder, s.startedAt);
  if (!s.state || !STATES.includes(s.state.value)) return null;
  const session = { ...base.session, ...s, pending: [], subagents: Array.isArray(s.subagents) ? s.subagents : [], source: s.source === "limited" ? ("limited" as const) : ("connected" as const) };
  const dirty = typeof item.startDirty === "object" && item.startDirty !== null ? (item.startDirty as Record<string, string>) : undefined;
  return { tracked: { ...base, session }, startHead: typeof item.startHead === "string" ? item.startHead : null, ...(dirty ? { startDirty: dirty } : {}) };
}

export class Registry {
  private readonly records = new Map<string, SessionRecord>();
  private accountLimits: Timed<ClaudeLimits> | null = null;
  private saveTimer: ReturnType<typeof setTimeout> | null = null;

  constructor(
    private readonly events: EventStore,
    private readonly index: Storage,
    private readonly output: RegistryOutput,
    private readonly now: () => number = Date.now,
  ) {}

  /** Brings back what was known. A session whose process is gone is ended, or failed if it was at work. */
  async load(keepDays: number): Promise<void> {
    const now = this.now();
    await this.events.prune(keepDays, now);
    const data = (await this.index.read("sessions")) as { sessions?: unknown[]; limits?: Timed<ClaudeLimits> } | undefined;
    if (data?.limits && typeof data.limits.updatedAt === "number") this.accountLimits = data.limits;
    for (const item of Array.isArray(data?.sessions) ? data.sessions : []) {
      const record = restored(item);
      if (!record) continue;
      const s = record.tracked.session;
      if (now - (s.endedAt ?? s.state.updatedAt) > keepDays * 86_400_000) continue;
      this.records.set(s.id, record);
      if (s.state.value !== "ended" && s.state.value !== "error") this.gone(s.id, s.state.value !== "done");
    }
  }

  get(id: string): SessionRecord | null {
    return this.records.get(id) ?? null;
  }

  list(): ClaudeSession[] {
    return [...this.records.values()].map((r) => r.tracked.session);
  }

  limits(): Timed<ClaudeLimits> | null {
    return this.accountLimits;
  }

  /** A session SZPShell is about to start: its card exists before the first event. */
  register(id: string, folder: string, patch: Partial<ClaudeSession>, start: { head: string; dirty: Record<string, string> } | null): void {
    const tracked = newSession(id, folder, this.now());
    Object.assign(tracked.session, patch);
    const record: SessionRecord = { tracked, startHead: start?.head ?? null, ...(start ? { startDirty: start.dirty } : {}) };
    this.records.set(id, record);
    this.changed(record);
  }

  setStart(id: string, start: { head: string; dirty: Record<string, string> } | null): void {
    const record = this.records.get(id);
    if (!record || !start) return;
    record.startHead = start.head;
    record.startDirty = start.dirty;
    this.save();
  }

  private changed(record: SessionRecord): void {
    this.output.session(record.tracked.session);
    this.save();
  }

  private apply(record: SessionRecord, applied: Applied): void {
    record.tracked = applied.tracked;
    for (const event of applied.events) {
      const safe = maskEvent(event);
      this.events.append(safe);
      this.output.event(safe);
    }
    for (const effect of applied.effects) if (effect.type === "request-closed") this.output.release(effect.requestId);
    this.changed(record);
  }

  /**
   * The record of a message's session, attached to the terminal it came from. A terminal belongs to
   * one record: after /clear or /resume the earlier one lets go of it. `name` is the hook's event.
   */
  private attach(id: string, current: Tracked, terminalId: string | null, name?: unknown): SessionRecord {
    let record = this.records.get(id);
    const found = !record;
    if (!record) {
      record = { tracked: current, startHead: null };
      // The night carries over when the session in a terminal changes (/clear, resume).
      const before = terminalId ? this.list().find((s) => s.terminalId === terminalId) : undefined;
      current.session.night = before?.night ?? false;
      this.records.set(id, record);
    }
    record.tracked = current;
    if (terminalId) this.claim(record, terminalId, found || name === "SessionStart", name === "SessionEnd");
    if (found) this.output.discovered(current.session);
    return record;
  }

  /**
   * Hooks do not wait for each other, so a late message of the earlier session must not take the
   * terminal back: only a session that starts or is new takes it from one that is not over yet.
   */
  private claim(record: SessionRecord, terminalId: string, starting: boolean, ending: boolean): void {
    const held = [...this.records.values()].filter((other) => other !== record && other.tracked.session.terminalId === terminalId);
    const over = held.every(({ tracked }) => tracked.session.state.value === "ended" || tracked.session.state.value === "error");
    if (held.length > 0 && (ending || !(starting || over))) return;
    for (const other of held) {
      other.tracked = { ...other.tracked, session: { ...other.tracked.session, terminalId: null } };
      this.changed(other);
    }
    record.tracked.session.terminalId = terminalId;
  }

  /**
   * `requestId` is set when the server holds the message's answer. `marker` is the terminal the
   * message names, even one that no longer exists.
   */
  hook(message: unknown, terminalId: string | null, requestId: string | null, marker: string | null = terminalId): void {
    const id = sessionIdOf(message);
    if (id !== null && isSessionId(id)) {
      const before = this.records.get(id)?.tracked.session.terminalId;
      if (before && marker && before !== marker) {
        const name = (message as { hook_event_name?: unknown }).hook_event_name;
        // Hooks do not wait for each other: the end of an earlier life can arrive after the resume.
        if (name === "SessionEnd") return;
        // Started again in another terminal: the earlier life is over, with what it was asking.
        if (name === "SessionStart" && terminalId) this.gone(id, false);
      }
      const current = this.records.get(id)?.tracked ?? null;
      const applied = applyHook(current, message, this.now(), requestId ? { requestId } : {});
      const name = (message as { hook_event_name?: unknown }).hook_event_name;
      if (applied) this.apply(this.attach(id, applied.tracked, terminalId, name), applied);
    }
    // A request no card shows is not held: the terminal's dialog is the only place to answer it.
    if (requestId && !(id !== null && this.records.get(id)?.tracked.session.pending.some((p) => p.id === requestId))) this.output.release(requestId);
  }

  statusLine(message: unknown, terminalId: string | null): string | null {
    const id = sessionIdOf(message);
    if (id === null || !isSessionId(id)) return null;
    const applied = applyStatusLine(this.records.get(id)?.tracked ?? null, message, this.now());
    if (!applied) return null;
    this.changed(this.attach(id, applied.tracked, terminalId));
    if (applied.limits) {
      this.accountLimits = { value: applied.limits, updatedAt: this.now() };
      this.output.limits(this.accountLimits);
    }
    return id;
  }

  /**
   * The card's answer reached a hook that was still waiting. `late`: keys were typed in the
   * terminal since the question, so the dialog there may have been answered first.
   */
  answered(id: string, requestId: string, allowed: boolean, late = false): void {
    const record = this.records.get(id);
    const applied = record && answerFromCard(record.tracked, requestId, allowed, this.now());
    if (!record || !applied) return;
    if (late) for (const event of applied.events) if (event.details.by === "card") event.details.by = "card-late";
    this.apply(record, applied);
  }

  lose(requestId: string): void {
    for (const record of this.records.values()) {
      const tracked = loseRequest(record.tracked, requestId);
      if (!tracked) continue;
      record.tracked = tracked;
      this.changed(record);
    }
  }

  gone(id: string, crashed: boolean): void {
    const record = this.records.get(id);
    if (!record) return;
    const state = record.tracked.session.state.value;
    if (state === "ended" || state === "error") return;
    this.apply(record, markGone(record.tracked, this.now(), crashed));
  }

  rename(id: string, name: string): void {
    const record = this.records.get(id);
    if (!record) return;
    record.tracked = { ...record.tracked, session: { ...record.tracked.session, name: name || null } };
    this.changed(record);
  }

  /** The session's program never started: the card says so, and can be removed like any ended one. */
  fail(id: string, error: string): void {
    const record = this.records.get(id);
    if (!record) return;
    const now = this.now();
    const session: ClaudeSession = { ...record.tracked.session, state: { value: "ended", updatedAt: now }, endedAt: now, terminalId: null, lastError: error.slice(0, 300) };
    record.tracked = { ...record.tracked, session };
    this.changed(record);
  }

  /** Puts back the record that a start which failed had replaced. */
  restore(record: SessionRecord): void {
    this.records.set(record.tracked.session.id, record);
    this.changed(record);
  }

  forget(id: string): void {
    if (this.records.delete(id)) this.save();
  }

  /** Removes histories; a session that is over is forgotten altogether. */
  async remove(id: string | null): Promise<void> {
    for (const [key, record] of this.records) {
      const state = record.tracked.session.state.value;
      if ((id === null || key === id) && (state === "ended" || state === "error")) this.records.delete(key);
    }
    await this.events.remove(id);
    this.save();
    await this.flush();
  }

  private save(): void {
    this.saveTimer ??= setTimeout(() => void this.flush().catch((error: unknown) => console.error("sessions:", error)), SAVE_DELAY_MS);
  }

  async flush(): Promise<void> {
    if (this.saveTimer) clearTimeout(this.saveTimer);
    this.saveTimer = null;
    const newest = [...this.records.values()].sort((a, b) => b.tracked.session.startedAt - a.tracked.session.startedAt).slice(0, MAX_REMEMBERED);
    await this.index.write("sessions", { sessions: newest.map(stored), limits: this.accountLimits });
    await this.events.settled();
  }
}
