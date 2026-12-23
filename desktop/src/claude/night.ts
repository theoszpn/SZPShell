// The checklist before a long run (SPEC 8.7). Each line states what could be read, and "unknown"
// when it could not. Everything here only reads.
import { readdir, stat, statfs } from "node:fs/promises";
import path from "node:path";
import type { NewSessionOptions, NightCheck } from "@szpshell/core/types";
import { MAC } from "../os";
import { readJson } from "./past";
import { run } from "./run";

export interface NightSources {
  onBattery(): boolean | null;
  keptAwake(): boolean;
  gitPending(folder: string): Promise<{ repository: boolean | null; changes: number | null }>;
  userSettings(): Promise<Record<string, unknown> | null>;
  claudeJson: string | null;
}

const UPDATE = "HKLM\\SOFTWARE\\Microsoft\\Windows\\CurrentVersion\\WindowsUpdate\\Auto Update";
const UPDATE_UX = "HKLM\\SOFTWARE\\Microsoft\\WindowsUpdate\\UX\\Settings";
const LOW_DISK_BYTES = 5_000_000_000;
const FULL_DISK_BYTES = 1_000_000_000;

const check = (id: NightCheck["id"], state: NightCheck["state"], facts: NightCheck["facts"] = {}): NightCheck => ({ id, state, facts });

/** `reg query` only: nothing is ever written. */
function query(args: string[]): Promise<{ code: number; stdout: string } | null> {
  const reg = path.join(process.env.SystemRoot || "C:\\Windows", "System32", "reg.exe");
  return run(reg, ["query", ...args], { timeoutMs: 3000, maxBytes: 100_000 });
}

async function windowsUpdate(): Promise<NightCheck> {
  const [parent, restart, ux] = await Promise.all([query([UPDATE]), query([`${UPDATE}\\RebootRequired`]), query([UPDATE_UX])]);
  // A missing key and a refused one look alike: the parent must be readable to conclude anything.
  const restartPending = restart?.code === 0 ? true : parent?.code === 0 && restart ? false : null;
  const until = ux?.code === 0 ? /PauseUpdatesExpiryTime\s+REG_SZ\s+(\S+)/.exec(ux.stdout)?.[1] : undefined;
  const pausedUntil = until && Date.parse(until) > Date.now() ? until : null;
  const facts = { restartPending, paused: ux?.code === 0 ? pausedUntil !== null : null };
  if (restartPending) return check("windows-update", "problem", facts);
  if (restartPending === null || ux?.code !== 0) return check("windows-update", "unknown", facts);
  return check("windows-update", "ok", facts);
}

async function disk(folder: string): Promise<NightCheck> {
  try {
    const info = await statfs(path.parse(folder).root);
    const free = info.bavail * info.bsize;
    return check("disk", free < FULL_DISK_BYTES ? "problem" : free < LOW_DISK_BYTES ? "warning" : "ok", { freeGb: Math.round(free / 1e8) / 10 });
  } catch {
    return check("disk", "unknown", { freeGb: null });
  }
}

async function permissionMode(folder: string, mode: NewSessionOptions["mode"]): Promise<NightCheck> {
  let deniesQuestions = false;
  for (const name of ["settings.json", "settings.local.json"]) {
    const deny = ((await readJson(path.join(folder, ".claude", name)))?.permissions as { deny?: unknown } | undefined)?.deny;
    if (Array.isArray(deny) && deny.includes("AskUserQuestion")) deniesQuestions = true;
  }
  const state = mode === "auto" ? "ok" : mode === "acceptEdits" ? "warning" : "problem";
  return check("permission-mode", state, { mode, deniesQuestions });
}

const samePath = (a: string) => a.replace(/\\/g, "/").replace(/\/+$/, "").toLowerCase();

async function trusted(folder: string, file: string | null): Promise<NightCheck> {
  const projects = (await readJson(file, 20_000_000))?.projects;
  if (typeof projects !== "object" || projects === null) return check("trusted", "unknown", { trusted: null });
  const accepted = new Set(
    Object.entries(projects as Record<string, { hasTrustDialogAccepted?: unknown } | null>)
      .filter(([, value]) => value?.hasTrustDialogAccepted === true)
      .map(([key]) => samePath(key)),
  );
  // Trust given to a folder covers what is inside it.
  let current = path.resolve(folder);
  for (;;) {
    if (accepted.has(samePath(current))) return check("trusted", "ok", { trusted: true });
    const parent = path.dirname(current);
    if (parent === current) return check("trusted", "warning", { trusted: false });
    current = parent;
  }
}

export async function nightChecks(folder: string, mode: NewSessionOptions["mode"], sources: NightSources): Promise<NightCheck[]> {
  const battery = sources.onBattery();
  const autoContinue = (await sources.userSettings())?.autoContinueAtUsageLimit;
  const git = await sources.gitPending(folder);
  const awake = sources.keptAwake();
  return [
    check("power", battery === null ? "unknown" : battery ? "problem" : "ok", { plugged: battery === null ? null : !battery }),
    await disk(folder),
    check("awake", awake ? "ok" : "warning", { on: awake }),
    ...(MAC ? [] : [await windowsUpdate()]),
    await permissionMode(folder, mode),
    typeof autoContinue === "boolean" ? check("auto-continue", autoContinue ? "ok" : "warning", { value: autoContinue }) : check("auto-continue", "unknown", { value: null }),
    check("git-clean", git.repository === true && git.changes !== null ? (git.changes === 0 ? "ok" : "warning") : git.repository === false ? "warning" : "unknown", git),
    await trusted(folder, sources.claudeJson),
  ];
}

/** `*REPORT*.md` written since the session started, at the top of the folder, in notes/ and in docs/. */
export async function reportFiles(folder: string, since: number): Promise<string[]> {
  const out: string[] = [];
  for (const sub of ["", "notes", "docs"]) {
    for (const entry of (await readdir(path.join(folder, sub), { withFileTypes: true }).catch(() => [])).slice(0, 5000)) {
      if (!entry.isFile() || !/report.*\.md$/i.test(entry.name)) continue;
      const file = path.join(folder, sub, entry.name);
      const info = await stat(file).catch(() => null);
      // File times are coarser than the clock.
      if (info && info.mtimeMs >= since - 2000) out.push(file);
    }
  }
  return out;
}
