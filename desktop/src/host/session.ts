// One terminal: its pty, the headless copy of its screen, and what is known about it.
import { randomBytes } from "node:crypto";
import { existsSync, readFileSync } from "node:fs";
import path from "node:path";
import { SerializeAddon } from "@xterm/addon-serialize";
import { Terminal, type IMarker } from "@xterm/headless";
import type * as NodePty from "node-pty";
import type { SubmitResult, TerminalSnapshot } from "@szpshell/core/api";
import { PS_INSERT_CHORD, ZSH_PASTE_START, pasteKeys, planSubmit, sanitizePaste } from "@szpshell/core/shell/input";
import { launchPlan } from "@szpshell/core/shell/launch";
import { parseOsc } from "@szpshell/core/shell/marks";
import { familyOf } from "@szpshell/core/shell/paths";
import { sshIntegrationCommand } from "@szpshell/core/shell/ssh";
import { BlockTracker } from "@szpshell/core/shell/tracker";
import type { Block, TerminalInfo, TerminalMode } from "@szpshell/core/types";
import { gitBranch } from "../gitHead";
import type { CreateExtra, HostConfig } from "../hostProtocol";
import { MAC } from "../os";
import { InputPipe } from "./inputPipe";
import { InputQueue } from "./inputQueue";
import { endGroup } from "./endGroup";
import { OutputFlow } from "./output";
import type { Shell } from "./profiles";

export interface SessionOwner {
  config(): HostConfig;
  data(id: string, data: string): void;
  info(info: TerminalInfo): void;
}

export interface SessionOptions {
  id: string;
  shell: Shell;
  cwd: string;
  cols: number;
  rows: number;
  mode: TerminalMode;
  paneId: string | null;
  title: string;
  pty: typeof NodePty;
  extra?: CreateExtra;
}

interface BlockMarkers {
  line: IMarker | null;
  output: IMarker | null;
  end: IMarker | null;
}

const PIPE_TIMEOUT_MS = 3000;
/** A Ctrl+C is held until the shell says the command started, at most this long. */
const START_TIMEOUT_MS = 1500;
const START_SETTLE_MS = 80;
/** An Escape followed at once by text would be read as an Alt chord. */
const ESCAPE_APART_MS = 60;
/** Ctrl+G: at a Git Bash prompt it changes nothing, whether it arrives or is the key that is lost. */
const AFTER_RESIZE_AT_PROMPT = "\x07";
/** Sent ahead of a box submit when no spare key could be: the line is cleared by it anyway. */
const SPARE_BEFORE_SUBMIT = "\x05";
/**
 * ConPTY takes the new size and the keys by two different ways: the keys wait until the size has
 * surely arrived, then these two take the loss.
 */
const SPARE_KEYS_AFTER_MS = [40, 110];
const KEYS_AGAIN_AFTER_MS = 130;
/** When, after the last resize, a silent program under Git Bash is woken, and what silent means. */
const WAKE_AFTER_MS = [700, 1300, 1900, 2600, 3500, 5000];
const QUIET_MS = 500;
const NO_MARKS_MS = 8000;
const WSL_NO_MARKS_MS = 20000;

export class Session {
  private readonly nonce = randomBytes(16).toString("hex");
  private readonly pipe = new InputPipe();
  private readonly term: Terminal;
  private readonly serializer = new SerializeAddon();
  private readonly process: NodePty.IPty;
  private readonly tracker: BlockTracker;
  private readonly flow: OutputFlow;
  private readonly markers = new Map<string, BlockMarkers>();
  private promptMarker: IMarker | null = null;
  private readonly startTimer: ReturnType<typeof setTimeout>;
  private wakes: Array<ReturnType<typeof setTimeout>> = [];
  private lastOutput = 0;
  /** Everything the user sends to the program, in order. */
  private readonly input = new InputQueue();
  private spares: Array<ReturnType<typeof setTimeout>> = [];
  /** Git Bash was resized and has not been given a key at a prompt since. */
  private resized = false;
  /** No spare key could be sent after a resize: the next key may be the lost one. */
  private keyAtRisk = false;
  /** A line was handed to the shell and its command has not started yet. */
  private starting: ReturnType<typeof setTimeout> | null = null;
  /** From a Ctrl+C typed in that gap: every key waits behind it, in order. */
  private held: string[] = [];
  /** Lines still to type, one per prompt (cmd). */
  private lines: string[] = [];
  private submitting = false;
  private attaching: Array<{ reqId: string; reply: (reqId: string, snapshot: TerminalSnapshot | null) => void }> = [];
  private attachGeneration = 0;
  private gitBranch: string | null = null;
  private claudeSessionId: string | null;
  private branchRequest = 0;
  private title: string;
  private mode: TerminalMode;
  private notifications: boolean;
  private cols: number;
  private rows: number;
  private readonly startedAt = Date.now();
  private lastInfo = "";
  private infoDue = false;
  private disposed = false;
  private readonly exitedPromise: Promise<void>;

  constructor(
    private readonly options: SessionOptions,
    private readonly owner: SessionOwner,
  ) {
    const { shell, cols, rows } = options;
    const config = owner.config();
    this.cols = cols;
    this.rows = rows;
    this.title = options.title;
    this.claudeSessionId = options.extra?.claudeSessionId ?? null;
    this.mode = options.mode;
    this.notifications = config.notifications;
    const { kind, distro } = shell.profile;

    this.tracker = new BlockTracker({
      terminalId: options.id,
      kind,
      startCwd: options.cwd,
      paths: { ...(distro ? { distro } : {}), ...(shell.gitRoot ? { gitRoot: shell.gitRoot } : {}), temp: process.env.TEMP ?? "" },
    });

    const program = options.extra?.program;
    const ssh = options.extra?.ssh;
    const integration = !program && existsSync(config.integrationDir) && (!ssh || ssh.integration);
    const plan = program
      ? { file: program.file, args: program.args, env: program.env, cwd: options.cwd, integration: false }
      : ssh
        ? this.sshPlan(ssh, integration)
        : launchPlan({
          profile: shell.profile,
          executable: shell.executable,
          cwd: options.cwd,
          integrationDir: config.integrationDir,
          integration,
          nonce: this.nonce,
          pipeName: this.pipe.name,
          env: process.env,
          french: config.french === true,
        });
    if (!program && !ssh && plan.integration) Object.assign(plan.env, options.extra?.env);

    const build = Number((process.getSystemVersion?.() ?? "").split(".")[2]) || Number(process.env.SZP_WINDOWS_BUILD) || 21376;
    this.term = new Terminal({
      cols,
      rows,
      scrollback: config.scrollback,
      allowProposedApi: true,
      scrollOnEraseInDisplay: true,
      ...(MAC ? {} : { windowsPty: { backend: "conpty" as const, buildNumber: build } }),
    });
    this.term.loadAddon(this.serializer as unknown as Parameters<Terminal["loadAddon"]>[0]);

    try {
      this.process = options.pty.spawn(plan.file, plan.args, {
        name: "xterm-256color",
        cols,
        rows,
        cwd: plan.cwd ?? config.home,
        env: plan.env,
        ...(MAC ? {} : { useConptyDll: true }),
      } as NodePty.IWindowsPtyForkOptions);
    } catch (error) {
      this.pipe.close();
      this.term.dispose();
      throw error;
    }

    this.flow = new OutputFlow({
      send: (data) => owner.data(options.id, data),
      pause: () => this.process.pause(),
      resume: () => this.process.resume(),
    });
    this.watch();

    this.process.onData((data) => {
      this.lastOutput = Date.now();
      this.flow.push(data);
      this.term.write(data, () => this.flow.parsed(data.length));
    });
    // The headless terminal answers the programs' questions (the bundled ConPTY waits 3 s for one
    // at start). The window's terminal must not answer them a second time.
    this.term.onData((data) => this.toProcess(data));
    this.exitedPromise = new Promise((resolve) => {
      this.process.onExit(({ exitCode }) => {
        if (this.disposed) return resolve();
        // After the last output has been read, so that its marks count.
        this.term.write("", () => {
          this.flow.flush();
          this.lines = [];
          this.tracker.exited(exitCode, Date.now());
          this.changed();
          resolve();
        });
      });
    });

    this.startTimer = setTimeout(
      () => {
        this.tracker.noMarks();
        this.changed();
      },
      integration && plan.integration ? (kind === "wsl" ? WSL_NO_MARKS_MS : NO_MARKS_MS) : 0,
    );
    void this.readBranch();
  }

  /** With integration, a terminal is asked for and bash gets our script for this connection only. */
  private sshPlan(ssh: NonNullable<CreateExtra["ssh"]>, integration: boolean) {
    const args = integration
      ? [...ssh.args, sshIntegrationCommand(readFileSync(path.join(this.owner.config().integrationDir, "szp.bash"), "utf8"), this.nonce)]
      : [...ssh.args];
    return { file: ssh.file, args, env: ssh.env, cwd: this.options.cwd, integration };
  }

  /** The shell's process and all those attached to its console. */
  async processes(): Promise<{ pid: number; attached: number[] } | null> {
    if (this.tracker.state === "exited" || this.disposed) return null;
    // node-pty's own way of listing a console (a short helper process). Without it, only the
    // children found by their parent are ended.
    const agent = (this.process as unknown as { _agent?: { _getConsoleProcessList?: () => Promise<number[]> } })._agent;
    const attached = await Promise.resolve(agent?._getConsoleProcessList?.()).catch(() => undefined);
    return { pid: this.process.pid, attached: Array.isArray(attached) ? attached : [] };
  }

  private toProcess(data: string): void {
    if (this.tracker.state === "exited" || this.disposed) return;
    try {
      this.process.write(data);
    } catch {
      /* the program is ending */
    }
  }

  private watch(): void {
    const { term } = this;
    for (const code of ["133", "7717"] as const) {
      term.parser.registerOscHandler(Number(code), (body) => {
        const parsed = parseOsc(code, body, this.nonce);
        if (parsed.kind === "mark") this.mark(parsed.mark);
        return true;
      });
    }
    // Colour questions (OSC 10 and 11): a headless terminal has no theme of its own.
    for (const code of [10, 11]) {
      term.parser.registerOscHandler(code, (body) => {
        if (body !== "?") return true;
        const config = this.owner.config();
        const hex = code === 10 ? config.foreground : config.background;
        const rgb = [1, 3, 5].map((i) => hex.slice(i, i + 2).repeat(2)).join("/");
        this.toProcess(`\x1b]${code};rgb:${rgb}\x1b\\`);
        return true;
      });
    }
    for (const final of ["h", "l"] as const) {
      term.parser.registerCsiHandler({ prefix: "?", final }, (params) => {
        if (params.includes(2004)) {
          this.tracker.bracketedPaste = final === "h";
          this.changed();
        }
        return false;
      });
    }
    term.buffer.onBufferChange((buffer) => {
      this.tracker.altScreen(buffer.type === "alternate");
      this.changed();
    });
  }

  private cursorLine(): number {
    const buffer = this.term.buffer.normal;
    return buffer.baseY + buffer.cursorY;
  }

  /**
   * Before the command starts, a Ctrl+C is only a key in the input queue: the shell's line editor
   * cancels the line with it, or it is read by nobody once the program runs. Only PowerShell and
   * bash say when a command starts.
   */
  private awaitStart(): void {
    const family = familyOf(this.options.shell.profile.kind);
    if (family === "cmd" || !family || this.tracker.integration !== "full") return;
    if (this.starting) clearTimeout(this.starting);
    this.starting = setTimeout(() => this.started(), START_TIMEOUT_MS);
  }

  /** The command is running (or never will): what was held goes through. */
  private started(): void {
    if (!this.starting) return;
    clearTimeout(this.starting);
    this.starting = null;
    const held = this.held.splice(0);
    // Older than whatever is queued: they go in front of it.
    if (held.length > 0) this.input.first(() => held.forEach((data) => this.writeNow(data)));
  }

  private mark(mark: Parameters<BlockTracker["apply"]>[0]): void {
    let taken = true;
    this.track(() => (taken = this.tracker.apply(mark, this.cursorLine(), Date.now())));
    // A redrawn prompt: nothing waiting for the next one may go yet.
    if (!taken) return;
    if (mark.type === "prompt-end") this.promptMarker = this.term.registerMarker(0) ?? null;
    // A moment later than the mark: the shell prints it just before it starts the program.
    if (mark.type === "output-start" && this.starting) setTimeout(() => this.started(), START_SETTLE_MS);
    else if (mark.type === "prompt-end") this.started();
    if (mark.type === "prompt-end") {
      // Resized while a command ran: the first key at this prompt would be the lost one.
      this.takeLostKey();
      void this.readBranch();
      if (this.lines.length > 0) queueMicrotask(() => this.nextLine());
    } else if (mark.type === "cwd") void this.readBranch();
  }

  /** Runs a tracker change and pins the blocks it opens or closes to the buffer. */
  private track(change: () => void): void {
    const open = this.tracker.openBlock;
    change();
    const now = this.tracker.openBlock;
    if (now && now !== open) {
      const below = this.tracker.lateOutput && this.promptMarker ? this.promptMarker.line + 1 - this.cursorLine() : 0;
      this.markers.set(now.id, { line: this.promptMarker, output: this.term.registerMarker(Math.min(0, below)) ?? null, end: null });
    }
    if (open && open !== now && open.state !== "running") {
      // A line typed and entered at once had not been echoed yet at Enter: it has now.
      if (!open.command) {
        open.command = this.promptText();
        if (open.command) this.tracker.lastCommand = open.command;
      }
      const held = this.markers.get(open.id);
      if (held) held.end = this.term.registerMarker(0) ?? null;
    }
    this.changed();
  }

  /** Blocks with their present lines. Those scrolled out or cleared are forgotten. */
  private blocks(): Block[] {
    const kept: Block[] = [];
    for (const block of this.tracker.blocks) {
      const held = this.markers.get(block.id);
      if (!held) continue;
      if (held.end && held.end.line < 0) {
        this.markers.delete(block.id);
        continue;
      }
      // A submit of a shell without output marks starts one line below the prompt.
      const marked = held.output && held.output.line >= 0 ? held.output.line : null;
      const line = held.line && held.line.line >= 0 ? held.line.line : 0;
      const outputLine = marked === null ? line + 1 : marked > line ? marked : line + 1;
      kept.push({ ...block, line, outputLine, endLine: held.end ? held.end.line : null });
    }
    this.tracker.blocks = this.tracker.blocks.filter((block) => this.markers.has(block.id));
    return kept;
  }

  /** What is written after the prompt (to name a cmd command typed directly). */
  private promptText(): string {
    const marker = this.promptMarker;
    if (!marker || marker.line < 0) return "";
    const buffer = this.term.buffer.normal;
    const prompt = buffer.getLine(marker.line)?.translateToString(true) ?? "";
    // The mark sits just after the prompt: everything after its last ">" or "$" is the command.
    const start = /^.*?[>$#] ?/.exec(prompt)?.[0].length ?? 0;
    let text = prompt.slice(start);
    for (let i = marker.line + 1; buffer.getLine(i)?.isWrapped; i++) text += buffer.getLine(i)?.translateToString(true) ?? "";
    return text.trim();
  }

  private async readBranch(): Promise<void> {
    const request = ++this.branchRequest;
    const cwd = this.tracker.cwd;
    const branch = cwd ? await gitBranch(cwd) : null;
    if (request !== this.branchRequest || branch === this.gitBranch) return;
    this.gitBranch = branch;
    this.changed();
  }

  info(): TerminalInfo {
    const { shell, id, paneId } = this.options;
    const t = this.tracker;
    return {
      id,
      kind: shell.profile.kind,
      profileId: shell.profile.id,
      title: this.title,
      cwd: t.cwd,
      shellCwd: t.shellCwd,
      gitBranch: this.gitBranch,
      mode: this.mode,
      state: t.state,
      integration: t.integration,
      exactInput: t.exactInput,
      bracketedPaste: t.bracketedPaste,
      cols: this.cols,
      rows: this.rows,
      startedAt: this.startedAt,
      runningSince: t.runningSince,
      lastCommand: t.lastCommand,
      exitCode: t.exitCode,
      claudeSessionId: this.claudeSessionId,
      paneId,
      notifications: this.notifications,
    };
  }

  /** Sends the info once per turn of the event loop, and only when it differs. */
  private changed(): void {
    if (this.infoDue || this.disposed) return;
    this.infoDue = true;
    setImmediate(() => {
      this.infoDue = false;
      if (this.disposed) return;
      const info = this.info();
      const text = JSON.stringify(info);
      if (text === this.lastInfo) return;
      this.lastInfo = text;
      this.owner.info(info);
    });
  }

  get busy(): boolean {
    return this.tracker.state === "running" || this.tracker.state === "fullscreen";
  }

  attach(reqId: string, reply: (reqId: string, snapshot: TerminalSnapshot | null) => void): void {
    this.attaching.push({ reqId, reply });
    if (this.attaching.length > 1) return;
    const generation = this.attachGeneration;
    this.flow.hold();
    // The callback runs once everything received so far is on the headless screen, and before
    // anything received later: the snapshot and the following data fit exactly.
    this.term.write("", () => {
      if (generation !== this.attachGeneration || this.disposed) return;
      const snapshot: TerminalSnapshot = { info: this.info(), screen: this.serializer.serialize(), blocks: this.blocks(), nonce: this.nonce };
      for (const waiting of this.attaching.splice(0)) waiting.reply(waiting.reqId, snapshot);
      this.flow.attach();
    });
  }

  detach(): void {
    this.attachGeneration++;
    this.attaching = [];
    this.flow.detach();
  }

  ack(chars: number): void {
    this.flow.ack(chars);
  }

  write(data: string): void {
    // Output a window has not drawn yet must not keep a Ctrl+C from the program.
    if (data.includes("\x03")) this.flow.release();
    this.input.push(() => this.writeNow(data));
  }

  private writeNow(data: string): void {
    if (this.disposed) return;
    if (data.includes("\x03")) this.lines = [];
    const state = this.tracker.state;
    if (this.starting && (this.held.length > 0 || data.includes("\x03"))) {
      this.held.push(data);
      return;
    }
    // A key wakes stalled output by itself; resizing again would only put the next one at risk.
    for (const timer of this.wakes.splice(0)) clearTimeout(timer);
    this.keyAtRisk = false;
    this.track(() => this.tracker.typed(data, Date.now(), () => this.promptText()));
    this.toProcess(data);
    if (state === "prompt" && this.tracker.state === "running") this.awaitStart();
    if (state === "starting") this.changed();
  }

  paste(text: string): void {
    this.input.push(() => this.pasteNow(text));
  }

  private pasteNow(text: string): void {
    const state = this.tracker.state;
    if (state === "exited" || this.disposed) return;
    const atPrompt = state === "prompt";
    const family = familyOf(this.options.shell.profile.kind);
    this.keyAtRisk = false;
    // PSReadLine takes the text as one piece: several lines are inserted without running.
    if (atPrompt && family === "powershell" && this.tracker.exactInput && !this.tracker.bracketedPaste) {
      const clean = sanitizePaste(text);
      if (!clean || this.pipe.busy) return;
      void this.pipe.offer(clean, PIPE_TIMEOUT_MS);
      this.toProcess(PS_INSERT_CHORD);
    } else {
      this.toProcess(pasteKeys(text, { bracketedPaste: this.tracker.bracketedPaste, atPrompt }));
    }
    this.tracker.inserted();
  }

  submit(text: string): Promise<SubmitResult> {
    return new Promise((resolve, reject) => {
      // The queue waits until the keys are written, not until the shell has answered.
      this.input.push(() => new Promise<void>((written) => void this.submitNow(text, written).then(resolve, reject).finally(written)));
    });
  }

  private async submitNow(text: string, written: () => void): Promise<SubmitResult> {
    const t = this.tracker;
    if (t.state === "exited" || this.disposed) return { ok: false, reason: "exited" };
    const family = familyOf(this.options.shell.profile.kind);
    const refused: SubmitResult = { ok: false, reason: "not-at-prompt" };
    if (t.state !== "prompt" || this.submitting || this.lines.length > 0 || this.pipe.busy || !family) return refused;
    const { kind } = this.options.shell.profile;
    const plan = planSubmit(text, {
      family,
      box: t.exactInput,
      bracketedPaste: t.bracketedPaste,
      dirty: t.dirty,
      ...(kind === "zsh" ? { pasteStart: ZSH_PASTE_START } : {}),
      // macOS ships bash 3.2, whose readline knows no bracketed paste.
      ...(kind === "bash" ? { quotedInsert: true } : {}),
    });
    if (!plan || t.integration === "none") return refused;
    const sent = sanitizePaste(text).replace(/\n+$/, "");
    this.submitting = true;
    try {
      if (this.keyAtRisk) {
        this.keyAtRisk = false;
        this.toProcess(SPARE_BEFORE_SUBMIT);
      }
      if (plan.method === "pipe") {
        this.track(() => t.submitted(sent, Date.now()));
        this.awaitStart();
        const read = this.pipe.offer(plan.text, PIPE_TIMEOUT_MS);
        this.toProcess(plan.keys);
        written();
        if (!(await read)) {
          this.track(() => t.cancelSubmit());
          this.started();
          return refused;
        }
      } else if (plan.method === "paste") {
        this.track(() => t.submitted(sent, Date.now()));
        this.awaitStart();
        this.toProcess(plan.keys);
      } else {
        if (plan.before) {
          this.toProcess(plan.before);
          await new Promise((resolve) => setTimeout(resolve, ESCAPE_APART_MS));
          if (this.tracker.state !== "prompt") return refused;
        }
        const [line = "", ...rest] = plan.lines;
        this.lines = rest;
        this.track(() => t.submitted(family === "cmd" ? line : sent, Date.now()));
        this.awaitStart();
        this.toProcess(`${line}\r`);
      }
      return { ok: true, method: plan.method };
    } finally {
      this.submitting = false;
    }
  }

  private nextLine(): void {
    this.input.push(() => {
      if (this.tracker.state !== "prompt") return;
      const line = this.lines.shift();
      if (line === undefined) return;
      this.track(() => this.tracker.submitted(line, Date.now()));
      // Keys typed while the previous line ran must not join this one.
      this.toProcess("\x1b");
      return new Promise<void>((resolve) =>
        setTimeout(() => {
          this.toProcess(`${line}\r`);
          resolve();
        }, ESCAPE_APART_MS),
      );
    });
  }

  resize(cols: number, rows: number): void {
    if (cols === this.cols && rows === this.rows) return;
    this.cols = cols;
    this.rows = rows;
    this.term.resize(cols, rows);
    if (this.tracker.state !== "exited") {
      try {
        this.process.resize(cols, rows);
      } catch {
        /* the program ended meanwhile */
      }
      this.wakeGitBash();
    }
    this.changed();
  }

  /**
   * Git Bash (its MSYS layer on ConPTY) has two faults after a resize, both seen without SZPShell:
   * the first key typed can be lost, and a running program's output can stop until something else
   * happens in the console. At the prompt, the user's input waits while a harmless key or two take
   * the loss. While a program runs nothing may be typed to it: if it falls silent, the size is set
   * again, which wakes it.
   */
  private wakeGitBash(): void {
    for (const timer of this.wakes.splice(0)) clearTimeout(timer);
    if (this.options.shell.profile.kind !== "gitbash") return;
    this.resized = true;
    if (this.tracker.state === "prompt") return this.takeLostKey();
    this.wakes = WAKE_AFTER_MS.map((ms) =>
      setTimeout(() => {
        if (this.disposed || this.tracker.state !== "running" || Date.now() - this.lastOutput < QUIET_MS) return;
        try {
          this.process.resize(this.cols, this.rows + 1);
        } catch {
          return;
        }
        // Apart, or the two sizes reach the console as no change at all.
        this.wakes.push(
          setTimeout(() => {
            if (this.disposed || this.tracker.state === "exited") return;
            try {
              this.process.resize(this.cols, this.rows);
            } catch {
              /* the program ended meanwhile */
            }
          }, 30),
        );
      }, ms),
    );
  }

  /**
   * The spare key is Ctrl+G, which in an incremental history search would abandon the search. bash
   * does not say it is searching, so none is sent once the user has typed anything at this prompt
   * (`dirty`, which Ctrl+R sets like any key). Accepted: there, the first key typed after a resize
   * can still be lost. A box submit is safe: it puts a harmless key of its own in front.
   */
  private takeLostKey(): void {
    if (!this.resized) return;
    this.resized = false;
    this.input.hold();
    for (const timer of this.spares.splice(0)) clearTimeout(timer);
    this.spares = SPARE_KEYS_AFTER_MS.map((ms) =>
      setTimeout(() => {
        if (this.tracker.dirty) this.keyAtRisk = true;
        else this.toProcess(AFTER_RESIZE_AT_PROMPT);
      }, ms),
    );
    this.spares.push(setTimeout(() => this.input.release(), KEYS_AGAIN_AFTER_MS));
  }

  /** The window emptied its terminal: the host's copy must not bring the old lines back. */
  clear(): void {
    // After everything received so far, as in the window.
    this.term.write("", () => {
      if (this.disposed || this.tracker.state === "fullscreen") return;
      // Clearing drops every marker: finished blocks are gone with their lines.
      this.term.clear();
      this.markers.clear();
      this.promptMarker = this.tracker.state === "prompt" ? (this.term.registerMarker(0) ?? null) : null;
      const open = this.tracker.openBlock;
      if (open) this.markers.set(open.id, { line: this.term.registerMarker(0) ?? null, output: this.term.registerMarker(0) ?? null, end: null });
      this.tracker.blocks = open ? [open] : [];
      this.changed();
    });
  }

  setClaudeSession(sessionId: string | null): void {
    this.claudeSessionId = sessionId;
    this.changed();
  }

  setMode(mode: TerminalMode): void {
    this.mode = mode;
    this.changed();
  }

  setNotifications(on: boolean): void {
    this.notifications = on;
    this.changed();
  }

  rename(title: string): void {
    this.title = title;
    this.changed();
  }

  /** Ends the program and frees everything. */
  dispose(): Promise<void> {
    if (this.disposed) return Promise.resolve();
    const running = this.tracker.state !== "exited";
    this.disposed = true;
    for (const waiting of this.attaching.splice(0)) waiting.reply(waiting.reqId, null);
    clearTimeout(this.startTimer);
    if (this.starting) clearTimeout(this.starting);
    this.starting = null;
    this.held = [];
    for (const timer of [...this.wakes.splice(0), ...this.spares.splice(0)]) clearTimeout(timer);
    // Whatever still waits is answered (nothing is written once disposed).
    this.input.release();
    this.flow.detach();
    this.pipe.close();
    this.markers.clear();
    // macOS: the whole group the terminal's program leads, not that one process only.
    const group = running && MAC ? endGroup(this.process.pid) : null;
    if (running) {
      try {
        this.process.resume();
        this.process.kill();
      } catch {
        /* already gone */
      }
    }
    this.term.dispose();
    const ended = running ? Promise.race([this.exitedPromise, new Promise<void>((r) => setTimeout(r, 1000))]) : Promise.resolve();
    // The host may exit right after: the forced end of the group is waited for.
    return group ? Promise.all([ended, group]).then(() => undefined) : ended;
  }
}
