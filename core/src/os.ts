// What differs between the systems SZPShell runs on, in one place. Pure: the system is always an
// argument, so that both behaviours are tested on either one.
import { DEFAULT_SETTINGS } from "./settings";
import type { Settings } from "./types";

export type Os = "windows" | "macos";

/** From Node's `process.platform`. Only Windows and macOS are built. */
export const osFromPlatform = (platform: string): Os => (platform === "darwin" ? "macos" : "windows");

/** What the interface may offer. */
export interface Capabilities {
  serial: boolean;
  quickTerminal: boolean;
}

export const capabilities = (os: Os): Capabilities => ({ serial: os === "windows", quickTerminal: os === "windows" });

/** The shell macOS accounts start with, unless the user chose bash. */
export const loginShellKind = (loginShell: string | undefined): "zsh" | "bash" => (/(^|\/)bash$/.test(loginShell ?? "") ? "bash" : "zsh");

/** The shell project actions run in, whatever the default terminal is. */
export function projectShell(os: Os, loginShell?: string): "powershell" | "zsh" | "bash" {
  return os === "windows" ? "powershell" : loginShellKind(loginShell);
}

export function defaultSettings(os: Os, loginShell?: string): Settings {
  if (os === "windows") return DEFAULT_SETTINGS;
  return {
    ...DEFAULT_SETTINGS,
    terminalFont: "Menlo",
    defaultProfileId: loginShellKind(loginShell),
    quickTerminal: { ...DEFAULT_SETTINGS.quickTerminal, enabled: false },
  };
}

/** An absolute path on a local drive or disk. Network paths are not local. */
export function isLocalPath(os: Os, path: string): boolean {
  if (os === "windows") return /^[A-Za-z]:[\\/]/.test(path);
  // "//host" is a network name to some programs; "/net" mounts another machine just by being looked at.
  return path.startsWith("/") && !path.startsWith("//") && !/^\/net(\/|$)/.test(path);
}

export const pathSeparator = (os: Os): "\\" | "/" => (os === "windows" ? "\\" : "/");

/** Both systems ignore case in file names as they are installed. */
export function samePath(os: Os, a: string, b: string): boolean {
  const plain = (value: string) => (os === "windows" ? value.replace(/\\/g, "/") : value).replace(/(.)\/+$/, "$1").toLowerCase();
  return plain(a) === plain(b);
}

/** `/Users/sam/code` as `~/code`, the way shells on macOS show it. Windows paths stay whole. */
export function shortenHome(os: Os, path: string, home: string): string {
  if (os === "windows" || !home || home === "/") return path;
  if (path === home) return "~";
  return path.startsWith(`${home}/`) ? `~${path.slice(home.length)}` : path;
}

/** One argument for sh, bash and zsh: nothing inside single quotes is read as anything. */
export const shQuote = (value: string): string => `'${value.replace(/'/g, "'\\''")}'`;
