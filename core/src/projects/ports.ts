// Who listens on a port, read from the text of `netstat -ano`, and whether that process may ever
// be ended. Pure: the desktop side runs the commands. Anything unclear counts as "do not touch".

/** A TCP line that listens: recognised by its empty foreign address, so no translated word matters. */
const LISTENING = /^\s*TCP\s+(\S+):(\d{1,5})\s+(?:0\.0\.0\.0:0|\[::\]:0|\*:\*)\s+(?:\S+\s+)?(\d{1,10})\s*$/i;

export interface Listener {
  pid: number;
  address: string;
}

/** The processes listening on `port`. */
export function parseListeners(netstat: string, port: number): Listener[] {
  const found: Listener[] = [];
  for (const line of netstat.split(/\r?\n/)) {
    const match = LISTENING.exec(line);
    if (!match || Number(match[2]) !== port) continue;
    const pid = Number(match[3]);
    if (!found.some((l) => l.pid === pid)) found.push({ pid, address: match[1]! });
  }
  return found;
}

/** What could be learnt of one process. A field Windows would not tell is null. */
export interface ProcessFacts {
  name: string | null;
  path: string | null;
  startedAt: number | null;
  /** Account that owns it, without the domain. */
  owner: string | null;
}

/** Parts of Windows, whatever else is said of them. */
const WINDOWS_NAMES = new Set(["system", "idle", "registry", "smss", "csrss", "wininit", "winlogon", "services", "lsass", "lsm", "svchost", "fontdrvhost", "dwm", "spoolsv", "memory compression", "secure system", "explorer"]);

/** True unless the process is plainly a program of this user's, outside Windows' own folder. */
export function isSystemProcess(pid: number, facts: ProcessFacts, currentUser: string, windowsFolder: string): boolean {
  if (pid <= 4) return true;
  const name = facts.name?.toLowerCase().replace(/\.exe$/, "");
  if (!name || WINDOWS_NAMES.has(name)) return true;
  if (!facts.owner || facts.owner.toLowerCase() !== currentUser.toLowerCase()) return true;
  const windows = `${windowsFolder.replace(/[\\/]+$/, "").toLowerCase()}\\`;
  return facts.path === null || facts.path.toLowerCase().startsWith(windows);
}

/** The JSON printed by the desktop side's process question. Missing or odd fields become null. */
export function parseProcessFacts(output: string): ProcessFacts {
  let value: Record<string, unknown> = {};
  try {
    const parsed: unknown = JSON.parse(output.replace(/^\uFEFF/, "").trim());
    if (typeof parsed === "object" && parsed !== null) value = parsed as Record<string, unknown>;
  } catch {
    /* nothing known */
  }
  const text = (v: unknown) => (typeof v === "string" && v !== "" ? v.slice(0, 1000) : null);
  return { name: text(value.name), path: text(value.path), startedAt: typeof value.startedAt === "number" && value.startedAt > 0 ? value.startedAt : null, owner: text(value.owner) };
}

// ── macOS ───────────────────────────────────────────────────────────────────

/** The process numbers in `lsof -F p` output. */
export function parseLsofPids(output: string): number[] {
  return [...new Set(output.split("\n").flatMap((line) => (/^p\d{1,10}$/.test(line) ? [Number(line.slice(1))] : [])))];
}

/** One line of `ps -o uid=,etime=,comm=`. `comm` is the program's whole path on macOS. */
export function parsePsFacts(output: string, now: number): ProcessFacts & { uid: number | null } {
  const match = /^\s*(\d+)\s+(?:(\d+)-)?(?:(\d+):)?(\d+):(\d+)\s+(.+?)\s*$/m.exec(output);
  if (!match) return { name: null, path: null, startedAt: null, owner: null, uid: null };
  const [, uid, days = "0", hours = "0", minutes, seconds, command] = match;
  const age = ((Number(days) * 24 + Number(hours)) * 60 + Number(minutes)) * 60 + Number(seconds);
  return { name: command!.slice(command!.lastIndexOf("/") + 1).slice(0, 1000), path: command!.slice(0, 1000), startedAt: now - age * 1000, owner: uid!, uid: Number(uid) };
}

/** Parts of macOS itself. */
const MAC_FOLDERS = ["/System/", "/usr/libexec/", "/usr/sbin/", "/sbin/"];

/** True unless the process is plainly a program of this user's, outside macOS's own folders. */
export function isMacSystemProcess(pid: number, facts: { path: string | null; uid: number | null }, currentUid: number): boolean {
  if (pid <= 1 || facts.uid === null || facts.uid !== currentUid || facts.path === null) return true;
  return MAC_FOLDERS.some((folder) => facts.path!.startsWith(folder));
}
