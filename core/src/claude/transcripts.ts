// A tolerant reader of Claude Code's transcripts (~/.claude/projects/*/*.jsonl). The format is
// internal and can change at any release: every field may be missing, any line may be broken.
// Pure: whoever owns the files feeds the lines one by one.
import type { PastSession } from "../types";
import { bag, clean, list, str } from "./read";

/** A longer line holds file contents or tool output: nothing of it is wanted. */
export const MAX_TRANSCRIPT_LINE = 1_000_000;
const MAX_SEARCH_TEXT = 20_000;
const PREVIEW_EACH_SIDE = 6;
const PREVIEW_TEXT = 2000;

export interface TranscriptMessage {
  role: "user" | "assistant";
  text: string;
  time: number | null;
}

export interface TranscriptFacts {
  folder: string | null;
  name: string | null;
  firstPrompt: string | null;
  startedAt: number | null;
  lastTime: number | null;
  messages: number;
  /** Prompts of the user, bounded, for searching. */
  text: string;
}

/** The words of one message; tool calls and tool results are left out. */
function messageText(content: unknown): string {
  if (typeof content === "string") return content.slice(0, MAX_TRANSCRIPT_LINE);
  return list(content, 200)
    .map((part) => {
      const block = bag(part);
      return block?.type === "text" ? (str(block.text, 20_000) ?? "") : "";
    })
    .filter((text) => text !== "")
    .join("\n");
}

/** Text Claude Code wrote itself (command wrappers, caveats, interruptions) is not something said. */
const MACHINE = /^\s*(?:<[a-z][\w-]*>|\[Request interrupted|Caveat: )/i;

export class TranscriptReader {
  private folder: string | null = null;
  private title: string | null = null;
  private fallbackTitle: string | null = null;
  private firstPrompt: string | null = null;
  private startedAt: number | null = null;
  private lastTime: number | null = null;
  private messages = 0;
  private text = "";
  private readonly head: TranscriptMessage[] = [];
  private readonly tail: TranscriptMessage[] = [];

  feed(line: string): void {
    if (line.length > MAX_TRANSCRIPT_LINE) return;
    let data: unknown;
    try {
      data = JSON.parse(line);
    } catch {
      return;
    }
    const entry = bag(data);
    if (!entry) return;
    const type = str(entry.type, 40);
    const parsed = Date.parse(str(entry.timestamp, 40) ?? "");
    const time = Number.isNaN(parsed) ? null : parsed;
    if (time !== null) {
      this.startedAt = this.startedAt === null ? time : Math.min(this.startedAt, time);
      this.lastTime = this.lastTime === null ? time : Math.max(this.lastTime, time);
    }
    const cwd = str(entry.cwd, 1000);
    if (cwd !== null && this.folder === null) this.folder = clean(cwd, 1000) || null;

    // A name given by the user wins over one Claude Code made up.
    const custom = str(entry.customTitle, 200) ?? (type === "agent-name" ? str(entry.agentName, 200) : null);
    if (custom !== null) this.title = clean(custom, 120) || this.title;
    const made = str(entry.aiTitle, 200) ?? (type === "summary" ? str(entry.summary, 200) : null);
    if (made !== null) this.fallbackTitle = clean(made, 120) || this.fallbackTitle;

    if (type !== "user" && type !== "assistant") return;
    if (entry.isMeta === true || entry.isSidechain === true) return;
    const message = bag(entry.message);
    const said = messageText(message ? message.content : entry.content);
    if (said.trim() === "" || MACHINE.test(said)) return;
    this.messages++;
    const kept: TranscriptMessage = { role: type, text: clean(said, PREVIEW_TEXT), time };
    if (this.head.length < PREVIEW_EACH_SIDE) this.head.push(kept);
    else {
      this.tail.push(kept);
      if (this.tail.length > PREVIEW_EACH_SIDE) this.tail.shift();
    }
    if (type === "user") {
      this.firstPrompt ??= clean(said.replace(/\s+/g, " "), 300);
      if (this.text.length < MAX_SEARCH_TEXT) this.text += `${clean(said, MAX_SEARCH_TEXT - this.text.length)}\n`;
    }
  }

  facts(): TranscriptFacts {
    return {
      folder: this.folder,
      name: this.title ?? this.fallbackTitle,
      firstPrompt: this.firstPrompt,
      startedAt: this.startedAt,
      lastTime: this.lastTime,
      messages: this.messages,
      text: this.text,
    };
  }

  /** The first and the last messages. */
  preview(): TranscriptMessage[] {
    return [...this.head, ...this.tail];
  }
}

/** Days before Claude Code deletes a transcript, from the file's last change. */
export function daysLeft(modified: number, cleanupDays: number, now: number): number {
  return Math.max(0, Math.ceil(cleanupDays - (now - modified) / 86_400_000));
}

export interface FoundTranscript {
  id: string;
  modified: number;
  facts: TranscriptFacts;
}

function day(time: number | null): string {
  if (time === null) return "";
  const d = new Date(time);
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
}

/** Every word must be found in the folder, the dates, the name or the prompts. */
export function matches(found: FoundTranscript, query: string): boolean {
  const words = query.toLowerCase().split(/\s+/).filter(Boolean);
  if (words.length === 0) return true;
  const { facts } = found;
  const where = [facts.folder, facts.name, facts.text, day(facts.startedAt), day(found.modified), found.id].join("\n").toLowerCase();
  return words.every((word) => where.includes(word));
}

export function pastSession(found: FoundTranscript, cleanupDays: number, openElsewhere: boolean, now: number): PastSession {
  const { facts } = found;
  return {
    id: found.id,
    folder: facts.folder,
    name: facts.name,
    firstPrompt: facts.firstPrompt,
    startedAt: facts.startedAt,
    lastActivity: facts.lastTime ?? found.modified,
    messages: facts.messages,
    daysLeft: daysLeft(found.modified, cleanupDays, now),
    openElsewhere,
  };
}
