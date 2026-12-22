// What is remembered of Claude Code sessions: one append-only file of events per session, and a
// small index. Only safe details are written, with anything that looks like a secret masked.
import { createReadStream } from "node:fs";
import { appendFile, mkdir, readdir, rm, stat } from "node:fs/promises";
import { createInterface } from "node:readline";
import path from "node:path";
import { maskSecrets } from "@szpshell/core/security/mask.ts";
import type { ClaudeEvent } from "@szpshell/core/types";

const MAX_EVENTS = 50_000;
/** Events that come by the thousand. The others are kept apart, so that counts stay right. */
const FREQUENT = new Set(["tool", "status", "task", "notification"]);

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

/** The last `size` things pushed. */
class Last<T> {
  private readonly ring: T[] = [];
  private next = 0;

  constructor(private readonly size: number) {}

  push(item: T): void {
    if (this.ring.length < this.size) this.ring.push(item);
    else this.ring[this.next] = item;
    this.next = (this.next + 1) % this.size;
  }

  items(): T[] {
    return this.ring;
  }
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

  /** The file is streamed whatever its size: the last events are kept, rare kinds longest. */
  read(sessionId: string, from = 0, to = Number.MAX_SAFE_INTEGER): Promise<ClaudeEvent[]> {
    if (!isSessionId(sessionId)) return Promise.resolve([]);
    return this.next(async () => {
      const file = this.file(sessionId);
      if (!(await stat(file).catch(() => null))) return [];
      const kept = [new Last<[number, ClaudeEvent]>(MAX_EVENTS), new Last<[number, ClaudeEvent]>(MAX_EVENTS)] as const;
      let order = 0;
      for await (const line of createInterface({ input: createReadStream(file, "utf8"), crlfDelay: Infinity })) {
        try {
          const event = JSON.parse(line) as ClaudeEvent;
          if (typeof event?.time === "number" && typeof event.type === "string" && typeof event.details === "object" && event.time >= from && event.time <= to)
            kept[FREQUENT.has(event.type) ? 0 : 1].push([order++, event]);
        } catch {
          /* an empty or half-written line */
        }
      }
      return [...kept[0].items(), ...kept[1].items()].sort((a, b) => a[0] - b[0]).map(([, event]) => event);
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
