import { folder } from "./disk";
import type { CreateTerminalOptions, TerminalsApi } from "@szpshell/core/api";
import type { ShellProfile, TerminalInfo } from "@szpshell/core/types";
import { HOME } from "./disk";
import { SerialProgram } from "./serial";
import { sshFailure } from "./ssh";
import { readJson } from "./storage";
import type { SshHost } from "@szpshell/core/types";
import { FakeShell, type ShellHost } from "./fakeShell";
import type { Program } from "./program";

const WINDOWS_PROFILES: ShellProfile[] = [
  { id: "powershell", kind: "powershell", label: "Windows PowerShell" },
  { id: "cmd", kind: "cmd", label: "cmd" },
  { id: "gitbash", kind: "gitbash", label: "Git Bash" },
  { id: "wsl:Ubuntu", kind: "wsl", label: "Ubuntu (WSL)", distro: "Ubuntu" },
];

/** Enough to redraw a terminal that is attached again. */
const SCREEN_LIMIT = 400_000;

interface Entry {
  info: TerminalInfo;
  shell: Program;
  screen: string;
  nonce: string;
  attached: boolean;
}

function listeners<A extends unknown[]>() {
  const all = new Set<(...args: A) => void>();
  return {
    add(listener: (...args: A) => void) {
      all.add(listener);
      return () => void all.delete(listener);
    },
    emit(...args: A) {
      for (const listener of all) listener(...args);
    },
  };
}

export interface SpawnOptions {
  profileId: string;
  cwd: string;
  cols: number;
  rows: number;
  title?: string | null;
  paneId?: string | null;
  claudeSessionId?: string | null;
}

export interface BrowserTerminals extends TerminalsApi {
  /** A terminal running something else than the simulated shell (the simulated `claude`). */
  spawn(options: SpawnOptions, make: (host: ShellHost) => Program): TerminalInfo;
  /** Ends what runs in a simulated shell (the "process tree"). */
  endRunning(id: string): boolean;
}

export function createTerminals(PROFILES: ShellProfile[] = WINDOWS_PROFILES): BrowserTerminals {
  const entries = new Map<string, Entry>();
  const data = listeners<[string, string]>();
  const info = listeners<[TerminalInfo]>();
  const closed = listeners<[string]>();
  let next = 1;

  const publish = (entry: Entry) => info.emit({ ...entry.info });

  function create(options: CreateTerminalOptions, make?: (host: ShellHost) => Program, claudeSessionId: string | null = null): TerminalInfo {
    const special =
      options.profileId === "ssh" ? { id: "ssh", kind: "ssh" as const, label: "SSH" } : options.profileId === "serial" ? { id: "serial", kind: "serial" as const, label: options.serial?.path ?? "COM" } : null;
    const profile = make ? { id: "claude", kind: "claude" as const, label: "Claude Code" } : (special ?? PROFILES.find((p) => p.id === options.profileId) ?? PROFILES[0]!);
    // As the desktop: a folder that was asked for is used or refused, never replaced.
    if (options.cwd && profile.kind !== "ssh" && profile.kind !== "serial" && !folder(options.cwd)) throw new Error("folder-not-found");
    const machine = profile.kind === "ssh" ? readJson<SshHost[]>("ssh", []).find((h) => h.id === options.sshHostId) : undefined;
    if (profile.kind === "ssh" && !machine) throw new Error("unknown machine");
    const id = `t${next++}`;
    const nonce = Math.random().toString(36).slice(2, 10);
    const entry: Entry = {
      nonce,
      screen: "",
      attached: false,
      info: {
        id,
        kind: profile.kind,
        profileId: profile.id,
        title: options.title ?? profile.label,
        cwd: profile.kind === "ssh" || profile.kind === "serial" ? null : (options.cwd ?? HOME),
        shellCwd: null,
        gitBranch: null,
        mode: options.mode ?? "improved",
        state: "starting",
        integration: profile.kind === "cmd" ? "basic" : "full",
        exactInput: true,
        bracketedPaste: profile.kind !== "cmd",
        cols: options.cols,
        rows: options.rows,
        startedAt: Date.now(),
        runningSince: null,
        lastCommand: null,
        exitCode: null,
        claudeSessionId,
        paneId: options.paneId ?? null,
        notifications: true,
      },
      shell: null as unknown as Program,
    };
    const host: ShellHost = {
      data(text) {
        entry.screen += text;
        if (entry.screen.length > SCREEN_LIMIT) entry.screen = entry.screen.slice(entry.screen.indexOf("\n", entry.screen.length - SCREEN_LIMIT) + 1);
        if (entry.attached) data.emit(id, text);
      },
      change(change) {
        Object.assign(entry.info, change);
        publish(entry);
      },
      exit() {
        entry.shell.dispose();
      },
    };
    const failure = machine ? sshFailure(machine) : null;
    if (make) entry.shell = make(host);
    else if (profile.kind === "serial") entry.shell = new SerialProgram(host);
    // zsh and bash behave as the one POSIX shell the simulation knows.
    else entry.shell = new FakeShell(profile.kind === "zsh" || profile.kind === "bash" ? "gitbash" : profile.kind, options.cwd ?? HOME, nonce, host, machine ? `${machine.user}@raspberrypi` : null);
    entries.set(id, entry);
    if (failure) {
      host.data(failure.map((line) => `${line}\r\n`).join(""));
      host.change({ state: "exited", exitCode: 255 });
    } else entry.shell.start();
    return { ...entry.info };
  }

  return {
    endRunning(id) {
      const shell = entries.get(id)?.shell;
      return shell instanceof FakeShell && shell.endRunning();
    },
    spawn: (options, make) => create({ ...options, mode: "improved" }, make, options.claudeSessionId ?? null),
    profiles: async () => PROFILES,
    create: async (options) => create(options),
    list: async () => [...entries.values()].map((e) => ({ ...e.info })),
    async attach(id) {
      const entry = entries.get(id);
      if (!entry) return null;
      entry.attached = true;
      return { info: { ...entry.info }, screen: entry.screen, blocks: [], nonce: entry.nonce };
    },
    // Answers arrive on a later turn, as they would from another process.
    write(id, text) {
      const entry = entries.get(id);
      if (entry && entry.info.state !== "exited") queueMicrotask(() => entry.shell.write(text));
    },
    async submit(id, text) {
      const entry = entries.get(id);
      if (!entry) return { ok: false, reason: "unknown-terminal" };
      if (entry.info.state === "exited") return { ok: false, reason: "exited" };
      if (!entry.shell.atPrompt) return { ok: false, reason: "not-at-prompt" };
      entry.shell.submit(text);
      return { ok: true, method: entry.info.kind === "cmd" ? "typed" : entry.info.kind === "powershell" ? "pipe" : "paste" };
    },
    paste(id, text) {
      entries.get(id)?.shell.insert(text);
    },
    resize(id, cols, rows) {
      const entry = entries.get(id);
      if (!entry || (entry.info.cols === cols && entry.info.rows === rows)) return;
      Object.assign(entry.info, { cols, rows });
    },
    ack() {},
    setMode(id, mode) {
      const entry = entries.get(id);
      if (!entry) return;
      entry.info.mode = mode;
      publish(entry);
    },
    setNotifications(id, on) {
      const entry = entries.get(id);
      if (!entry) return;
      entry.info.notifications = on;
      publish(entry);
    },
    // The simulated computer keeps no second copy of the screen.
    clear() {},
    rename(id, title) {
      const entry = entries.get(id);
      if (!entry) return;
      entry.info.title = title;
      publish(entry);
    },
    async close(id, force) {
      const entry = entries.get(id);
      if (!entry) return true;
      if (!force && (entry.info.state === "running" || entry.info.state === "fullscreen")) return false;
      entry.shell.dispose();
      entries.delete(id);
      closed.emit(id);
      return true;
    },
    async serialRelease(id, release) {
      const shell = entries.get(id)?.shell;
      if (!(shell instanceof SerialProgram)) return false;
      shell.release(release);
      return true;
    },
    onData: data.add,
    onInfo: info.add,
    onClosed: closed.add,
  };
}
