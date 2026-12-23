// Ports and processes, with Windows' own tools and argument arrays. Ending anything happens only
// after a click, and only for a process of this user that is not part of Windows.
import { execFile } from "node:child_process";
import http from "node:http";
import https from "node:https";
import os from "node:os";
import path from "node:path";
import { isMacSystemProcess, isSystemProcess, parseListeners, parseLsofPids, parseProcessFacts, parsePsFacts } from "@szpshell/core/projects/ports.ts";
import type { PortUser } from "@szpshell/core/types";
import { MAC } from "../os";
import { endMacCommands } from "./macProcesses";

const PROBE_MS = 1500;

const windows = () => process.env.SystemRoot || "C:\\Windows";
const system32 = (...parts: string[]) => path.join(windows(), "System32", ...parts);
const powershell = () => system32("WindowsPowerShell", "v1.0", "powershell.exe");

function output(file: string, args: string[], timeout = 8000): Promise<string | null> {
  return new Promise((resolve) => {
    execFile(file, args, { timeout, windowsHide: true, maxBuffer: 8_000_000, encoding: "utf8" }, (error, stdout) => resolve(error ? null : stdout));
  });
}

const script = (text: string) => ["-NoLogo", "-NoProfile", "-NonInteractive", "-Command", text];

/**
 * Name, file, start time and owner of one process. PowerShell, because it tells all four without
 * administrator rights and in no particular language. The only variable part is an integer.
 */
function facts(pid: number): Promise<string | null> {
  const id = String(Math.trunc(pid));
  return output(
    powershell(),
    script(
      `[Console]::OutputEncoding=New-Object Text.UTF8Encoding $false; $p=Get-CimInstance Win32_Process -Filter 'ProcessId=${id}'; if($p){$o=$null; try{$o=(Invoke-CimMethod -InputObject $p -MethodName GetOwner -ErrorAction Stop).User}catch{}; @{name=$p.Name; path=$p.ExecutablePath; owner=$o; startedAt=$(if($p.CreationDate){([DateTimeOffset]$p.CreationDate).ToUnixTimeMilliseconds()}else{0})} | ConvertTo-Json -Compress}`,
    ),
  );
}

async function macPortUser(port: number): Promise<PortUser | null> {
  // lsof ends with a failure when nothing listens.
  const found = await output("/usr/sbin/lsof", ["-nP", `-iTCP:${Math.trunc(port)}`, "-sTCP:LISTEN", "-Fp"]);
  const pid = parseLsofPids(found ?? "")[0];
  if (pid === undefined) return null;
  const facts = parsePsFacts((await output("/bin/ps", ["-o", "uid=,etime=,comm=", "-p", String(pid)])) ?? "", Date.now());
  return { port, pid, name: facts.name, startedAt: facts.startedAt, system: isMacSystemProcess(pid, facts, os.userInfo().uid) };
}

export async function portUser(port: number): Promise<PortUser | null> {
  if (MAC) return macPortUser(port);
  // All protocols: -p TCP would leave out the listeners on ::1, where some dev servers are.
  const table = await output(system32("netstat.exe"), ["-ano"]);
  const listener = table === null ? undefined : parseListeners(table, port)[0];
  if (!listener) return null;
  const { pid } = listener;
  const known = parseProcessFacts(pid <= 4 ? "" : ((await facts(pid)) ?? ""));
  const system = isSystemProcess(pid, known, os.userInfo().username, windows());
  return { port, pid, name: pid <= 4 ? "System" : known.name, startedAt: known.startedAt, system };
}

/** Ends one process (and, with `tree`, what it started), by its number only. */
async function taskkill(pid: number, tree: boolean): Promise<boolean> {
  if (MAC) {
    try {
      process.kill(Math.trunc(pid), "SIGTERM");
      return true;
    } catch {
      return false;
    }
  }
  return (await output(system32("taskkill.exe"), ["/PID", String(Math.trunc(pid)), ...(tree ? ["/T"] : []), "/F"])) !== null;
}

/** Ends the program holding a port, if it still is that one and may be ended. */
export async function endPortUser(port: number, pid: number, ours: number[]): Promise<boolean> {
  const user = await portUser(port);
  if (!user || user.pid !== pid || user.system || ours.includes(pid)) return false;
  return taskkill(pid, false);
}

export interface ProcessRow {
  pid: number;
  parent: number;
  name: string;
  started: number;
}

export async function processTable(): Promise<ProcessRow[]> {
  const text = await output(
    powershell(),
    script(`Get-CimInstance Win32_Process | ForEach-Object { '{0};{1};{2};{3}' -f $_.ProcessId,$_.ParentProcessId,$(if($_.CreationDate){$_.CreationDate.Ticks}else{0}),$_.Name }`),
    15_000,
  );
  return (text ?? "").split(/\r?\n/).flatMap((line) => {
    const match = /^(\d+);(\d+);(\d+);(.+)$/.exec(line.trim());
    return match ? [{ pid: Number(match[1]), parent: Number(match[2]), started: Number(match[3]), name: match[4]!.toLowerCase() }] : [];
  });
}

/**
 * What runs inside a terminal: the processes of its console, without the shell itself. `attached`
 * is Windows' list of the console's processes; parents are only trusted when older than the child.
 */
export function commandProcesses(rows: ProcessRow[], shellPid: number, attached: number[]): number[] {
  const byPid = new Map(rows.map((r) => [r.pid, r]));
  const root = byPid.get(shellPid);
  if (!root) return [];
  const childOf = (row: ProcessRow, parent: ProcessRow) => row.parent === parent.pid && row.started >= parent.started;
  const shells = new Set([shellPid]);
  // Git's bin\bash.exe is a launcher: the shell is the bash it started.
  if (root.name === "bash.exe") {
    const inner = rows.filter((r) => r.name === "bash.exe" && childOf(r, root));
    if (inner.length === 1) shells.add(inner[0]!.pid);
  }
  const direct = rows.filter((r) => !shells.has(r.pid) && [...shells].some((s) => childOf(r, byPid.get(s)!))).map((r) => r.pid);
  const others = attached.filter((pid) => {
    const row = byPid.get(pid);
    return !!row && !shells.has(pid) && row.started >= root.started && row.name !== "conhost.exe" && row.name !== "openconsole.exe";
  });
  return [...new Set([...direct, ...others])];
}

/** Ends what SZPShell's terminal is running; the shell stays. */
export async function endCommandTree(shellPid: number, attached: number[]): Promise<boolean> {
  if (MAC) return endMacCommands(shellPid);
  const targets = commandProcesses(await processTable(), shellPid, attached).filter((pid) => pid > 4 && pid !== process.pid);
  if (targets.length === 0) return false;
  // Some are gone as soon as their parent is: one success is enough.
  const ended = await Promise.all(targets.map((pid) => taskkill(pid, true)));
  return ended.some(Boolean);
}

const LOCAL_HOSTS = new Set(["localhost", "127.0.0.1", "[::1]"]);

/**
 * True when a web server on this computer answers. Never anywhere else, and a redirect is an
 * answer, never followed. Development servers sign their own certificates: they are accepted
 * here, where the address is this computer's and nothing is sent or read.
 */
export function probe(address: string): Promise<boolean> {
  return new Promise((resolve) => {
    let url: URL;
    try {
      url = new URL(address);
    } catch {
      return resolve(false);
    }
    const secure = url.protocol === "https:";
    if ((!secure && url.protocol !== "http:") || !LOCAL_HOSTS.has(url.hostname) || url.username || url.password) return resolve(false);
    let done = false;
    const finish = (answer: boolean) => {
      if (done) return;
      done = true;
      clearTimeout(timer);
      request.destroy();
      resolve(answer);
    };
    const options = { method: "GET", agent: false as const };
    const answered = () => finish(true);
    const request = secure ? https.request(url, { ...options, rejectUnauthorized: false }, answered) : http.request(url, options, answered);
    const timer = setTimeout(() => finish(false), PROBE_MS);
    request.on("error", () => finish(false));
    request.end();
  });
}
