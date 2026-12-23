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
import type { ClaudeEvent, ClaudeGitFacts, ClaudeLimits, ClaudeSession, ClaudeState, NewSessionOptions, NightCheck, NightSummary, PastSession, Settings, TerminalInfo, Timed } from "@szpshell/core/types";
import type { Home } from "../home";
import type { CreateExtra } from "../hostProtocol";
import { MAC } from "../os";
import { Storage } from "../storage";
import { AwakeGuard } from "./awake";
import { emptyFolderIn, Git } from "./git";
import { nightChecks, reportFiles } from "./night";
import { PastSessions } from "./past";
import { findClaude, findGit, findGitBash } from "./programs";
import { Registry, type SessionRecord } from "./registry";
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
  setClaudeSession(terminalId: string, sessionId: string | null): void;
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
const ENTER_AFTER_MS = 60;
/** A night session in one of these is not over: the computer stays awake. */
const AWAKE_STATES: ClaudeState[] = ["starting", "working", "needs-you", "waiting-limit"];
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
  /** When the window last sent keys to a terminal. */
  private readonly keys = new Map<string, number>();
  /** Sessions whose program has said it started: past its own trust and login screens. */
  private readonly begun = new Set<string>();
  /** The Claude Code session shown in each terminal. */
  private readonly shown = new Map<string, string>();
  private version: { installed: boolean; version: string | null } | null = null;
  private readonly awake: AwakeGuard;
  /** Sessions whose program ended, not yet marked so: their SessionEnd may be on its way. */
  private readonly leaving = new Map<string, ReturnType<typeof setTimeout>>();
  private closing = false;

  constructor(private readonly deps: BridgeDeps) {
    this.folder = path.join(deps.userData, "bridge");
    this.headerFile = path.join(this.folder, "hdr.txt");
    this.events = new EventStore(path.join(deps.userData, "claude-events"));
    this.git_ = new Git(() => findGit(process.env), emptyFolderIn(deps.userData));
    this.past_ = new PastSessions(deps.home.claude);
    this.awake = new AwakeGuard(deps.power, test() ? 500 : 120_000);
    this.server = new BridgeServer(this.token, {
      hook: (message, terminal, requestId) => {
        if (message.hook_event_name === "SessionStart" && typeof message.session_id === "string") {
          this.begun.add(message.session_id);
          if (message.source !== "compact") this.startedAgain(message.session_id);
        }
        this.registry.hook(message, this.known(terminal), requestId, terminal);
      },
      statusLine: (message, terminal) => this.statusLine(message, terminal),
      abandoned: (requestId) => this.registry.lose(requestId),
    });
    this.registry = new Registry(this.events, new Storage(this.events.folder), {
      session: (session) => {
        this.show(session);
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
    void this.git_.start(session.folder).then((start) => this.registry.setStart(session.id, start));
  }

  /**
   * A session is resumed while the end of its earlier life is still waiting: that end is recorded
   * now, before the new start, and never afterwards.
   */
  private startedAgain(sessionId: string): void {
    const timer = this.leaving.get(sessionId);
    if (!timer) return;
    clearTimeout(timer);
    this.leaving.delete(sessionId);
    this.registry.gone(sessionId, false);
  }

  /** A terminal knows which session is in it; a shell forgets it when that session is over. */
  private show(session: ClaudeSession): void {
    const id = session.terminalId;
    const terminal = id ? this.terminals.get(id) : undefined;
    if (!id || !terminal) return;
    const over = session.state.value === "ended" || (session.state.value === "error" && terminal.state === "prompt");
    if (over) this.unshow(id, session.id);
    else if (this.shown.get(id) !== session.id) {
      this.shown.set(id, session.id);
      this.deps.setClaudeSession(id, session.id);
    }
  }

  /** In a shell the pane is a shell again (paste works as usual); a `claude` terminal keeps its own. */
  private unshow(terminalId: string, sessionId?: string): void {
    const current = this.shown.get(terminalId);
    if (current === undefined || (sessionId !== undefined && current !== sessionId) || this.terminals.get(terminalId)?.kind === "claude") return;
    this.shown.delete(terminalId);
    this.deps.setClaudeSession(terminalId, null);
  }

  /** Keys from the window: a dialog in that terminal may have been answered with them. */
  keysTyped(terminalId: string, data: string): void {
    // Focus and mouse reports are sent by the terminal itself, not typed.
    if (data.replace(/\x1b\[[IO]|\x1b\[<\d+;\d+;\d+[Mm]|\x1b\[M[\s\S]{3}/g, "")) this.keys.set(terminalId, Date.now());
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
    // At once: the next keys are the shell's.
    if (shell) this.unshow(info.id);
    const ids = this.sessionsIn(info.id).map((s) => s.id);
    if (ids.length === 0) return;
    // SessionEnd may still be on its way.
    for (const id of ids) {
      clearTimeout(this.leaving.get(id));
      this.leaving.set(
        id,
        setTimeout(() => {
          this.leaving.delete(id);
          const session = this.registry.get(id)?.tracked.session;
          // Resumed in another terminal meanwhile: this one's end says nothing about it.
          if (this.closing || session?.terminalId !== info.id) return;
          this.begun.delete(id);
          this.registry.gone(id, info.exitCode !== null && info.exitCode !== 0 && session.state.value !== "done");
        }, claude ? 1500 : 3000),
      );
    }
  }

  terminalClosed(id: string): void {
    this.terminals.delete(id);
    this.shown.delete(id);
    if (!this.closing) for (const session of this.sessionsIn(id)) this.registry.gone(session.id, false);
  }

  /** The terminal host died, and every terminal with it. */
  hostGone(): void {
    for (const id of [...this.terminals.keys()]) {
      for (const session of this.sessionsIn(id)) this.registry.gone(session.id, session.state.value !== "done");
    }
    this.terminals.clear();
    this.watchAwake();
  }

  private async writeSettings(name: string, terminalId: string): Promise<string> {
    const file = path.join(this.folder, `settings-${name}.json`);
    const shell = MAC || findGitBash(process.env) ? "bash" : "powershell";
    const curl = MAC ? { curl: "/usr/bin/curl" } : {};
    await writeFile(file, JSON.stringify(buildClaudeSettings({ port: this.port, headerFile: this.headerFile, shell, terminal: terminalId, ...curl }), null, 1));
    return file;
  }

  /** What a new shell terminal needs so that `claude` typed in it is connected too. */
  async prepareShell(profileId: string): Promise<CreateExtra> {
    const { claudeBridge } = this.deps.settings();
    if (!this.port || !claudeBridge.enabled || !claudeBridge.wrapTypedClaude || !(MAC ? ["zsh", "bash"] : ["powershell", "pwsh", "gitbash"]).includes(profileId)) return {};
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
    const start = await this.git_.start(options.folder);

    // What a failed start has to put back.
    const before = {
      record: this.registry.get(sessionId),
      outside: this.outside.get(sessionId),
      leaving: this.leaving.has(sessionId),
      begun: this.begun.has(sessionId),
      worked: this.awake.hasWorked,
    };
    this.terminals.set(terminalId, { kind: "claude", state: "starting", bracketedPaste: false });
    this.outside.delete(sessionId);
    // A resumed session: nothing left over from its earlier life may end or unlock this one.
    clearTimeout(this.leaving.get(sessionId));
    this.leaving.delete(sessionId);
    this.begun.delete(sessionId);
    this.registry.register(
      sessionId,
      options.folder,
      { terminalId, night: options.night === true, name: options.name?.trim() || null, source: connected ? "connected" : "limited" },
      start,
    );
    let info: TerminalInfo;
    try {
      info = await this.deps.createTerminal(
        { profileId: "claude", cwd: options.folder, cols, rows, paneId, title: options.name?.trim().slice(0, 200) || "Claude Code" },
        { id: terminalId, claudeSessionId: sessionId, program: { file: program.file, args: [...program.args, ...args], env: cleanEnv(process.env) } },
      );
    } catch (error) {
      this.startFailed(sessionId, terminalId, before, error);
      throw error;
    }
    const remembered = Object.entries({ ...this.deps.settings().claudeDefaults, [options.folder]: { model: options.model, effort: options.effort, mode: options.mode } }).slice(-500);
    await this.deps.saveSettings({ claudeDefaults: Object.fromEntries(remembered) }).catch((error: unknown) => console.error(error));
    return info;
  }

  /**
   * The window already shows the card and has no message for taking one away: an earlier card is put
   * back as it was, a new one is shown as ended.
   */
  private startFailed(
    sessionId: string,
    terminalId: string,
    before: { record: SessionRecord | null; outside: ClaudeSession | undefined; leaving: boolean; begun: boolean; worked: boolean },
    error: unknown,
  ): void {
    this.terminals.delete(terminalId);
    this.shown.delete(terminalId);
    if (before.begun) this.begun.add(sessionId);
    if (before.outside) this.outside.set(sessionId, before.outside);
    if (before.record) {
      this.registry.restore(before.record);
      // Its program had ended and was about to be recorded so.
      if (before.leaving) this.registry.gone(sessionId, false);
    } else if (before.outside) {
      this.registry.forget(sessionId);
      this.deps.emit.session(before.outside);
    } else this.registry.fail(sessionId, error instanceof Error ? error.message : String(error));
    if (!this.closing) this.awake.retract(this.nightSessions() > 0, before.worked);
  }

  // ── Status line ───────────────────────────────────────────────────────────

  private async statusLine(message: Message, terminal: string | null): Promise<string> {
    const id = this.registry.statusLine(message, this.known(terminal));
    if (id === null) return "";
    // The user's own status line keeps being shown: SZPShell runs it in place of Claude Code.
    const own = (await this.past_.userSettings())?.statusLine as { command?: unknown } | undefined;
    if (typeof own?.command !== "string" || own.command === "") return "";
    const bash = MAC ? "/bin/sh" : findGitBash(process.env);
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
    const record = this.registry.get(sessionId);
    const changes = session ? await this.git_.changes(session.folder, record?.startHead ?? null, record?.startDirty) : null;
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
    const session = this.registry.get(sessionId)?.tracked.session;
    const request = session?.pending.find((p) => p.id === requestId);
    // False once the request is closed or its hook is gone: nothing is then recorded.
    if (!session || !request?.answerable || !this.server.answer(requestId, answer)) return false;
    const typed = session.terminalId ? (this.keys.get(session.terminalId) ?? 0) : 0;
    this.registry.answered(sessionId, requestId, answer.behavior === "allow", typed >= request.askedAt);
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

  /**
   * A dialog answers to Enter, so a prompt is only sent when the program has started, has finished
   * its turn and asks nothing. Never while it starts (its trust or login screen), works or waits.
   * Checked again before Enter, which is a write of its own. What remains: a dialog the program
   * opens by itself after its turn, of which no hook tells.
   */
  private promptable(sessionId: string) {
    const live = this.liveTerminal(sessionId);
    // Without hooks SZPShell cannot know whether a dialog is open.
    if (!live || live.session.source !== "connected" || !this.begun.has(sessionId)) return null;
    return live.session.state.value === "done" && live.session.pending.length === 0 ? live : null;
  }

  async sendPrompt(sessionId: string, text: string): Promise<boolean> {
    const live = this.promptable(sessionId);
    const clean = sanitizePaste(text).replace(/\n+$/, "");
    if (!live || !clean.trim()) return false;
    const pasted = live.terminal.bracketedPaste ? `\x1b[200~${clean.replace(/\n/g, "\r")}\x1b[201~` : clean.replace(/\n+/g, " ");
    this.deps.write(live.id, pasted);
    // Apart, so that the program does not take Enter for a part of the paste.
    await new Promise((resolve) => setTimeout(resolve, ENTER_AFTER_MS));
    // False leaves the text in the program's input, for the user to look at.
    if (!this.promptable(sessionId)) return false;
    this.deps.write(live.id, "\r");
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
      keptAwake: () => this.awake.held,
      gitPending: (f) => this.git_.pending(f),
      userSettings: () => this.past_.userSettings(),
      claudeJson: this.deps.home.claudeJson,
    });
  }

  keepAwake(on: boolean): boolean {
    return this.awake.ask(on);
  }

  /** A night session hosted here keeps the computer awake by itself, window or not. */
  private watchAwake(): void {
    if (!this.closing) this.awake.update(this.nightSessions() > 0);
  }

  /** Night sessions that closing the window would stop. */
  nightSessions(): number {
    return this.registry
      .list()
      .filter((s) => s.night && s.terminalId !== null && this.terminals.has(s.terminalId) && AWAKE_STATES.includes(s.state.value)).length;
  }

  async summary(sessionId: string): Promise<NightSummary | null> {
    const record = this.registry.get(sessionId);
    if (!record) return null;
    const session = record.tracked.session;
    const [events, changes, reports] = await Promise.all([
      this.events.read(sessionId, session.startedAt),
      this.git_.changes(session.folder, record.startHead, record.startDirty),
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
    for (const timer of this.leaving.values()) clearTimeout(timer);
    this.leaving.clear();
    this.awake.dispose();
    await this.registry.flush().catch((error: unknown) => console.error(error));
    await rm(this.headerFile, { force: true }).catch(() => undefined);
  }
}
