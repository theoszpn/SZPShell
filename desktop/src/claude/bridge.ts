// The Claude Code bridge of the main process: ties the local server, the session registry, the
// terminals and the read-only sources together. Nothing here types, answers or approves anything
// unless the window asked for it because of a user's action.
import { randomBytes, randomUUID } from "node:crypto";
import { mkdir, readdir, rm, stat, writeFile } from "node:fs/promises";
import path from "node:path";
import type { CreateTerminalOptions, PermissionAnswer } from "@szpshell/core/api";
import { outsideSession, parseAgents } from "@szpshell/core/claude/agents.ts";
import { buildClaudeArgs, buildClaudeSettings, displayCommand } from "@szpshell/core/claude/settings.ts";
import { buildSummary } from "@szpshell/core/claude/summary.ts";
import { sanitizePaste } from "@szpshell/core/shell/input";
import { cleanEnv } from "@szpshell/core/shell/launch";
import type { ClaudeEvent, ClaudeGitFacts, ClaudeLimits, ClaudeSession, NewSessionOptions, NightCheck, NightSummary, PastSession, Settings, TerminalInfo, Timed } from "@szpshell/core/types";
import type { Home } from "../home";
import type { CreateExtra } from "../hostProtocol";
import { Storage } from "../storage";
import { emptyFolderIn, Git } from "./git";
import { nightChecks, reportFiles } from "./night";
import { PastSessions } from "./past";
import { findClaude, findGit, findGitBash } from "./programs";
import { Registry } from "./registry";
import { run } from "./run";
import { BridgeServer, type Message } from "./server";
import { EventStore, isSessionId } from "./store";
import { findSzpflow, startSzpflow } from "./szpflow";

export interface BridgeDeps {
  userData: string;
  home: Home;
  settings(): Settings;
  saveSettings(patch: Partial<Settings>): Promise<unknown>;
  createTerminal(options: CreateTerminalOptions, extra: CreateExtra): Promise<TerminalInfo>;
  write(terminalId: string, data: string): void;
  setClaudeSession(terminalId: string, sessionId: string): void;
  emit: {
    session(session: ClaudeSession): void;
    event(event: ClaudeEvent): void;
    limits(limits: Timed<ClaudeLimits>): void;
  };
  power: { onBattery(): boolean | null; start(): number; stop(id: number): void };
}

interface Terminal {
  kind: TerminalInfo["kind"];
  state: TerminalInfo["state"];
  bracketedPaste: boolean;
}

const OUTSIDE_EVERY_MS = 10_000;
const STATUS_COMMAND_MS = 2000;
const test = () => process.env.SZPSHELL_TEST === "1";

export class ClaudeBridge {
  private readonly server: BridgeServer;
  private readonly registry: Registry;
  private readonly events: EventStore;
  private readonly past_: PastSessions;
  private readonly git_: Git;
  private readonly folder: string;
  private readonly headerFile: string;
  private readonly token = randomBytes(32).toString("hex");
  private port = 0;
  private readonly terminals = new Map<string, Terminal>();
  private outside = new Map<string, ClaudeSession>();
  /** Outside sessions the user removed: `claude agents` would list them again. */
  private readonly dismissed = new Set<string>();
  private outsideAt = 0;
  private version: { installed: boolean; version: string | null } | null = null;
  private blocker: number | null = null;
  private awakeUsed = false;
  private awakeTimer: ReturnType<typeof setTimeout> | null = null;
  private closing = false;

  constructor(private readonly deps: BridgeDeps) {
    this.folder = path.join(deps.userData, "bridge");
    this.headerFile = path.join(this.folder, "hdr.txt");
    this.events = new EventStore(path.join(deps.userData, "claude-events"));
    this.git_ = new Git(() => findGit(process.env), emptyFolderIn(deps.userData));
    this.past_ = new PastSessions(deps.home.claude);
    this.server = new BridgeServer(this.token, {
      hook: (message, terminal, requestId) => this.registry.hook(message, this.known(terminal), requestId),
      statusLine: (message, terminal) => this.statusLine(message, terminal),
      abandoned: (requestId) => this.registry.lose(requestId),
    });
    this.registry = new Registry(this.events, new Storage(this.events.folder), {
      session: (session) => {
        deps.emit.session(session);
        this.watchAwake();
      },
      event: deps.emit.event,
      limits: deps.emit.limits,
      release: (requestId) => this.server.release(requestId),
      discovered: (session) => this.discovered(session),
    });
  }

  async start(): Promise<void> {
    await mkdir(this.folder, { recursive: true });
    for (const name of await readdir(this.folder)) if (/^settings-.*\.json$/.test(name)) await rm(path.join(this.folder, name), { force: true });
    await this.registry.load(this.deps.settings().claudeBridge.keepDays);
    this.port = await this.server.listen();
    await writeFile(this.headerFile, `X-SZP-Token: ${this.token}\n`, { mode: 0o600 });
  }

  // ── Terminals ─────────────────────────────────────────────────────────────

  private known(terminal: string | null): string | null {
    return terminal !== null && this.terminals.has(terminal) ? terminal : null;
  }

  private discovered(session: ClaudeSession): void {
    if (session.terminalId) this.deps.setClaudeSession(session.terminalId, session.id);
    void this.git_.head(session.folder).then((head) => this.registry.setStartHead(session.id, head));
  }

  private sessionsIn(terminalId: string): ClaudeSession[] {
    return this.registry.list().filter((s) => s.terminalId === terminalId && s.state.value !== "ended" && s.state.value !== "error");
  }

  terminalChanged(info: TerminalInfo): void {
    const before = this.terminals.get(info.id);
    this.terminals.set(info.id, { kind: info.kind, state: info.state, bracketedPaste: info.bracketedPaste });
    if (before?.state === info.state) return;
    const claude = info.kind === "claude" && info.state === "exited";
    // In a shell, the prompt coming back means the program typed there has ended.
    const shell = info.kind !== "claude" && (info.state === "exited" || (info.state === "prompt" && before !== undefined && before.state !== "starting"));
    if (!claude && !shell) return;
    const ids = this.sessionsIn(info.id).map((s) => s.id);
    if (ids.length === 0) return;
    // SessionEnd may still be on its way.
    setTimeout(() => {
      if (this.closing) return;
      for (const id of ids) {
        const state = this.registry.get(id)?.tracked.session.state.value;
        this.registry.gone(id, info.exitCode !== null && info.exitCode !== 0 && state !== "done");
      }
    }, claude ? 1500 : 3000);
  }

  terminalClosed(id: string): void {
    this.terminals.delete(id);
    if (!this.closing) for (const session of this.sessionsIn(id)) this.registry.gone(session.id, false);
  }

  /** The terminal host died, and every terminal with it. */
  hostGone(): void {
    for (const id of [...this.terminals.keys()]) {
      for (const session of this.sessionsIn(id)) this.registry.gone(session.id, session.state.value !== "done");
    }
    this.terminals.clear();
  }

  private async writeSettings(name: string, terminalId: string): Promise<string> {
    const file = path.join(this.folder, `settings-${name}.json`);
    const shell = findGitBash(process.env) ? "bash" : "powershell";
    await writeFile(file, JSON.stringify(buildClaudeSettings({ port: this.port, headerFile: this.headerFile, shell, terminal: terminalId }), null, 1));
    return file;
  }

  /** What a new shell terminal needs so that `claude` typed in it is connected too. */
  async prepareShell(profileId: string): Promise<CreateExtra> {
    const { claudeBridge } = this.deps.settings();
    if (!this.port || !claudeBridge.enabled || !claudeBridge.wrapTypedClaude || !["powershell", "pwsh", "gitbash"].includes(profileId)) return {};
    const id = `t-${randomUUID()}`;
    // Known from now on: its first message may arrive before the host's first news of it.
    this.terminals.set(id, { kind: profileId as TerminalInfo["kind"], state: "starting", bracketedPaste: false });
    const file = await this.writeSettings(id, id);
    return { id, env: { SZP_CLAUDE_SETTINGS: file.replace(/\\/g, "/") } };
  }

  // ── Starting ──────────────────────────────────────────────────────────────

  async available(): Promise<{ installed: boolean; version: string | null }> {
    const program = findClaude(process.env);
    if (!program) return { installed: false, version: null };
    if (!this.version?.version) {
      const result = await run(program.file, [...program.args, "--version"], { cwd: await this.emptyFolder(), env: cleanEnv(process.env), timeoutMs: 10_000 });
      this.version = { installed: true, version: (result && /\d+\.\d+\.\d+/.exec(result.stdout)?.[0]) ?? null };
    }
    return this.version;
  }

  private async emptyFolder(): Promise<string> {
    const folder = emptyFolderIn(this.deps.userData);
    await mkdir(folder, { recursive: true });
    return folder;
  }

  commandLine(options: NewSessionOptions): string {
    return displayCommand(buildClaudeArgs(options, null, null));
  }

  async startSession(options: NewSessionOptions, cols: number, rows: number, paneId: string | null): Promise<TerminalInfo | null> {
    const program = findClaude(process.env);
    if (!program) return null;
    if (!(await stat(options.folder).catch(() => null))?.isDirectory()) throw new Error("no-such-folder");
    const terminalId = `t-${randomUUID()}`;
    const sessionId = options.resumeId && !options.fork ? options.resumeId : randomUUID();
    const connected = this.deps.settings().claudeBridge.enabled && this.port > 0;
    const settingsFile = connected ? await this.writeSettings(sessionId, terminalId) : null;
    const args = buildClaudeArgs(options, settingsFile, sessionId);
    // A copy is given its id in advance, so that its card exists before the first event.
    const copy = args.indexOf("--fork-session");
    if (copy >= 0) args.splice(copy + 1, 0, "--session-id", sessionId);
    const head = await this.git_.head(options.folder);

    this.terminals.set(terminalId, { kind: "claude", state: "starting", bracketedPaste: false });
    this.outside.delete(sessionId);
    this.registry.register(
      sessionId,
      options.folder,
      { terminalId, night: options.night === true, name: options.name?.trim() || null, source: connected ? "connected" : "limited" },
      head,
    );
    let info: TerminalInfo;
    try {
      info = await this.deps.createTerminal(
        { profileId: "claude", cwd: options.folder, cols, rows, paneId, title: options.name?.trim().slice(0, 200) || "Claude Code" },
        { id: terminalId, claudeSessionId: sessionId, program: { file: program.file, args: [...program.args, ...args], env: cleanEnv(process.env) } },
      );
    } catch (error) {
      this.terminals.delete(terminalId);
      this.registry.forget(sessionId);
      throw error;
    }
    const remembered = Object.entries({ ...this.deps.settings().claudeDefaults, [options.folder]: { model: options.model, effort: options.effort, mode: options.mode } }).slice(-500);
    await this.deps.saveSettings({ claudeDefaults: Object.fromEntries(remembered) }).catch((error: unknown) => console.error(error));
    return info;
  }

  // ── Status line ───────────────────────────────────────────────────────────

  private async statusLine(message: Message, terminal: string | null): Promise<string> {
    const id = this.registry.statusLine(message, this.known(terminal));
    if (id === null) return "";
    // The user's own status line keeps being shown: SZPShell runs it in place of Claude Code.
    const own = (await this.past_.userSettings())?.statusLine as { command?: unknown } | undefined;
    if (typeof own?.command !== "string" || own.command === "") return "";
    const bash = findGitBash(process.env);
    const shell = bash ?? path.join(process.env.SystemRoot || "C:\\Windows", "System32", "WindowsPowerShell", "v1.0", "powershell.exe");
    const args = bash ? ["-c", own.command] : ["-NoProfile", "-NonInteractive", "-Command", own.command];
    const folder = this.registry.get(id)?.tracked.session.folder ?? "";
    const cwd = (await stat(folder).catch(() => null))?.isDirectory() ? folder : await this.emptyFolder();
    const result = await run(shell, args, { cwd, env: cleanEnv(process.env), input: JSON.stringify(message), timeoutMs: STATUS_COMMAND_MS, maxBytes: 16_000 });
    return result?.stdout ?? "";
  }

  // ── Sessions ──────────────────────────────────────────────────────────────

  sessions(): ClaudeSession[] {
    void this.refreshOutside().catch((error: unknown) => console.error("outside sessions:", error));
    const own = this.registry.list();
    const shown = new Set(this.outside.keys());
    return [...own.filter((s) => !shown.has(s.id)), ...this.outside.values()];
  }

  /** Sessions started elsewhere, at most every 10 s, never awaited by the window. */
  private async refreshOutside(): Promise<void> {
    const now = Date.now();
    if (now - this.outsideAt < OUTSIDE_EVERY_MS) return;
    this.outsideAt = now;
    const program = findClaude(process.env);
    if (!program) return;
    const result = await run(program.file, [...program.args, "agents", "--json", "--all"], { cwd: await this.emptyFolder(), env: cleanEnv(process.env), timeoutMs: 4000, maxBytes: 2_000_000 });
    if (!result || result.code !== 0 || this.closing) return;
    const next = new Map<string, ClaudeSession>();
    for (const seen of parseAgents(result.stdout)) {
      const state = this.registry.get(seen.id)?.tracked.session.state.value;
      // One we are connected to is known better than this.
      if (state !== undefined && ((state !== "ended" && state !== "error") || seen.state === "ended")) continue;
      if (seen.state === "ended" && this.dismissed.has(seen.id)) continue;
      next.set(seen.id, outsideSession(seen, Date.now()));
    }
    for (const session of next.values()) {
      const old = this.outside.get(session.id);
      if (!old || old.state.value !== session.state.value || old.name !== session.name) this.deps.emit.session(session);
    }
    for (const [id, old] of this.outside) {
      if (!next.has(id) && !this.registry.get(id)) this.deps.emit.session({ ...old, pending: [], waitingReason: null, state: { value: "ended", updatedAt: Date.now() }, endedAt: Date.now() });
    }
    this.outside = next;
  }

  limits(): Timed<ClaudeLimits> | null {
    return this.registry.limits();
  }

  events_(sessionId: string, from?: number, to?: number): Promise<ClaudeEvent[]> {
    return this.events.read(sessionId, from, to);
  }

  private sharedFolder(session: ClaudeSession): boolean {
    const same = (folder: string) => folder.replace(/[\\/]+$/, "").toLowerCase();
    return [...this.registry.list(), ...this.outside.values()].some(
      (other) => other.id !== session.id && other.state.value !== "ended" && other.state.value !== "error" && same(other.folder) === same(session.folder),
    );
  }

  private session(sessionId: string): ClaudeSession | null {
    return this.registry.get(sessionId)?.tracked.session ?? this.outside.get(sessionId) ?? null;
  }

  async git(sessionId: string): Promise<ClaudeGitFacts> {
    const session = this.session(sessionId);
    const changes = session ? await this.git_.changes(session.folder, this.registry.get(sessionId)?.startHead ?? null) : null;
    return {
      available: changes !== null,
      files: changes?.files ?? [],
      commits: changes?.commits ?? [],
      shared: session ? this.sharedFolder(session) : false,
      updatedAt: Date.now(),
    };
  }

  // ── Actions: only ever from a user's click ────────────────────────────────

  answerPermission(sessionId: string, requestId: string, answer: PermissionAnswer): boolean {
    const request = this.registry.get(sessionId)?.tracked.session.pending.find((p) => p.id === requestId);
    if (!request?.answerable || !this.server.answer(requestId, answer)) return false;
    this.registry.answered(sessionId, requestId, answer.behavior === "allow");
    return true;
  }

  /** The terminal of a session that is alive with a program in it, never one back at a shell prompt. */
  private liveTerminal(sessionId: string): { id: string; terminal: Terminal; session: ClaudeSession } | null {
    const session = this.registry.get(sessionId)?.tracked.session;
    const id = session?.terminalId;
    const terminal = id ? this.terminals.get(id) : undefined;
    if (!session || !id || !terminal || session.state.value === "ended" || session.state.value === "error") return null;
    return terminal.state === "running" || terminal.state === "fullscreen" ? { id, terminal, session } : null;
  }

  stop(sessionId: string): boolean {
    const live = this.liveTerminal(sessionId);
    if (!live) return false;
    this.deps.write(live.id, "\x1b");
    return true;
  }

  async sendPrompt(sessionId: string, text: string): Promise<boolean> {
    // With a dialog open, Enter would answer it: a prompt must never approve anything. Without
    // hooks SZPShell cannot know whether one is open.
    const ready = () => {
      const live = this.liveTerminal(sessionId);
      return live && live.session.source === "connected" && live.session.pending.length === 0 ? live : null;
    };
    const live = ready();
    const clean = sanitizePaste(text).replace(/\n+$/, "");
    if (!live || !clean.trim()) return false;
    if (live.terminal.bracketedPaste) {
      this.deps.write(live.id, `\x1b[200~${clean.replace(/\n/g, "\r")}\x1b[201~`);
      // Apart, so that the program does not take Enter for a part of the paste.
      await new Promise((resolve) => setTimeout(resolve, 60));
      if (!ready()) return false;
      this.deps.write(live.id, "\r");
    } else this.deps.write(live.id, `${clean.replace(/\n+/g, " ")}\r`);
    return true;
  }

  rename(sessionId: string, name: string): void {
    this.registry.rename(sessionId, name.replace(/[\u0000-\u001f\u007f-\u009f]/g, "").trim().slice(0, 120));
  }

  /** Removes a session that is over, with its history. Refused while its program may still run. */
  async remove(sessionId: string): Promise<boolean> {
    const session = this.session(sessionId);
    if (!session || (session.state.value !== "ended" && session.state.value !== "error")) return false;
    // "Error" may be a failed request in a program that goes on.
    const terminal = session.terminalId ? this.terminals.get(session.terminalId) : undefined;
    if (session.state.value === "error" && (terminal?.state === "running" || terminal?.state === "fullscreen")) return false;
    if (this.outside.delete(sessionId)) this.dismissed.add(sessionId);
    if (this.registry.get(sessionId)) await this.registry.remove(sessionId);
    return true;
  }

  // ── Past sessions ─────────────────────────────────────────────────────────

  private live(): Set<string> {
    return new Set([...this.registry.list(), ...this.outside.values()].filter((s) => s.state.value !== "ended" && s.state.value !== "error").map((s) => s.id));
  }

  past(query: string, limit: number): Promise<{ sessions: PastSession[]; cleanupDays: number | null }> {
    return this.past_.list(query, limit, this.live());
  }

  preview(sessionId: string) {
    return this.past_.preview(sessionId);
  }

  // ── Night ─────────────────────────────────────────────────────────────────

  nightChecks(folder: string, mode: NewSessionOptions["mode"]): Promise<NightCheck[]> {
    return nightChecks(folder, mode, {
      onBattery: () => this.deps.power.onBattery(),
      keptAwake: () => this.blocker !== null,
      gitClean: (f) => this.git_.clean(f),
      userSettings: () => this.past_.userSettings(),
      claudeJson: this.deps.home.claudeJson,
    });
  }

  keepAwake(on: boolean): boolean {
    if (this.awakeTimer) clearTimeout(this.awakeTimer);
    this.awakeTimer = null;
    this.awakeUsed = false;
    if (on) this.blocker ??= this.deps.power.start();
    else if (this.blocker !== null) {
      this.deps.power.stop(this.blocker);
      this.blocker = null;
    }
    this.watchAwake();
    return this.blocker !== null;
  }

  /** Lets the computer sleep again once no night session has been at work for a while. */
  private watchAwake(): void {
    if (this.blocker === null) return;
    const working = this.registry.list().some((s) => s.night && (s.state.value === "working" || s.state.value === "waiting-limit"));
    if (working) {
      this.awakeUsed = true;
      if (this.awakeTimer) clearTimeout(this.awakeTimer);
      this.awakeTimer = null;
    } else if (this.awakeUsed) {
      this.awakeTimer ??= setTimeout(() => this.keepAwake(false), test() ? 500 : 120_000);
    }
  }

  /** Night sessions that closing the window would stop. */
  nightSessions(): number {
    return this.registry
      .list()
      .filter((s) => s.night && s.terminalId !== null && this.terminals.has(s.terminalId) && ["working", "waiting-limit", "needs-you"].includes(s.state.value)).length;
  }

  async summary(sessionId: string): Promise<NightSummary | null> {
    const record = this.registry.get(sessionId);
    if (!record) return null;
    const session = record.tracked.session;
    const [events, changes, reports] = await Promise.all([
      this.events.read(sessionId, session.startedAt),
      this.git_.changes(session.folder, record.startHead),
      reportFiles(session.folder, session.startedAt),
    ]);
    return buildSummary(session, events, changes ?? { files: [], commits: [] }, reports, Date.now());
  }

  // ── Data ──────────────────────────────────────────────────────────────────

  deleteEvents(sessionId: string | null): Promise<void> {
    return this.registry.remove(sessionId !== null && isSessionId(sessionId) ? sessionId : null);
  }

  stored(): Promise<{ bytes: number; items: number }> {
    return this.events.size();
  }

  async openInSzpflow(folder: string): Promise<boolean> {
    const exe = await findSzpflow(this.deps.home.localAppData);
    if (!exe || !(await stat(folder).catch(() => null))?.isDirectory()) return false;
    startSzpflow(exe, folder);
    return true;
  }

  async szpflow(): Promise<boolean> {
    return (await findSzpflow(this.deps.home.localAppData)) !== null;
  }

  // ── End ───────────────────────────────────────────────────────────────────

  /** Before the window goes: every held request is let go of, undecided. */
  releaseAll(): void {
    this.server.releaseAll();
  }

  async shutdown(): Promise<void> {
    if (this.closing) return;
    this.closing = true;
    await this.server.close();
    // SZPShell ends the sessions it hosts.
    for (const session of this.registry.list()) if (session.terminalId && this.terminals.has(session.terminalId)) this.registry.gone(session.id, false);
    this.keepAwake(false);
    await this.registry.flush().catch((error: unknown) => console.error(error));
    await rm(this.headerFile, { force: true }).catch(() => undefined);
  }
}
