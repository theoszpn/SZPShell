// Runs one program with an argument array, never through a command string, with a time limit and an
// output limit. A program that overstays is ended with its children, by its own process id.
import { spawn } from "node:child_process";
import path from "node:path";
import { MAC } from "../os";

export interface RunOptions {
  cwd?: string;
  env?: Record<string, string | undefined>;
  timeoutMs: number;
  maxBytes?: number;
  input?: string;
}

export interface RunResult {
  code: number;
  stdout: string;
}

function endTree(pid: number): void {
  if (MAC) {
    // Started in a group of its own (below): the whole group, and nothing else.
    try {
      process.kill(-pid, "SIGKILL");
    } catch {
      /* already gone */
    }
    return;
  }
  const taskkill = path.join(process.env.SystemRoot || "C:\\Windows", "System32", "taskkill.exe");
  spawn(taskkill, ["/pid", String(pid), "/T", "/F"], { stdio: "ignore", windowsHide: true }).on("error", () => undefined);
}

/** Null when the program could not start, took too long or wrote too much. */
export function run(file: string, args: string[], options: RunOptions): Promise<RunResult | null> {
  return new Promise((resolve) => {
    let child;
    try {
      child = spawn(file, args, { cwd: options.cwd, env: options.env ?? process.env, windowsHide: true, shell: false, detached: MAC });
    } catch {
      return resolve(null);
    }
    const chunks: Buffer[] = [];
    let bytes = 0;
    let done = false;
    const finish = (result: RunResult | null) => {
      if (done) return;
      done = true;
      clearTimeout(timer);
      resolve(result);
    };
    const abandon = () => {
      if (child.pid !== undefined && child.exitCode === null) endTree(child.pid);
      finish(null);
    };
    const timer = setTimeout(abandon, options.timeoutMs);
    child.stdout.on("data", (data: Buffer) => {
      bytes += data.length;
      if (bytes > (options.maxBytes ?? 2_000_000)) abandon();
      else chunks.push(data);
    });
    child.stderr.resume();
    child.stdin.on("error", () => undefined);
    child.stdin.end(options.input ?? "");
    child.on("error", () => finish(null));
    child.on("close", (code) => finish({ code: code ?? -1, stdout: Buffer.concat(chunks).toString("utf8") }));
  });
}
