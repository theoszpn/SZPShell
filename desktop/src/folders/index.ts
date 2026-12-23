// The folder jump (SPEC 7.4): visited, pinned and project folders plus a background index of the
// chosen roots, answered from memory.
import path from "node:path";
import { Worker } from "node:worker_threads";
import { findFolders, prepareFolders, type FolderIndex, type FolderRecord } from "@szpshell/core/folders/rank.ts";
import type { FolderHit, Settings } from "@szpshell/core/types";
import type { Visit } from "../state";
import { MAC } from "../os";
import type { Storage } from "../storage";
import { onDrive, type Root, type ScanRequest } from "./scan";

const CAP = 60_000;
const REFRESH_MS = 30 * 60_000;
const START_DELAY_MS = 1500;
const FILE = "folder-index";

export interface FolderSources {
  storage: Storage;
  home: string;
  userData: string;
  settings(): Settings;
  visits(): Promise<Visit[]>;
  projects(): Promise<string[]>;
  /** Tests never walk the real disk: only their own home and roots. */
  test: boolean;
}

export class Folders {
  private index: FolderIndex = { items: [] };
  private paths: string[] = [];
  private loaded: Promise<void> | null = null;
  private worker: Worker | null = null;
  private again = false;
  private timers: Array<ReturnType<typeof setTimeout>> = [];
  /** Visited, pinned and project folders, rebuilt when one of them changes. */
  private known: FolderIndex | null = null;

  constructor(private readonly sources: FolderSources) {}

  start(): void {
    void this.load();
    this.timers.push(setTimeout(() => this.refresh(), START_DELAY_MS), setInterval(() => this.refresh(), REFRESH_MS));
  }

  stop(): void {
    for (const timer of this.timers) clearTimeout(timer);
    this.timers = [];
    void this.worker?.terminate();
    this.worker = null;
  }

  private load(): Promise<void> {
    this.loaded ??= this.sources.storage.read(FILE).then((stored) => {
      const folders = (stored as { folders?: unknown } | undefined)?.folders;
      if (!Array.isArray(folders) || this.paths.length > 0) return;
      this.take(folders.filter((f): f is string => typeof f === "string" && onDrive(f)).slice(0, CAP));
    });
    return this.loaded;
  }

  private take(paths: string[]): void {
    this.paths = paths;
    this.index = prepareFolders(paths.map((p) => ({ path: p, source: "index", uses: 0, lastUsed: 0 })));
  }

  private roots(): Root[] {
    const chosen = this.sources.settings().indexedRoots;
    if (chosen.length > 0) return chosen.map((p) => ({ path: p, depth: 4 }));
    const home = { path: this.sources.home, depth: 4 };
    // On macOS the whole disk is not walked: it asks for permission at every protected folder.
    return this.sources.test || MAC ? [home] : [home, { path: "C:\\", depth: 2 }];
  }

  /** Walks the roots again, in a thread. A request during a walk runs one more after it. */
  refresh(): void {
    if (this.worker) {
      this.again = true;
      return;
    }
    const request: ScanRequest = { roots: this.roots(), cap: CAP, exclude: [this.sources.userData] };
    const worker = new Worker(path.join(__dirname, "folderWorker.cjs"), { workerData: request });
    this.worker = worker;
    worker.on("message", (folders: string[]) => {
      this.take(folders);
      void this.sources.storage.write(FILE, { folders, scannedAt: Date.now() }).catch((error: unknown) => console.error("folders:", error));
    });
    worker.on("error", (error) => console.error("folders:", error));
    worker.on("exit", () => {
      if (this.worker !== worker) return;
      this.worker = null;
      if (this.again) {
        this.again = false;
        this.refresh();
      }
    });
  }

  /** Visited, pinned or project folders changed. */
  changed(): void {
    this.known = null;
  }

  private async knownIndex(): Promise<FolderIndex> {
    if (this.known) return this.known;
    const [visits, projects] = await Promise.all([this.sources.visits(), this.sources.projects()]);
    const byPath = new Map(visits.map((v) => [v.path.toLowerCase(), v]));
    const record = (p: string, source: FolderRecord["source"]): FolderRecord => {
      const visit = byPath.get(p.toLowerCase());
      return { path: p, source, uses: visit?.count ?? 0, lastUsed: visit?.last ?? 0 };
    };
    // The first mention of a folder wins: the strongest reason first.
    this.known = prepareFolders([
      ...this.sources.settings().pinnedFolders.map((p) => record(p, "pinned")),
      ...visits.map((v) => record(v.path, "visited")),
      ...projects.map((p) => record(p, "project")),
    ]);
    return this.known;
  }

  async find(query: string, limit: number): Promise<FolderHit[]> {
    await this.load();
    const now = Date.now();
    const known = findFolders(await this.knownIndex(), query, limit, now);
    const seen = new Set(known.map((h) => h.path.toLowerCase()));
    const others = findFolders(this.index, query, limit + known.length, now).filter((h) => !seen.has(h.path.toLowerCase()));
    return [...known, ...others].sort((a, b) => b.score - a.score || a.path.length - b.path.length || a.path.localeCompare(b.path)).slice(0, limit);
  }

  /** Indexed folders, for project discovery. */
  async indexed(): Promise<string[]> {
    await this.load();
    return this.paths;
  }
}
