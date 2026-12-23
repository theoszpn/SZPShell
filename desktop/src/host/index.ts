// The terminal host: one utility process that owns every terminal. A window that reloads or dies
// does not touch them.
import { randomUUID } from "node:crypto";
import { statSync } from "node:fs";
import { createRequire } from "node:module";
import path from "node:path";
import type * as NodePty from "node-pty";
import type { CreateTerminalOptions } from "@szpshell/core/api";
import type { TerminalInfo } from "@szpshell/core/types";
import type { CreateExtra, FromHost, HostConfig, HostRequests, HostSends, PortMessage, ToHost } from "../hostProtocol";
import { MAC } from "../os";
import { startingFolder } from "./folder";
import { detectShells, type Shell } from "./profiles";
import { SerialSession, serialPorts } from "./serial";
import { Session, type SessionOwner } from "./session";

const parent = process.parentPort;
const sessions = new Map<string, Session | SerialSession>();
let config: HostConfig | null = null;
let port: Electron.MessagePortMain | null = null;
let shells: Promise<Shell[]> | null = null;
let ptyModule: typeof NodePty | null = null;

function current(): HostConfig {
  if (!config) throw new Error("the host is not configured");
  return config;
}

function pty(): typeof NodePty {
  ptyModule ??= createRequire(path.join(current().nativeDir, "index.js"))("node-pty") as typeof NodePty;
  return ptyModule;
}

const post = (message: PortMessage) => port?.postMessage(message);

const owner: SessionOwner = {
  config: current,
  data: (id, data) => post({ type: "data", id, data }),
  info: (info) => {
    post({ type: "info", info });
    parent.postMessage({ type: "terminal", info } satisfies FromHost);
  },
};

const allShells = () => (shells ??= detectShells());

function isFolder(folder: string): boolean {
  try {
    return statSync(folder).isDirectory();
  } catch {
    return false;
  }
}

async function create(options: CreateTerminalOptions, extra: CreateExtra = {}): Promise<TerminalInfo> {
  const settings = current();
  const id = extra.id ?? `t-${randomUUID()}`;
  const mode = options.mode ?? settings.defaultMode;
  const paneId = options.paneId ?? null;
  let session: Session | SerialSession;
  if (options.serial) {
    const title = options.title ?? options.serial.path;
    session = new SerialSession({ id, serial: options.serial, cols: options.cols, rows: options.rows, mode, paneId, title }, owner);
  } else {
    const shell: Shell | undefined = extra.ssh
      ? { profile: { id: "ssh", kind: "ssh", label: "SSH" }, executable: extra.ssh.file }
      : extra.program
        ? { profile: { id: "claude", kind: "claude", label: "Claude Code" }, executable: extra.program.file }
        : (await allShells()).find((s) => s.profile.id === options.profileId);
    if (!shell) throw new Error("unknown-profile");
    const cwd = startingFolder(options.cwd, [settings.startFolder, settings.home], settings.home, isFolder);
    session = new Session({ id, shell, cwd, cols: options.cols, rows: options.rows, mode, paneId, title: options.title ?? shell.profile.label, pty: pty(), extra }, owner);
  }
  sessions.set(id, session);
  const info = session.info();
  owner.info(info);
  return info;
}

async function close(id: string, force: boolean): Promise<boolean> {
  const session = sessions.get(id);
  if (!session) return true;
  if (!force && session.busy) return false;
  sessions.delete(id);
  await session.dispose();
  post({ type: "closed", id });
  parent.postMessage({ type: "terminalClosed", id } satisfies FromHost);
  return true;
}

const requests: { [K in keyof HostRequests]: (...args: HostRequests[K][0]) => HostRequests[K][1] | Promise<HostRequests[K][1]> } = {
  profiles: async () => (await allShells()).map((s) => s.profile),
  create,
  list: () => [...sessions.values()].map((s) => s.info()),
  attach: (id, reqId) => {
    const session = sessions.get(id);
    if (!session || !port) return false;
    session.attach(reqId, (answered, snapshot) => post({ type: "snapshot", reqId: answered, snapshot }));
    return true;
  },
  submit: async (id, text) => (await sessions.get(id)?.submit(text)) ?? { ok: false, reason: "unknown-terminal" },
  close,
  busy: () => [...sessions.values()].filter((s) => s.busy).length,
  // Serial is left out on macOS (capabilities): its module is not even loaded there.
  serialPorts: () => (MAC ? [] : serialPorts(current().nativeDir)),
  serialRelease: (id, release) => {
    const session = sessions.get(id);
    return session instanceof SerialSession && session.release(release);
  },
  processes: async (id) => {
    const session = sessions.get(id);
    return session instanceof Session ? session.processes() : null;
  },
};

async function shutdown(): Promise<void> {
  await Promise.all([...sessions.values()].map((s) => s.dispose()));
  sessions.clear();
  process.exit(0);
}

const sends: { [K in keyof HostSends]: (...args: HostSends[K]) => void } = {
  write: (id, data) => sessions.get(id)?.write(data),
  paste: (id, text) => sessions.get(id)?.paste(text),
  resize: (id, cols, rows) => sessions.get(id)?.resize(cols, rows),
  ack: (id, chars) => sessions.get(id)?.ack(chars),
  setMode: (id, mode) => sessions.get(id)?.setMode(mode),
  setNotifications: (id, on) => sessions.get(id)?.setNotifications(on),
  rename: (id, title) => sessions.get(id)?.rename(title),
  clear: (id) => sessions.get(id)?.clear(),
  setClaudeSession: (id, sessionId) => sessions.get(id)?.setClaudeSession(sessionId),
  shutdown: () => void shutdown(),
};

async function handle(message: ToHost, ports: Electron.MessagePortMain[]): Promise<void> {
  if (message.type === "config") {
    config = message.config;
    if (config.path) process.env.PATH = config.path;
  }
  else if (message.type === "port") {
    port?.close();
    // A new window page: nothing is attached to it yet.
    for (const session of sessions.values()) session.detach();
    port = ports[0] ?? null;
    port?.start();
  } else if (message.type === "send") {
    (sends[message.method] as (...args: unknown[]) => void)(...message.args);
  } else {
    let reply: FromHost;
    try {
      const value = await (requests[message.method] as (...args: unknown[]) => unknown)(...message.args);
      reply = { type: "reply", id: message.id, ok: true, value };
    } catch (error) {
      reply = { type: "reply", id: message.id, ok: false, error: error instanceof Error ? error.message : String(error) };
    }
    parent.postMessage(reply);
  }
}

parent.on("message", (event) => {
  handle(event.data as ToHost, event.ports).catch((error: unknown) => console.error("host:", error));
});

// One failing terminal must not end all the others.
process.on("uncaughtException", (error) => console.error("host:", error));
process.on("unhandledRejection", (error) => console.error("host:", error));
