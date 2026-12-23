// Real files and real git commits, only in a folder that a test made under .tmp/.
import { execFileSync } from "node:child_process";
import { existsSync, mkdirSync, realpathSync, writeFileSync } from "node:fs";
import { devNull } from "node:os";
import path from "node:path";

/** Writing is allowed only below a folder named .tmp: never in a real project. */
export function isTestFolder(folder) {
  try {
    return realpathSync.native(folder).split(/[\\/]/).includes(".tmp");
  } catch {
    return false;
  }
}

export function writeIn(folder, relative, content) {
  const file = path.resolve(folder, relative);
  if (!isTestFolder(folder) || path.relative(folder, file).startsWith("..")) return false;
  mkdirSync(path.dirname(file), { recursive: true });
  writeFileSync(file, content);
  return true;
}

/** Commits everything, or returns null when the folder is not itself a repository under .tmp/. */
export function commit(folder, subject) {
  // `.git` must be in this very folder: a test folder without one sits inside SZPShell's own repository.
  if (!isTestFolder(folder) || !existsSync(path.join(folder, ".git"))) return null;
  const env = {
    ...Object.fromEntries(Object.entries(process.env).filter(([key]) => !key.startsWith("GIT_"))),
    GIT_CONFIG_NOSYSTEM: "1",
    GIT_CONFIG_GLOBAL: process.platform === "win32" ? "NUL" : devNull,
    GIT_TERMINAL_PROMPT: "0",
    GIT_AUTHOR_NAME: "Sam Atelier",
    GIT_AUTHOR_EMAIL: "sam@example.org",
    GIT_COMMITTER_NAME: "Sam Atelier",
    GIT_COMMITTER_EMAIL: "sam@example.org",
  };
  const git = (...args) => execFileSync("git", ["-c", "commit.gpgsign=false", "-c", `core.hooksPath=${process.platform === "win32" ? "NUL" : devNull}`, "-c", "core.autocrlf=false", ...args], { cwd: folder, env, encoding: "utf8", windowsHide: true });
  try {
    git("add", "-A");
    git("commit", "--allow-empty", "-m", subject);
    return { hash: git("rev-parse", "HEAD").trim(), subject };
  } catch {
    return null;
  }
}
