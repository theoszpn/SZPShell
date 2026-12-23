// Conversions between the folder names of a shell and Windows paths.
import type { ShellFamily, TerminalKind } from "../types";

export interface PathContext {
  kind: TerminalKind;
  /** WSL distribution name. */
  distro?: string;
  /** Git's install folder, for Git Bash paths such as `/usr`. */
  gitRoot?: string;
  /** Windows temporary folder, which Git Bash shows as `/tmp`. */
  temp?: string;
}

export function familyOf(kind: TerminalKind): ShellFamily | null {
  if (kind === "powershell" || kind === "pwsh") return "powershell";
  if (kind === "cmd") return "cmd";
  if (kind === "gitbash" || kind === "wsl" || kind === "zsh" || kind === "bash" || kind === "ssh") return "bash";
  return null;
}

const DRIVE = /^[A-Za-z]:(\\|\/|$)/;
const WSL_UNC = /^[\\/]{2}(?:wsl\.localhost|wsl\$)[\\/]([^\\/]+)(.*)$/i;

function join(root: string, rest: string): string {
  const tail = rest.split("/").filter(Boolean).join("\\");
  const base = root.replace(/\\+$/, "");
  if (!tail) return /^[A-Za-z]:$/.test(base) ? `${base}\\` : base;
  return `${base}\\${tail}`;
}

/** macOS shells name folders as the system does: nothing to convert. */
const native = (kind: TerminalKind) => kind === "zsh" || kind === "bash";

/** The system's path of a folder as the shell names it (a Windows path on Windows), or null when it has none. */
export function toWindowsPath(shellPath: string, context: PathContext): string | null {
  const family = familyOf(context.kind);
  if (native(context.kind)) return shellPath.startsWith("/") ? shellPath : null;
  if (family === "powershell" || family === "cmd") return DRIVE.test(shellPath) || shellPath.startsWith("\\\\") ? shellPath : null;
  if (!shellPath.startsWith("/")) return null;
  if (context.kind === "wsl") {
    const mount = /^\/mnt\/([a-z])(\/.*)?$/.exec(shellPath);
    if (mount) return join(`${mount[1]!.toUpperCase()}:`, mount[2] ?? "");
    return context.distro ? join(`\\\\wsl.localhost\\${context.distro}`, shellPath) : null;
  }
  if (context.kind !== "gitbash") return null;
  if (shellPath.startsWith("//")) return `\\\\${shellPath.slice(2).split("/").filter(Boolean).join("\\")}`;
  const drive = /^\/([a-zA-Z])(\/.*)?$/.exec(shellPath);
  if (drive) return join(`${drive[1]!.toUpperCase()}:`, drive[2] ?? "");
  if (/^\/(dev|proc)(\/|$)/.test(shellPath)) return null;
  const tmp = /^\/tmp(\/.*)?$/.exec(shellPath);
  if (tmp) return context.temp ? join(context.temp, tmp[1] ?? "") : null;
  return context.gitRoot ? join(context.gitRoot, shellPath) : null;
}

/** How this shell names a Windows folder, or null when it cannot reach it. */
export function toShellPath(windowsPath: string, context: Pick<PathContext, "kind" | "distro">): string | null {
  const family = familyOf(context.kind);
  if (family === "powershell" || family === "cmd") return windowsPath;
  if (native(context.kind)) return windowsPath.startsWith("/") ? windowsPath : null;
  const unix = (value: string) => value.replace(/\\/g, "/");
  const drive = /^([A-Za-z]):[\\/]?(.*)$/.exec(windowsPath);
  if (context.kind === "gitbash") {
    if (drive) return `/${drive[1]!.toLowerCase()}${drive[2] ? `/${unix(drive[2]).replace(/\/+$/, "")}` : ""}`;
    return windowsPath.startsWith("\\\\") ? unix(windowsPath) : null;
  }
  if (context.kind !== "wsl") return null;
  if (drive) return `/mnt/${drive[1]!.toLowerCase()}${drive[2] ? `/${unix(drive[2]).replace(/\/+$/, "")}` : ""}`;
  const unc = WSL_UNC.exec(windowsPath);
  if (!unc || unc[1]!.toLowerCase() !== context.distro?.toLowerCase()) return null;
  return unix(unc[2] ?? "").replace(/(.)\/+$/, "$1") || "/";
}
