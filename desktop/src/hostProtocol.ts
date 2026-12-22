// Messages between the main process, the terminal host and the window.
import type { CreateTerminalOptions, SubmitResult, TerminalSnapshot } from "@szpshell/core/api";
import type { ShellProfile, TerminalInfo, TerminalMode } from "@szpshell/core/types";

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
}

/** Requests that get a reply. */
export interface HostRequests {
  profiles: [[], ShellProfile[]];
  create: [[CreateTerminalOptions], TerminalInfo];
  list: [[], TerminalInfo[]];
  /** False when there is no such terminal; the snapshot itself goes over the data port. */
  attach: [[string, string], boolean];
  submit: [[string, string], SubmitResult];
  close: [[string, boolean], boolean];
  /** Number of terminals with something running. */
  busy: [[], number];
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
  shutdown: [];
}

export type ToHost =
  | { type: "config"; config: HostConfig }
  | { type: "port" }
  | { type: "request"; id: number; method: keyof HostRequests; args: unknown[] }
  | { type: "send"; method: keyof HostSends; args: unknown[] };

export type FromHost = { type: "reply"; id: number; ok: true; value: unknown } | { type: "reply"; id: number; ok: false; error: string };

/** Host to window, over the data port: one channel, so that the order is kept. */
export type PortMessage =
  | { type: "data"; id: string; data: string }
  | { type: "info"; info: TerminalInfo }
  | { type: "closed"; id: string }
  | { type: "snapshot"; reqId: string; snapshot: TerminalSnapshot | null };
