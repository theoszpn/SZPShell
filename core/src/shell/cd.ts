// The change-folder command of each shell, quoted so that no folder name can run anything.
import type { TerminalKind } from "../types";
import { familyOf, toShellPath } from "./paths";

/** PowerShell treats the typographic quotes as single quotes too: all of them are doubled. */
const PS_QUOTES = /['\u2018\u2019\u201a\u201b]/g;

/** Null when the folder cannot be named safely in this shell. */
export function changeFolderCommand(windowsPath: string, kind: TerminalKind, distro?: string): string | null {
  // A control character (a newline is legal in a Linux name) would press Enter in the middle.
  if (!windowsPath || /[\u0000-\u001f\u007f-\u009f]/.test(windowsPath)) return null;
  const family = familyOf(kind);
  if (family === "powershell") return `Set-Location -LiteralPath '${windowsPath.replace(PS_QUOTES, "$&$&")}'`;
  if (family === "cmd") {
    if (windowsPath.includes('"')) return null;
    // At the prompt "%name%" expands even between quotes. Closing the quotes around each "%" and
    // escaping it keeps cmd from finding a variable of that name.
    const quoted = `"${windowsPath.replace(/%/g, '"^%"')}"`;
    // cmd cannot stay in a network folder: pushd maps a drive letter for it.
    return windowsPath.startsWith("\\\\") ? `pushd ${quoted}` : `cd /d ${quoted}`;
  }
  if (family !== "bash") return null;
  const unix = toShellPath(windowsPath, distro === undefined ? { kind } : { kind, distro });
  return unix === null ? null : `cd '${unix.replace(/'/g, "'\\''")}'`;
}
