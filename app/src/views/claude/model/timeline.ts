// The arithmetic of the timeline: lanes, ticks, clusters and "what happened between".
import type { ClaudeEvent, ClaudeSubagent } from "@szpshell/core/types";

export interface Span {
  id: string;
  start: number;
  end: number;
}

/**
 * Packs bars into as few lanes as possible: a lane whose bar is over is used again. `gap` is the room
 * kept between two bars of a lane, in the same unit as the times.
 */
export function packLanes(spans: Span[], gap = 0): { lanes: number; of: Map<string, number> } {
  const ends: number[] = [];
  const of = new Map<string, number>();
  for (const span of [...spans].sort((a, b) => a.start - b.start || a.id.localeCompare(b.id))) {
    let lane = ends.findIndex((end) => end + gap <= span.start);
    if (lane < 0) lane = ends.length;
    ends[lane] = span.end;
    of.set(span.id, lane);
  }
  return { lanes: ends.length, of };
}

const MINUTE = 60_000;
const STEPS = [1, 2, 5, 10, 15, 30, 60, 120, 180, 360, 720, 1440].map((m) => m * MINUTE);

/** Round clock times inside [from, to], at most `most` of them. `offset` is the time zone's, in minutes. */
export function ticks(from: number, to: number, most: number, offset = new Date(from).getTimezoneOffset()): number[] {
  const span = Math.max(MINUTE, to - from);
  const step = STEPS.find((s) => span / s <= Math.max(1, most)) ?? STEPS[STEPS.length - 1]!;
  const shift = offset * MINUTE;
  const out: number[] = [];
  for (let at = Math.ceil((from - shift) / step) * step + shift; at <= to; at += step) out.push(at);
  return out;
}

/** Groups marks closer than `gap` so that they never overlap. */
export function cluster<T extends { time: number }>(items: T[], gap: number): Array<{ time: number; items: T[] }> {
  const out: Array<{ time: number; items: T[] }> = [];
  for (const item of [...items].sort((a, b) => a.time - b.time)) {
    const last = out[out.length - 1];
    if (last && item.time - last.time < gap) last.items.push(item);
    else out.push({ time: item.time, items: [item] });
  }
  return out;
}

export const KINDS = ["agents", "prompts", "tests", "commits", "questions", "refusals", "compactions", "pauses", "errors"] as const;
export type Kind = (typeof KINDS)[number];

export function kindOf(event: ClaudeEvent): Exclude<Kind, "agents" | "pauses"> | null {
  switch (event.type) {
    case "prompt":
      return "prompts";
    case "test-run":
      return "tests";
    case "commit":
      return "commits";
    case "question":
    case "permission-asked":
      return "questions";
    case "permission-denied":
      return "refusals";
    case "compact":
      return "compactions";
    case "error":
      return "errors";
    default:
      return null;
  }
}

/** Pauses for a usage limit: from the hit to the next sign of work, or to `end`. */
export function pauses(events: ClaudeEvent[], end: number): Span[] {
  const out: Span[] = [];
  let from: number | null = null;
  for (const e of [...events].sort((a, b) => a.time - b.time)) {
    if (e.type === "limit-hit") from ??= e.time;
    else if (from !== null && (e.type === "limit-resumed" || e.type === "prompt" || e.type === "tool" || e.type === "subagent-start")) {
      out.push({ id: `pause-${from}`, start: from, end: e.time });
      from = null;
    }
  }
  if (from !== null) out.push({ id: `pause-${from}`, start: from, end });
  return out;
}

/**
 * The two clock times of a question like "between 01:00 and 03:00", placed on the session's night:
 * the first is the one nearest after the session's start (an hour of slack), the second follows it.
 */
export function clockRange(from: string, to: string, sessionStart: number): { from: number; to: number } | null {
  const at = (text: string, after: number): number | null => {
    const found = /^(\d{1,2}):(\d{2})$/.exec(text.trim());
    if (!found || Number(found[1]) > 23 || Number(found[2]) > 59) return null;
    const day = new Date(after);
    day.setHours(Number(found[1]), Number(found[2]), 0, 0);
    if (day.getTime() < after) day.setDate(day.getDate() + 1);
    return day.getTime();
  };
  const start = at(from, sessionStart - 60 * MINUTE);
  if (start === null) return null;
  const end = at(to, start);
  return end === null ? null : { from: start, to: end };
}

export interface RangeFacts {
  prompts: number;
  tests: { total: number; failed: number };
  commits: number;
  questions: number;
  refusals: number;
  compactions: number;
  errors: number;
  pauses: number;
  agents: { started: number; finished: number; failed: number };
  /** The events worth listing, in order. */
  items: ClaudeEvent[];
}

export function rangeFacts(events: ClaudeEvent[], agents: ClaudeSubagent[], from: number, to: number): RangeFacts {
  const inside = (time: number) => time >= from && time <= to;
  const items = events.filter((e) => inside(e.time) && kindOf(e) !== null).sort((a, b) => a.time - b.time);
  const count = (kind: Kind) => items.filter((e) => kindOf(e) === kind).length;
  const tests = items.filter((e) => e.type === "test-run");
  return {
    prompts: count("prompts"),
    tests: { total: tests.length, failed: tests.filter((e) => e.details.passed === false).length },
    commits: count("commits"),
    questions: count("questions"),
    refusals: count("refusals"),
    compactions: count("compactions"),
    errors: count("errors"),
    pauses: pauses(events, to).filter((p) => p.start <= to && p.end >= from).length,
    agents: {
      started: agents.filter((a) => inside(a.startedAt)).length,
      finished: agents.filter((a) => a.endedAt !== null && inside(a.endedAt)).length,
      failed: agents.filter((a) => a.state === "failed" && a.endedAt !== null && inside(a.endedAt)).length,
    },
    items,
  };
}
