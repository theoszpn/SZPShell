// Folder jump (SPEC 7.4): find a folder from part of its name ("szpfl", "math doc"),
// tolerant of accents and of one typing error, ranked by use. Pure and fast: the index is
// prepared once, a query over tens of thousands of folders stays well under 100 ms.
import type { FolderHit } from "../types";

export interface FolderRecord {
  path: string;
  source: FolderHit["source"];
  /** How many times the folder was visited. */
  uses: number;
  /** Last visit, Unix milliseconds, 0 when never. */
  lastUsed: number;
}

interface Prepared {
  record: FolderRecord;
  name: string;
  /** Last path part, lower-case without accents. */
  key: string;
  /** Whole path, lower-case without accents, `/` separated. */
  full: string;
  depth: number;
}

export interface FolderIndex {
  items: Prepared[];
}

export function fold(text: string): string {
  return text.normalize("NFD").replace(/[\u0300-\u036f]/g, "").toLowerCase();
}

export function prepareFolders(records: FolderRecord[]): FolderIndex {
  const seen = new Set<string>();
  const items: Prepared[] = [];
  for (const record of records) {
    const full = fold(record.path).replace(/\\/g, "/").replace(/\/+$/, "");
    if (full === "" || seen.has(full)) continue;
    seen.add(full);
    const parts = record.path.split(/[\\/]/).filter(Boolean);
    const name = parts[parts.length - 1] ?? record.path;
    items.push({ record, name, key: fold(name), full, depth: parts.length });
  }
  return { items };
}

/** True when `a` and `b` differ by at most one inserted, removed, replaced or swapped character. */
export function withinOneEdit(a: string, b: string): boolean {
  if (a === b) return true;
  const la = a.length;
  const lb = b.length;
  if (Math.abs(la - lb) > 1) return false;
  let i = 0;
  while (i < la && i < lb && a[i] === b[i]) i++;
  if (la === lb) {
    if (a.slice(i + 1) === b.slice(i + 1)) return true;
    return a[i] === b[i + 1] && a[i + 1] === b[i] && a.slice(i + 2) === b.slice(i + 2);
  }
  return la > lb ? a.slice(i + 1) === b.slice(i) : a.slice(i) === b.slice(i + 1);
}

/** Letters of `token` appear in order in `key` (so "szpfl" finds "SZPFlow"). */
function subsequence(token: string, key: string): boolean {
  let j = 0;
  for (let i = 0; i < key.length && j < token.length; i++) if (key[i] === token[j]) j++;
  return j === token.length;
}

/** Score of one token against one folder, 0 when it does not match. */
function tokenScore(token: string, item: Prepared): number {
  const key = item.key;
  if (key === token) return 100;
  if (key.startsWith(token)) return 80;
  const at = key.indexOf(token);
  if (at > 0) return /[\s._-]/.test(key[at - 1]!) ? 70 : 55;
  if (item.full.includes(token)) return 30;
  if (token.length >= 3 && subsequence(token, key) && token[0] === key[0]) return 40;
  if (token.length >= 4) {
    // One typing error, against the start of the name or of one of its words.
    for (const word of key.split(/[\s._-]+/)) {
      if (word.length + 1 < token.length) continue;
      for (const len of [token.length - 1, token.length, token.length + 1]) {
        if (len > 0 && len <= word.length && withinOneEdit(token, word.slice(0, len))) return 35;
      }
    }
  }
  return 0;
}

const SOURCE_BONUS: Record<FolderHit["source"], number> = { pinned: 25, visited: 15, project: 12, index: 0 };

export function findFolders(index: FolderIndex, query: string, limit: number, now: number): FolderHit[] {
  const tokens = fold(query).split(/[\s\\/]+/).filter(Boolean).slice(0, 6);
  if (tokens.length === 0) return [];
  const hits: FolderHit[] = [];
  for (const item of index.items) {
    let score = 0;
    let matched = true;
    for (const token of tokens) {
      const s = tokenScore(token, item);
      if (s === 0) {
        matched = false;
        break;
      }
      score += s;
    }
    if (!matched) continue;
    score = score / tokens.length;
    const r = item.record;
    score += SOURCE_BONUS[r.source];
    score += Math.min(20, Math.log2(1 + r.uses) * 5);
    if (r.lastUsed > 0) {
      const days = Math.max(0, (now - r.lastUsed) / 86_400_000);
      score += Math.max(0, 10 - days / 3);
    }
    score -= Math.min(10, item.depth);
    hits.push({ path: r.path, name: item.name, source: r.source, score });
  }
  hits.sort((a, b) => b.score - a.score || a.path.length - b.path.length || a.path.localeCompare(b.path));
  return hits.slice(0, Math.max(0, limit));
}

/** Folder names never worth indexing. */
export const SKIPPED_FOLDERS = new Set(
  ["node_modules", ".git", ".hg", ".svn", "$recycle.bin", "system volume information", "windows", "program files", "program files (x86)", "programdata", "appdata", "__pycache__", ".venv", "venv", ".cache", ".npm", ".nuget", "dist", "build", "target", ".next", "recovery", "perflogs", "msocache", "intel", "amd", "nvidia", "onedrivetemp", ".tmp", ".vscode", ".idea", "site-packages", ".gradle", ".cargo", ".rustup", ".conda", ".docker"].map((n) => n.toLowerCase()),
);

export function isSkippedFolder(name: string): boolean {
  const n = name.toLowerCase();
  return SKIPPED_FOLDERS.has(n) || n.startsWith("$") || (n.startsWith(".") && n.length > 1 && n !== ".github");
}
