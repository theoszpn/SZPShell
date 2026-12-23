// Finds the shells that exist on this computer. Only fixed places and absolute PATH entries are
// searched: never the current folder.
import { execFile } from "node:child_process";
import { existsSync } from "node:fs";
import path from "node:path";
import type { ShellProfile } from "@szpshell/core/types";
import { loginShellKind } from "@szpshell/core/os";
import { MAC } from "../os";

export interface Shell {
  profile: ShellProfile;
  executable: string;
  /** Git's install folder (Git Bash). */
  gitRoot?: string;
}

const env = (name: string) => process.env[name] ?? "";
const system32 = () => path.join(env("SystemRoot") || "C:\\Windows", "System32");
const first = (candidates: string[]) => candidates.find((file) => path.isAbsolute(file) && existsSync(file));

function findPwsh(): string | undefined {
  const onPath = env("PATH")
    .split(path.delimiter)
    .filter((folder) => /^[A-Za-z]:[\\/]/.test(folder))
    .map((folder) => path.join(folder, "pwsh.exe"));
  return first([...onPath, path.join(env("ProgramFiles"), "PowerShell", "7", "pwsh.exe")]);
}

function gitRoots(): string[] {
  return [
    env("ProgramFiles") && path.join(env("ProgramFiles"), "Git"),
    env("ProgramFiles(x86)") && path.join(env("ProgramFiles(x86)"), "Git"),
    env("LOCALAPPDATA") && path.join(env("LOCALAPPDATA"), "Programs", "Git"),
  ].filter(Boolean);
}

/** `wsl.exe -l -q` prints UTF-16. Docker's own distributions are not shells for the user. */
export function parseDistributions(output: Buffer): string[] {
  return output
    .toString("utf16le")
    .split(/\r?\n/)
    .map((line) => line.replace(/^\uFEFF/, "").replace(/\0/g, "").trim())
    .filter((name) => /^[A-Za-z0-9._ -]{1,80}$/.test(name) && !name.startsWith("-") && !name.startsWith("docker-desktop"));
}

function distributions(wsl: string): Promise<string[]> {
  return new Promise((resolve) => {
    execFile(wsl, ["-l", "-q"], { encoding: "buffer", timeout: 5000, windowsHide: true }, (error, stdout) => {
      // Without any distribution, wsl.exe answers with an error message.
      resolve(error ? [] : parseDistributions(stdout));
    });
  });
}

/** macOS's zsh and bash; the user's login shell stands in for its own kind (Homebrew's, say). */
export function macShells(loginShell: string | undefined, exists: (file: string) => boolean = existsSync): Shell[] {
  const login = loginShell && path.posix.isAbsolute(loginShell) && /\/(zsh|bash)$/.test(loginShell) && exists(loginShell) ? loginShell : null;
  const kinds = loginShellKind(login ?? undefined) === "bash" ? (["bash", "zsh"] as const) : (["zsh", "bash"] as const);
  return kinds.flatMap((kind) => {
    const executable = login?.endsWith(`/${kind}`) ? login : `/bin/${kind}`;
    return exists(executable) ? [{ profile: { id: kind, kind, label: kind }, executable }] : [];
  });
}

export async function detectShells(): Promise<Shell[]> {
  if (MAC) return macShells(process.env.SHELL);
  const shells: Shell[] = [];
  const add = (id: string, kind: ShellProfile["kind"], label: string, executable: string | undefined, extra: Partial<Shell> = {}) => {
    if (executable) shells.push({ profile: { id, kind, label }, executable, ...extra });
  };
  add("powershell", "powershell", "Windows PowerShell", first([path.join(system32(), "WindowsPowerShell", "v1.0", "powershell.exe")]));
  add("pwsh", "pwsh", "PowerShell 7", findPwsh());
  add("cmd", "cmd", "Command Prompt", first([path.join(system32(), "cmd.exe")]));
  const gitRoot = gitRoots().find((root) => existsSync(path.join(root, "bin", "bash.exe")));
  if (gitRoot) add("gitbash", "gitbash", "Git Bash", path.join(gitRoot, "bin", "bash.exe"), { gitRoot });
  const wsl = first([path.join(system32(), "wsl.exe")]);
  if (wsl) {
    for (const distro of await distributions(wsl)) {
      shells.push({ profile: { id: `wsl:${distro}`, kind: "wsl", label: `WSL: ${distro}`, distro }, executable: wsl });
    }
  }
  return shells;
}
