// What is remembered of Claude Code sessions: one append-only file of events per session, and a
// small index. Only safe details are written, with anything that looks like a secret masked.
import { appendFile, mkdir, readFile, readdir, rm, stat } from "node:fs/promises";
import path from "node:path";
import { maskSecrets } from "@szpshell/core/security/mask.ts";
import type { ClaudeEvent } from "@szpshell/core/types";

const MAX_READ = 32_000_000;
const MAX_EVENTS = 50_000;

/** A session id becomes a file name: nothing that Windows would read as a path or a device. */
export function isSessionId(value: unknown): value is string {
  return typeof value === "string" && /^[A-Za-z0-9][A-Za-z0-9._-]{0,99}$/.test(value) && !/^(con|prn|aux|nul|com\d|lpt\d)(\.|$)/i.test(value);
}

export const masked = (text: string): string => text.split("\n").map((line) => maskSecrets(line)).join("\n");

export function maskEvent(event: ClaudeEvent): ClaudeEvent {
  const details = { ...event.details };
  for (const key of ["command", "message", "reason", "path"]) {
    const value = details[key];
    if (typeof value === "string") details[key] = masked(value);
  }
  return { ...event, label: masked(event.label), details };
}

export class EventStore {
  private queue: Promise<unknown> = Promise.resolve();

  constructor(readonly folder: string) {}

  private file(sessionId: string): string {
    return path.join(this.folder, `${sessionId}.jsonl`);
  }

  private next<T>(job: () => Promise<T>): Promise<T> {
    const result = this.queue.then(job);
    this.queue = result.catch((error: unknown) => console.error("events:", error instanceof Error ? error.message : error));
    return result;
  }

  append(event: ClaudeEvent): void {
    if (!isSessionId(event.sessionId)) return;
    void this.next(async () => {
      await mkdir(this.folder, { recursive: true });
      await appendFile(this.file(event.sessionId), `${JSON.stringify(event)}\n`);
    }).catch(() => undefined);
  }

  read(sessionId: string, from = 0, to = Number.MAX_SAFE_INTEGER): Promise<ClaudeEvent[]> {
    if (!isSessionId(sessionId)) return Promise.resolve([]);
    return this.next(async () => {
      const file = this.file(sessionId);
      const info = await stat(file).catch(() => null);
      if (!info || info.size > MAX_READ) return [];
      const events: ClaudeEvent[] = [];
      for (const line of (await readFile(file, "utf8")).split("\n")) {
        try {
          const event = JSON.parse(line) as ClaudeEvent;
          if (typeof event?.time === "number" && typeof event.type === "string" && typeof event.details === "object" && event.time >= from && event.time <= to) events.push(event);
        } catch {
          /* an empty or half-written line */
        }
      }
      return events.slice(-MAX_EVENTS);
    });
  }

  private async files(): Promise<string[]> {
    return (await readdir(this.folder).catch(() => [])).filter((name) => name.endsWith(".jsonl"));
  }

  remove(sessionId: string | null): Promise<void> {
    return this.next(async () => {
      const names = sessionId === null ? await this.files() : isSessionId(sessionId) ? [`${sessionId}.jsonl`] : [];
      for (const name of names) await rm(path.join(this.folder, name), { force: true });
    });
  }

  /** Drops the histories nothing was added to for `keepDays`. */
  prune(keepDays: number, now: number): Promise<void> {
    return this.next(async () => {
      for (const name of await this.files()) {
        const info = await stat(path.join(this.folder, name)).catch(() => null);
        if (info && now - info.mtimeMs > keepDays * 86_400_000) await rm(path.join(this.folder, name), { force: true });
      }
    });
  }

  async size(): Promise<{ bytes: number; items: number }> {
    let bytes = 0;
    const names = await this.files();
    for (const name of names) bytes += (await stat(path.join(this.folder, name)).catch(() => null))?.size ?? 0;
    return { bytes, items: names.length };
  }

  async settled(): Promise<void> {
    await this.queue;
  }
}
