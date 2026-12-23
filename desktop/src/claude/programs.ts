// Finds the programs the bridge starts. Only absolute PATH entries and fixed places are searched,
// never the current folder, and no shell is involved: a launcher script is read to find what it
// would run.
import { accessSync, constants, existsSync, readFileSync, statSync } from "node:fs";
import path from "node:path";
import { isLocalPath } from "@szpshell/core/os";
import { MAC, OS } from "../os";

export interface Program {
  file: string;
  /** Arguments that come before the caller's own. */
  args: string[];
}

type Env = Readonly<Record<string, string | undefined>>;

function isFile(file: string): boolean {
  try {
    return statSync(file).isFile();
  } catch {
    return false;
  }
}

export function pathFolders(env: Env): string[] {
  const key = Object.keys(env).find((k) => k.toUpperCase() === "PATH");
  return (key ? (env[key] ?? "") : "")
    .split(MAC ? ":" : ";")
    .map((folder) => folder.replace(/^"|"$/g, ""))
    .filter((folder) => isLocalPath(OS, folder));
}

function isExecutable(file: string): boolean {
  if (!isFile(file)) return false;
  try {
    accessSync(file, constants.X_OK);
    return true;
  } catch {
    return false;
  }
}

export function onPath(env: Env, name: string): string | null {
  for (const folder of pathFolders(env)) {
    const file = path.join(folder, name);
    if (isFile(file)) return file;
  }
  return null;
}

function nodeScript(script: string, beside: string, env: Env): Program | null {
  const name = MAC ? "node" : "node.exe";
  const local = path.join(beside, name);
  const node = isFile(local) ? local : onPath(env, name);
  return node ? { file: node, args: [script] } : null;
}

/** What a `.cmd` launcher (npm's, or a plain one) runs when it passes `%*` on. */
function fromShim(shim: string, env: Env): Program | null {
  let text: string;
  try {
    if (statSync(shim).size > 16_384) return null;
    text = readFileSync(shim, "utf8");
  } catch {
    return null;
  }
  const folder = path.dirname(shim);
  const line = text.split(/\r?\n/).filter((l) => l.includes("%*")).at(-1);
  if (!line) return null;
  const quoted = [...line.matchAll(/"([^"]+)"/g)].map((m) => path.normalize(m[1]!.replace(/%~dp0\\?|%dp0%\\?/gi, `${folder}\\`)));
  for (const target of quoted.reverse()) {
    if (!path.isAbsolute(target) || !isFile(target)) continue;
    if (/\.(m|c)?js$/i.test(target)) return nodeScript(target, folder, env);
    if (/\.exe$/i.test(target) && !/node\.exe$/i.test(target)) return { file: target, args: [] };
  }
  return null;
}

/** A program given as an executable, a `.cmd` launcher or a Node script. */
export function launcher(file: string, env: Env): Program | null {
  if (!path.isAbsolute(file) || !isFile(file)) return null;
  if (/\.exe$/i.test(file)) return { file, args: [] };
  if (/\.(m|c)?js$/i.test(file)) return nodeScript(file, path.dirname(file), env);
  if (/\.(cmd|bat)$/i.test(file)) return fromShim(file, env);
  // macOS: a program, or a script that names its own interpreter.
  return MAC && isExecutable(file) ? { file, args: [] } : null;
}

/** Where the installers put `claude`, looked at even when the login shell could not give its PATH. */
export function macClaudePlaces(home: string | undefined): string[] {
  const own = home ? [`${home}/.claude/local/claude`, `${home}/.local/bin/claude`] : [];
  return [...own, "/opt/homebrew/bin/claude", "/usr/local/bin/claude"];
}

/**
 * The real `claude`, or null when it is not installed. In test mode only `SZPSHELL_CLAUDE_BIN` counts:
 * a test must never reach the real program and its sessions.
 */
export function findClaude(env: Env): Program | null {
  if (env.SZPSHELL_TEST === "1") return env.SZPSHELL_CLAUDE_BIN ? launcher(env.SZPSHELL_CLAUDE_BIN, env) : null;
  if (MAC) {
    const file = [...pathFolders(env).map((folder) => path.join(folder, "claude")), ...macClaudePlaces(env.HOME)].find(isExecutable);
    return file ? { file, args: [] } : null;
  }
  for (const folder of pathFolders(env)) {
    const exe = path.join(folder, "claude.exe");
    if (isFile(exe)) return { file: exe, args: [] };
    const shim = path.join(folder, "claude.cmd");
    if (!existsSync(shim)) continue;
    const behind = path.join(folder, "node_modules", "@anthropic-ai", "claude-code", "bin", "claude.exe");
    if (isFile(behind)) return { file: behind, args: [] };
    const read = fromShim(shim, env);
    if (read) return read;
  }
  return null;
}

function gitRoots(env: Env): string[] {
  return [env.ProgramFiles, env["ProgramFiles(x86)"], env.LOCALAPPDATA && path.join(env.LOCALAPPDATA, "Programs")]
    .filter((root): root is string => !!root)
    .map((root) => path.join(root, "Git"));
}

export function findGit(env: Env): string | null {
  if (MAC) {
    const git = onPath(env, "git");
    // Without the developer tools /usr/bin/git only opens a window offering to install them.
    const stub = git === "/usr/bin/git" && !existsSync("/Library/Developer/CommandLineTools") && !existsSync("/Applications/Xcode.app");
    return stub ? null : git;
  }
  return onPath(env, "git.exe") ?? gitRoots(env).map((root) => path.join(root, "cmd", "git.exe")).find(isFile) ?? null;
}

export function findGitBash(env: Env): string | null {
  return gitRoots(env).map((root) => path.join(root, "bin", "bash.exe")).find(isFile) ?? null;
}
