// The simulated Claude Code: scripted hook and status-line messages, in the documented formats, fed to the
// same reducer as the desktop uses (core/claude/session.ts). Browser platform only.
import type { PermissionAnswer, Unsubscribe } from "@szpshell/core/api";
import { answerFromCard, applyHook, applyStatusLine, markGone, newSession, type Tracked } from "@szpshell/core/claude/session";
import type { ClaudeCommit, ClaudeEvent, ClaudeFileChange, ClaudeLimits, ClaudeSession, Timed } from "@szpshell/core/types";

export interface Clock {
  now: () => number;
  /** Runs `fn` later; returns how to cancel it. */
  later: (ms: number, fn: () => void) => () => void;
}

export const realClock: Clock = {
  now: () => Date.now(),
  later: (ms, fn) => {
    const timer = setTimeout(fn, ms);
    return () => clearTimeout(timer);
  },
};

/** What a script stops for. */
export type Step =
  | { type: "wait"; ms: number }
  /** A permission or plan dialog: resumes with the answer. */
  | { type: "answer"; requestId: string; plain: boolean }
  /** A numbered choice made in the terminal. */
  | { type: "choice" }
  /** The next prompt, typed or sent. */
  | { type: "prompt" };

export interface Answer {
  allowed: boolean;
  by: "card" | "terminal";
  message?: string;
}

export type Script = Generator<Step, void, unknown>;

export interface Facts {
  files: ClaudeFileChange[];
  commits: ClaudeCommit[];
  reports: string[];
}

/** Where a script writes what the terminal shows. */
export interface Screen {
  say: (lines: string[]) => void;
}

function emitter<T>() {
  const all = new Set<(value: T) => void>();
  return {
    add(listener: (value: T) => void): Unsubscribe {
      all.add(listener);
      return () => void all.delete(listener);
    },
    emit(value: T) {
      for (const listener of all) listener(value);
    },
  };
}

export class Engine {
  private readonly tracked = new Map<string, Tracked>();
  private readonly eventLog = new Map<string, ClaudeEvent[]>();
  private readonly runs = new Map<string, Run>();
  limits: Timed<ClaudeLimits> | null = null;
  readonly sessionChanged = emitter<ClaudeSession>();
  readonly eventAdded = emitter<ClaudeEvent>();
  readonly limitsChanged = emitter<Timed<ClaudeLimits>>();

  constructor(readonly clock: Clock = realClock) {}

  sessions(): ClaudeSession[] {
    return [...this.tracked.values()].map((t) => t.session);
  }

  session(id: string): ClaudeSession | null {
    return this.tracked.get(id)?.session ?? null;
  }

  events(id: string, from = 0, to = Number.MAX_SAFE_INTEGER): ClaudeEvent[] {
    return (this.eventLog.get(id) ?? []).filter((e) => e.time >= from && e.time <= to);
  }

  run(id: string): Run | null {
    return this.runs.get(id) ?? null;
  }

  forget(id: string | null): void {
    if (id === null) this.eventLog.clear();
    else this.eventLog.delete(id);
  }

  /** Takes a session away altogether. */
  drop(id: string): void {
    this.runs.get(id)?.cancel();
    this.runs.delete(id);
    this.tracked.delete(id);
    this.eventLog.delete(id);
  }

  private record(events: ClaudeEvent[]): void {
    for (const event of events) {
      const log = this.eventLog.get(event.sessionId) ?? [];
      log.push(event);
      this.eventLog.set(event.sessionId, log);
      this.eventAdded.emit(event);
    }
  }

  private keep(tracked: Tracked): void {
    this.tracked.set(tracked.session.id, tracked);
    this.sessionChanged.emit(tracked.session);
  }

  /** Changes what no hook carries: the terminal, night mode, the name. */
  patch(id: string, patch: Partial<ClaudeSession>): void {
    const current = this.tracked.get(id);
    if (current) this.keep({ memo: current.memo, session: { ...current.session, ...patch } });
  }

  create(id: string, folder: string, now: number, patch: Partial<ClaudeSession> = {}): void {
    const tracked = newSession(id, folder, now, patch.source ?? "connected");
    Object.assign(tracked.session, patch);
    this.keep(tracked);
  }

  hook(id: string, data: Record<string, unknown>, now: number, requestId?: string): void {
    const applied = applyHook(this.tracked.get(id) ?? null, { session_id: id, ...data }, now, requestId ? { requestId } : {});
    if (!applied) return;
    this.keep(applied.tracked);
    this.record(applied.events);
  }

  status(id: string, data: Record<string, unknown>, now: number): void {
    const applied = applyStatusLine(this.tracked.get(id) ?? null, { session_id: id, ...data }, now);
    if (!applied) return;
    this.keep(applied.tracked);
    if (applied.limits && (!this.limits || now >= this.limits.updatedAt)) {
      this.limits = { value: applied.limits, updatedAt: now };
      this.limitsChanged.emit(this.limits);
    }
  }

  /** The terminal of a session was closed. */
  gone(id: string): void {
    this.runs.get(id)?.cancel();
    const current = this.tracked.get(id);
    if (!current) return;
    const applied = markGone(current, this.clock.now(), false);
    this.keep({ memo: applied.tracked.memo, session: { ...applied.tracked.session, terminalId: null } });
    this.record(applied.events);
  }

  start(id: string, run: Run): void {
    this.runs.get(id)?.cancel();
    this.runs.set(id, run);
    run.advance();
  }

  answer(id: string, requestId: string, answer: PermissionAnswer): boolean {
    const current = this.tracked.get(id);
    const run = this.runs.get(id);
    if (!current || run?.waiting?.type !== "answer" || run.waiting.requestId !== requestId) return false;
    const applied = answerFromCard(current, requestId, answer.behavior === "allow", this.clock.now());
    if (!applied) return false;
    this.keep(applied.tracked);
    this.record(applied.events);
    run.resume({ allowed: answer.behavior === "allow", by: "card", ...(answer.behavior === "deny" && answer.message ? { message: answer.message } : {}) } satisfies Answer);
    return true;
  }
}

/**
 * One session playing its script. It starts `ago` milliseconds in the past: everything older than now is
 * applied at once with its own time, and the rest plays live.
 */
export class Run {
  waiting: Step | null = null;
  private cancelTimer: (() => void) | null = null;
  private virtual: number | null;
  private script: Script | null = null;
  private done = false;

  constructor(
    private readonly engine: Engine,
    ago: number,
    private readonly follow: (run: Run) => Script,
  ) {
    this.virtual = ago > 0 ? engine.clock.now() - ago : null;
  }

  now(): number {
    return this.virtual ?? this.engine.clock.now();
  }

  play(script: Script): this {
    this.script = script;
    return this;
  }

  cancel(): void {
    this.cancelTimer?.();
    this.cancelTimer = null;
    this.done = true;
    this.waiting = null;
  }

  /** The answer, choice or prompt the script was waiting for. */
  resume(value: unknown): void {
    if (this.done || !this.waiting || this.waiting.type === "wait") return;
    this.waiting = null;
    this.virtual = null;
    this.advance(value);
  }

  /** Esc: the script is abandoned and the session waits for another prompt. */
  interrupt(script: Script): void {
    this.cancelTimer?.();
    this.cancelTimer = null;
    this.waiting = null;
    this.virtual = null;
    this.script = script;
    this.advance();
  }

  advance(value?: unknown): void {
    let input = value;
    while (!this.done && this.script) {
      const next = this.script.next(input);
      input = undefined;
      if (next.done) {
        this.script = this.follow(this);
        continue;
      }
      const step = next.value;
      if (step.type !== "wait") {
        this.waiting = step;
        return;
      }
      if (this.virtual !== null && this.virtual + step.ms <= this.engine.clock.now()) {
        this.virtual += step.ms;
        continue;
      }
      this.virtual = null;
      this.waiting = step;
      this.cancelTimer = this.engine.clock.later(step.ms, () => {
        this.cancelTimer = null;
        this.waiting = null;
        this.advance();
      });
      return;
    }
  }
}
