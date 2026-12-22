// Everything SZPShell remembers lives in Electron's userData folder, as JSON written atomically
// with a schema version. Nothing is written in the user's projects. Adapted from SZPFlow (MIT).
import { randomBytes } from "node:crypto";
import { copyFile, mkdir, readFile, readdir, rename, rm, stat, writeFile } from "node:fs/promises";
import path from "node:path";

export const SCHEMA = 1;

export class Storage {
  /** Files that exist but could not be read: saving over them is refused until a read succeeds. */
  private readonly unreadable = new Set<string>();
  /** Saves to one file are queued: two quick saves can never finish out of order. */
  private readonly queues = new Map<string, Promise<void>>();

  constructor(private readonly root: string) {}

  private file(name: string): string {
    return path.join(this.root, `${name}.json`);
  }

  /** The stored value, or undefined when nothing usable is there. */
  async read(name: string): Promise<unknown> {
    const file = this.file(name);
    await this.queues.get(file)?.catch(() => undefined);
    let text: string;
    try {
      text = await readFile(file, "utf8");
      this.unreadable.delete(file);
    } catch (error) {
      // Only a missing file means "nothing saved yet".
      if ((error as NodeJS.ErrnoException).code === "ENOENT") this.unreadable.delete(file);
      else this.unreadable.add(file);
      return undefined;
    }
    try {
      const envelope = JSON.parse(text) as { schema?: unknown; data?: unknown } | null;
      if (typeof envelope?.schema === "number" && envelope.schema <= SCHEMA) return envelope.data;
    } catch {
      /* damaged */
    }
    // A damaged file, or one of a later version, is kept aside before the next save replaces it.
    await copyFile(file, `${file}.corrupt`).catch(() => undefined);
    return undefined;
  }

  /** Temporary file, then rename: a crash never leaves a half-written file. */
  write(name: string, data: unknown): Promise<void> {
    const file = this.file(name);
    if (this.unreadable.has(file)) return Promise.reject(new Error("the stored file could not be read, so it is not replaced"));
    const text = JSON.stringify({ schema: SCHEMA, data });
    return this.queue(file, async () => {
      await mkdir(this.root, { recursive: true });
      const temporary = `${file}.${randomBytes(4).toString("hex")}.tmp`;
      await writeFile(temporary, text);
      await rename(temporary, file);
    });
  }

  remove(name: string): Promise<void> {
    const file = this.file(name);
    return this.queue(file, async () => {
      await rm(file, { force: true });
      await rm(`${file}.corrupt`, { force: true });
    });
  }

  async size(name: string): Promise<number> {
    return (await stat(this.file(name)).catch(() => null))?.size ?? 0;
  }

  private queue(file: string, job: () => Promise<void>): Promise<void> {
    const next = (this.queues.get(file) ?? Promise.resolve()).catch(() => undefined).then(job);
    this.queues.set(file, next);
    void next
      .catch(() => undefined)
      .finally(() => {
        if (this.queues.get(file) === next) this.queues.delete(file);
      });
    return next;
  }

  /** Resolves once every save asked for is on disk. The app waits for this before it quits. */
  async settled(): Promise<void> {
    while (this.queues.size > 0) await Promise.all([...this.queues.values()].map((w) => w.catch(() => undefined)));
  }

  /** Temporary files left by a save that was interrupted (a crash, a power cut). */
  async removeStaleTemporaryFiles(): Promise<void> {
    for (const name of await readdir(this.root).catch(() => [])) {
      if (/\.json\.[0-9a-f]{8}\.tmp$/.test(name)) await rm(path.join(this.root, name), { force: true }).catch(() => undefined);
    }
  }
}
