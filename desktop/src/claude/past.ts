// Past sessions, from Claude Code's own transcripts and settings. Strictly read-only.
import { createReadStream } from "node:fs";
import { readFile, readdir, stat } from "node:fs/promises";
import path from "node:path";
import { matches, MAX_TRANSCRIPT_LINE, pastSession, TranscriptReader, type FoundTranscript, type TranscriptMessage } from "@szpshell/core/claude/transcripts.ts";
import type { PastSession } from "@szpshell/core/types";
import { isSessionId } from "./store";

const MAX_FILES = 1000;
const MAX_FILE_BYTES = 64_000_000;

/** A small JSON file, or null. */
export async function readJson(file: string | null, max = 4_000_000): Promise<Record<string, unknown> | null> {
  if (!file) return null;
  try {
    if ((await stat(file)).size > max) return null;
    const value: unknown = JSON.parse((await readFile(file, "utf8")).replace(/^\uFEFF/, ""));
    return typeof value === "object" && value !== null && !Array.isArray(value) ? (value as Record<string, unknown>) : null;
  } catch {
    return null;
  }
}

/** Reads line by line without ever keeping a line longer than the reader wants. */
async function readTranscript(file: string): Promise<TranscriptReader> {
  const reader = new TranscriptReader();
  let rest = "";
  let skipping = false;
  const stream = createReadStream(file, { encoding: "utf8", end: MAX_FILE_BYTES });
  for await (const chunk of stream as AsyncIterable<string>) {
    const lines = (rest + chunk).split("\n");
    rest = lines.pop() ?? "";
    for (const line of lines) {
      if (!skipping) reader.feed(line);
      skipping = false;
    }
    if (rest.length > MAX_TRANSCRIPT_LINE) {
      rest = "";
      skipping = true;
    }
  }
  if (!skipping && rest) reader.feed(rest);
  return reader;
}

interface TranscriptFile {
  id: string;
  file: string;
  modified: number;
  size: number;
}

export class PastSessions {
  private readonly cache = new Map<string, { stamp: string; found: FoundTranscript }>();

  constructor(private readonly claudeHome: string | null) {}

  private async files(): Promise<TranscriptFile[]> {
    if (!this.claudeHome) return [];
    const root = path.join(this.claudeHome, "projects");
    const out: TranscriptFile[] = [];
    for (const project of await readdir(root, { withFileTypes: true }).catch(() => [])) {
      if (!project.isDirectory()) continue;
      const folder = path.join(root, project.name);
      for (const entry of await readdir(folder, { withFileTypes: true }).catch(() => [])) {
        const id = entry.name.slice(0, -".jsonl".length);
        if (!entry.isFile() || !entry.name.endsWith(".jsonl") || !isSessionId(id)) continue;
        const info = await stat(path.join(folder, entry.name)).catch(() => null);
        if (info) out.push({ id, file: path.join(folder, entry.name), modified: info.mtimeMs, size: info.size });
      }
    }
    return out.sort((a, b) => b.modified - a.modified).slice(0, MAX_FILES);
  }

  private async found(item: TranscriptFile): Promise<FoundTranscript | null> {
    const stamp = `${item.modified}:${item.size}`;
    const held = this.cache.get(item.file);
    if (held?.stamp === stamp) return held.found;
    try {
      const found = { id: item.id, modified: item.modified, facts: (await readTranscript(item.file)).facts() };
      this.cache.set(item.file, { stamp, found });
      return found;
    } catch {
      return null;
    }
  }

  async userSettings(): Promise<Record<string, unknown> | null> {
    return readJson(this.claudeHome && path.join(this.claudeHome, "settings.json"));
  }

  /** Claude Code deletes transcripts after this many days; 30 is its default. */
  async cleanupDays(): Promise<number> {
    const days = (await this.userSettings())?.cleanupPeriodDays;
    return typeof days === "number" && Number.isFinite(days) && days >= 0 ? days : 30;
  }

  async list(query: string, limit: number, open: Set<string>, now = Date.now()): Promise<{ sessions: PastSession[]; cleanupDays: number | null }> {
    const cleanup = await this.cleanupDays();
    const sessions: PastSession[] = [];
    for (const item of await this.files()) {
      if (sessions.length >= limit) break;
      const found = await this.found(item);
      // A transcript without anything said is not a session to come back to.
      if (!found || found.facts.messages === 0 || !matches(found, query)) continue;
      sessions.push(pastSession(found, cleanup, open.has(found.id), now));
    }
    return { sessions, cleanupDays: this.claudeHome ? cleanup : null };
  }

  async preview(sessionId: string): Promise<TranscriptMessage[] | null> {
    const item = (await this.files()).find((f) => f.id === sessionId);
    if (!item) return null;
    try {
      return (await readTranscript(item.file)).preview();
    } catch {
      return null;
    }
  }
}
