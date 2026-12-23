// Ending what a terminal runs on macOS. The shell gives each job a process group of its own, so the
// groups of the shell's descendants are signalled, never the shell's own group.
import { execFile } from "node:child_process";

export interface GroupRow {
  pid: number;
  parent: number;
  group: number;
}

export function parseGroups(ps: string): GroupRow[] {
  return ps.split("\n").flatMap((line) => {
    const match = /^\s*(\d+)\s+(\d+)\s+(\d+)\s*$/.exec(line);
    return match ? [{ pid: Number(match[1]), parent: Number(match[2]), group: Number(match[3]) }] : [];
  });
}

/** What runs under the shell: whole groups, and single processes left in the shell's own group. */
export function commandTargets(rows: GroupRow[], shellPid: number, own: number): number[] {
  const shell = rows.find((row) => row.pid === shellPid);
  if (!shell) return [];
  const under = new Set([shellPid]);
  for (let grew = true; grew; ) {
    grew = false;
    for (const row of rows) {
      if (!under.has(row.pid) && under.has(row.parent)) {
        under.add(row.pid);
        grew = true;
      }
    }
  }
  const targets = new Set<number>();
  for (const row of rows) {
    if (row.pid === shellPid || !under.has(row.pid) || row.pid <= 1 || row.pid === own) continue;
    // A negative number names a group. Group 0 or 1 would reach far beyond this terminal.
    targets.add(row.group === shell.group || row.group <= 1 ? row.pid : -row.group);
  }
  return [...targets];
}

const FORCE_AFTER_MS = 1000;

function signal(target: number, name: NodeJS.Signals | 0): boolean {
  try {
    process.kill(target, name);
    return true;
  } catch {
    return false;
  }
}

export async function endMacCommands(shellPid: number): Promise<boolean> {
  const table = await new Promise<string>((resolve) => {
    execFile("/bin/ps", ["-A", "-o", "pid=,ppid=,pgid="], { timeout: 8000, maxBuffer: 8_000_000 }, (error, stdout) => resolve(error ? "" : stdout));
  });
  const ended = commandTargets(parseGroups(table), shellPid, process.pid).filter((target) => signal(target, "SIGTERM"));
  // Asked first; what ignores it is then ended.
  if (ended.length > 0) setTimeout(() => ended.forEach((target) => signal(target, 0) && signal(target, "SIGKILL")), FORCE_AFTER_MS).unref();
  return ended.length > 0;
}
