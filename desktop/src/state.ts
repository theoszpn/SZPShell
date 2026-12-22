// The stored state behind `StateApi`: settings, layouts, history and simple lists.
import type { SavedCommand, SavedPrompt, SessionSnapshot, Settings, SshHost, StoredDataInfo, Workspace } from "@szpshell/core/types";
import { looksSecret } from "@szpshell/core/shell/secrets";
import type { Storage } from "./storage";
import * as check from "./validate";

export interface HistoryEntry {
  text: string;
  cwd: string | null;
  time: number;
}

export interface Visit {
  path: string;
  count: number;
  last: number;
}

const MAX_HISTORY = 5000;
const MAX_VISITS = 500;

const FILES: Partial<Record<StoredDataInfo["kind"], string[]>> = {
  settings: ["settings", "ssh-hosts"],
  history: ["history"],
  commands: ["commands", "prompts"],
  folders: ["folders", "folder-index"],
  projects: ["projects"],
  workspaces: ["workspaces", "snapshot"],
};

/** Keeps what is well-formed of a stored list: one damaged entry must not lose the others. */
function readable<T>(value: unknown, whole: (v: unknown) => T[]): T[] {
  if (!Array.isArray(value)) return [];
  return value.flatMap((item) => {
    try {
      return whole([item]);
    } catch {
      return [];
    }
  });
}

export class State {
  private current: Settings = check.DEFAULT_SETTINGS;
  private historyCache: HistoryEntry[] | null = null;
  private visitCache: Visit[] | null = null;

  constructor(private readonly storage: Storage) {}

  async load(): Promise<Settings> {
    this.current = check.mergeSettings(check.DEFAULT_SETTINGS, await this.storage.read("settings"));
    return this.current;
  }

  get settings(): Settings {
    return this.current;
  }

  async saveSettings(patch: unknown): Promise<Settings> {
    this.current = check.mergeSettings(this.current, patch);
    await this.storage.write("settings", this.current);
    return this.current;
  }

  async workspaces(): Promise<{ saved: Workspace[]; last: SessionSnapshot | null }> {
    const saved = readable(await this.storage.read("workspaces"), check.workspaces);
    let last: SessionSnapshot | null = null;
    if (this.current.resumeHistory) {
      try {
        last = check.snapshot(await this.storage.read("snapshot"));
      } catch {
        last = null;
      }
    }
    return { saved, last };
  }

  saveWorkspaces(value: unknown): Promise<void> {
    return this.storage.write("workspaces", check.workspaces(value));
  }

  async saveSnapshot(value: unknown): Promise<void> {
    const snapshot = check.snapshot(value);
    // An empty window (just opened, or everything closed) must not erase what Resume offers.
    if (!this.current.resumeHistory || !snapshot.workspaces.some((w) => w.root !== null)) return;
    await this.storage.write("snapshot", snapshot);
  }

  private async entries(): Promise<HistoryEntry[]> {
    if (!this.historyCache) {
      const stored = await this.storage.read("history");
      this.historyCache ??= (Array.isArray(stored) ? (stored as HistoryEntry[]) : []).filter(
        (e) => typeof e?.text === "string" && typeof e.time === "number" && (e.cwd === null || typeof e.cwd === "string"),
      );
    }
    return this.historyCache;
  }

  /** Most recent first, this folder's before the others, each text once. */
  async history(cwd: string | null, limit: number): Promise<HistoryEntry[]> {
    const newest = [...(await this.entries())].reverse();
    const here = cwd?.toLowerCase();
    const ordered = here ? [...newest.filter((e) => e.cwd?.toLowerCase() === here), ...newest.filter((e) => e.cwd?.toLowerCase() !== here)] : newest;
    const seen = new Set<string>();
    const out: HistoryEntry[] = [];
    for (const entry of ordered) {
      if (out.length >= limit) break;
      if (!seen.has(entry.text)) out.push(entry);
      seen.add(entry.text);
    }
    return out;
  }

  async addHistory(text: string, cwd: string | null, time = Date.now()): Promise<void> {
    if (!text.trim() || looksSecret(text)) return;
    const entries = await this.entries();
    const same = entries.findIndex((e) => e.text === text && e.cwd === cwd);
    if (same >= 0) entries.splice(same, 1);
    entries.push({ text, cwd, time });
    if (entries.length > MAX_HISTORY) entries.splice(0, entries.length - MAX_HISTORY);
    await this.storage.write("history", entries);
  }

  async commands(): Promise<SavedCommand[]> {
    return readable(await this.storage.read("commands"), check.savedCommands);
  }
  saveCommands(value: unknown): Promise<void> {
    return this.storage.write("commands", check.savedCommands(value));
  }
  async prompts(): Promise<SavedPrompt[]> {
    return readable(await this.storage.read("prompts"), check.savedPrompts);
  }
  savePrompts(value: unknown): Promise<void> {
    return this.storage.write("prompts", check.savedPrompts(value));
  }
  async sshHosts(): Promise<SshHost[]> {
    return readable(await this.storage.read("ssh-hosts"), check.sshHosts);
  }
  saveSshHosts(value: unknown): Promise<void> {
    return this.storage.write("ssh-hosts", check.sshHosts(value));
  }

  async visits(): Promise<Visit[]> {
    if (!this.visitCache) {
      const stored = await this.storage.read("folders");
      this.visitCache ??= (Array.isArray(stored) ? (stored as Visit[]) : []).filter((v) => typeof v?.path === "string");
    }
    return this.visitCache;
  }

  async visited(folder: string, time = Date.now()): Promise<void> {
    const visits = await this.visits();
    const found = visits.find((v) => v.path.toLowerCase() === folder.toLowerCase());
    if (found) Object.assign(found, { count: found.count + 1, last: time });
    else visits.push({ path: folder, count: 1, last: time });
    visits.sort((a, b) => b.last - a.last);
    visits.length = Math.min(visits.length, MAX_VISITS);
    await this.storage.write("folders", visits);
  }

  async stored(): Promise<StoredDataInfo[]> {
    const out: StoredDataInfo[] = [];
    for (const [kind, names] of Object.entries(FILES) as Array<[StoredDataInfo["kind"], string[]]>) {
      let bytes = 0;
      for (const name of names) bytes += await this.storage.size(name);
      if (bytes === 0) continue;
      let items: number | null = null;
      if (kind === "history") items = (await this.entries()).length;
      else if (kind === "folders") items = (await this.visits()).length;
      else if (kind === "commands") items = (await this.commands()).length + (await this.prompts()).length;
      else if (kind === "workspaces") items = (await this.workspaces()).saved.length;
      out.push({ kind, bytes, items });
    }
    return out;
  }

  async clear(kind: StoredDataInfo["kind"]): Promise<void> {
    for (const name of FILES[kind] ?? []) await this.storage.remove(name);
    if (kind === "history") this.historyCache = null;
    if (kind === "folders") this.visitCache = null;
    if (kind === "settings") this.current = check.DEFAULT_SETTINGS;
  }
}
