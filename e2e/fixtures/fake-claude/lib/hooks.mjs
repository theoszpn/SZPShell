// Runs hook and status line commands the way Claude Code does: through the shell the settings name,
// with the event as JSON on stdin, reading stdout as the answer.
import { spawn, spawnSync } from "node:child_process";
import { existsSync } from "node:fs";
import path from "node:path";

/** Git Bash at a known place. Never looked for in the current folder. */
export function findGitBash() {
  const candidates = [
    process.env.FAKE_CLAUDE_BASH,
    path.join(process.env.ProgramFiles ?? "C:\\Program Files", "Git", "bin", "bash.exe"),
    process.env.LOCALAPPDATA && path.join(process.env.LOCALAPPDATA, "Programs", "Git", "bin", "bash.exe"),
  ];
  return candidates.find((file) => file && existsSync(file)) ?? null;
}

const POWERSHELL = path.join(process.env.SystemRoot ?? "C:\\Windows", "System32", "WindowsPowerShell", "v1.0", "powershell.exe");
const running = new Set();

/** Ends one process tree that this fake started, by its id. */
function endTree(child) {
  if (child.exitCode !== null || child.pid === undefined) return;
  if (process.platform === "win32") spawnSync("taskkill", ["/pid", String(child.pid), "/T", "/F"], { stdio: "ignore", windowsHide: true });
  else child.kill("SIGKILL");
}

export function endAll() {
  for (const child of running) endTree(child);
}

/**
 * Starts one command. `done` resolves with `{ code, stdout, stderr, timedOut, ms }` and never rejects.
 * `timeout` is in seconds, as in the settings file.
 */
export function runCommand({ command, shell, timeout = 600 }, input, cwd) {
  const bash = findGitBash();
  const use = shell ?? (bash ? "bash" : "powershell");
  const file = use === "powershell" ? POWERSHELL : (bash ?? "bash");
  const args = use === "powershell" ? ["-NoProfile", "-NonInteractive", "-Command", command] : ["-c", command];
  const started = Date.now();
  const child = spawn(file, args, { cwd, windowsHide: true, env: { ...process.env, CLAUDE_PROJECT_DIR: cwd } });
  running.add(child);
  let stdout = "";
  let stderr = "";
  let timedOut = false;
  child.stdout.setEncoding("utf8").on("data", (data) => (stdout += data));
  child.stderr.setEncoding("utf8").on("data", (data) => (stderr += data));
  child.stdin.on("error", () => {});
  child.stdin.end(input);
  const timer = setTimeout(() => {
    timedOut = true;
    endTree(child);
  }, Math.min(timeout * 1000, 2_147_000_000));
  const done = new Promise((resolve) => {
    let finished = false;
    const finish = (code) => {
      if (finished) return;
      finished = true;
      clearTimeout(timer);
      running.delete(child);
      resolve({ code, stdout, stderr, timedOut, ms: Date.now() - started });
    };
    child.on("error", (error) => {
      stderr += error.message;
      finish(-1);
    });
    child.on("close", finish);
  });
  return { done, cancel: () => endTree(child) };
}

/** The hooks of the settings that apply to one event. `subject` is what a matcher is tested against. */
export function hooksFor(settings, event, subject) {
  const groups = settings.hooks?.[event] ?? [];
  return groups
    .filter((group) => {
      if (!group.matcher || group.matcher === "*") return true;
      try {
        return new RegExp(`^(?:${group.matcher})$`).test(subject ?? "");
      } catch {
        return false;
      }
    })
    .flatMap((group) => group.hooks ?? [])
    .filter((hook) => hook.type === "command");
}
