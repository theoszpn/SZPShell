// Messages between the main process, the terminal host and the window.
import type { CreateTerminalOptions, SubmitResult, TerminalSnapshot } from "@szpshell/core/api";
import type { SerialPortInfo, ShellProfile, TerminalInfo, TerminalMode } from "@szpshell/core/types";

export interface HostConfig {
  /** Folder holding node_modules with the native modules (unpacked from the asar). */
  nativeDir: string;
  integrationDir: string;
  home: string;
  startFolder: string | null;
  scrollback: number;
  defaultMode: TerminalMode;
  notifications: boolean;
  /** Colours of the terminal surface, answered to programs that ask. */
  foreground: string;
  background: string;
  /** Language of the few lines the host itself writes in a terminal (serial status). */
  french?: boolean;
  /** macOS: the PATH for the programs started from now on. */
  path?: string;
}

/** What only the main process may decide about a new terminal; never comes from the window. */
export interface CreateExtra {
  id?: string;
  /** Added to a shell's environment. */
  env?: Record<string, string>;
  /** A program run directly instead of a shell (Claude Code). */
  program?: { file: string; args: string[]; env: Record<string, string> };
  /** `ssh`, built by the main process from the stored machine. `args` ends with `user@host`. */
  ssh?: { file: string; args: string[]; env: Record<string, string>; integration: boolean };
  claudeSessionId?: string;
}

/** Requests that get a reply. */
export interface HostRequests {
  profiles: [[], ShellProfile[]];
  create: [[CreateTerminalOptions, CreateExtra?], TerminalInfo];
  list: [[], TerminalInfo[]];
  /** False when there is no such terminal; the snapshot itself goes over the data port. */
  attach: [[string, string], boolean];
  submit: [[string, string], SubmitResult];
  close: [[string, boolean], boolean];
  /** Number of terminals with something running. */
  busy: [[], number];
  serialPorts: [[], SerialPortInfo[]];
  serialRelease: [[string, boolean], boolean];
  /** The shell's process and those of its console, for "end what runs here". */
  processes: [[string], { pid: number; attached: number[] } | null];
}

/** Messages without a reply. */
export interface HostSends {
  write: [string, string];
  paste: [string, string];
  resize: [string, number, number];
  ack: [string, number];
  setMode: [string, TerminalMode];
  setNotifications: [string, boolean];
  rename: [string, string];
  clear: [string];
  setClaudeSession: [string, string | null];
  shutdown: [];
}

export type ToHost =
  | { type: "config"; config: HostConfig }
  | { type: "port" }
  | { type: "request"; id: number; method: keyof HostRequests; args: unknown[] }
  | { type: "send"; method: keyof HostSends; args: unknown[] };

export type FromHost =
  | { type: "reply"; id: number; ok: true; value: unknown }
  | { type: "reply"; id: number; ok: false; error: string }
  /** News of the terminals, for the main process itself. */
  | { type: "terminal"; info: TerminalInfo }
  | { type: "terminalClosed"; id: string };

/** Host to window, over the data port: one channel, so that the order is kept. */
export type PortMessage =
  | { type: "data"; id: string; data: string }
  | { type: "info"; info: TerminalInfo }
  | { type: "closed"; id: string }
  | { type: "snapshot"; reqId: string; snapshot: TerminalSnapshot | null };
