// From marks, modes and keys to what a terminal is doing, and its blocks. The host runs one per
// terminal; the window runs one too, restored from the snapshot. When in doubt the answer is
// "running": keys then go straight to the program.
import type { Block, BlockState, IntegrationLevel, Mark, TerminalKind, TerminalState } from "../types";
import { familyOf, toWindowsPath, type PathContext } from "./paths";

export interface TrackerOptions {
  terminalId: string;
  kind: TerminalKind;
  paths?: Omit<PathContext, "kind">;
  startCwd?: string | null;
}

/** What a snapshot knows, to continue tracking in a fresh window. */
export interface TrackerRestore {
  state: TerminalState;
  integration: IntegrationLevel;
  exactInput: boolean;
  bracketedPaste: boolean;
  cwd: string | null;
  shellCwd: string | null;
  lastCommand: string | null;
  exitCode: number | null;
  runningSince: number | null;
  blocks: Block[];
}

const MAX_BLOCKS = 1000;
/** A command that ends this soon after Ctrl+C was stopped by it. */
const INTERRUPT_MS = 3000;
/** Ctrl+C as an exit code: bash, and Windows' STATUS_CONTROL_C_EXIT. */
const INTERRUPT_CODES = new Set([130, -1073741510, 3221225786]);
/** Focus and mouse reports are sent by the terminal, not typed. */
const REPORTS = /\x1b\[[IO]|\x1b\[<\d+;\d+;\d+[Mm]|\x1b\[M[\s\S]{3}/g;

export class BlockTracker {
  state: TerminalState = "starting";
  integration: IntegrationLevel = "none";
  blocks: Block[] = [];
  cwd: string | null;
  shellCwd: string | null = null;
  lastCommand: string | null = null;
  exitCode: number | null = null;
  runningSince: number | null = null;
  bracketedPaste = false;
  /** The open block was announced after its output: that output began under the command line. */
  lateOutput = false;
  /** Keys were typed at the current prompt. Kept when the shell only draws that prompt again. */
  dirty = false;
  private box = false;
  private open: Block | null = null;
  private beforeFullscreen: TerminalState = "running";
  private promptLine = 0;
  private reported: string | null = null;
  private sent: string | null = null;
  /** The shell did something with the last box text: the next prompt is a new one. */
  private answered = false;
  private interruptedAt = Number.NEGATIVE_INFINITY;
  private sequence = 0;
  private sawMark = false;
  /** Output started and no prompt mark came since. */
  private unprompted = false;
  /** A line was entered since that output started. */
  private enteredSince = false;
  /** The shell's prompt marks stopped: the terminal stays plain until one comes back. */
  private lost = false;

  constructor(private readonly options: TrackerOptions) {
    this.cwd = options.startCwd ?? null;
  }

  static restore(options: TrackerOptions, from: TrackerRestore): BlockTracker {
    const tracker = new BlockTracker(options);
    Object.assign(tracker, {
      state: from.state,
      integration: from.integration,
      bracketedPaste: from.bracketedPaste,
      cwd: from.cwd,
      shellCwd: from.shellCwd,
      lastCommand: from.lastCommand,
      exitCode: from.exitCode,
      runningSince: from.runningSince,
      blocks: from.blocks.map((b) => ({ ...b })),
    });
    tracker.box = from.exactInput;
    tracker.sawMark = from.integration !== "none";
    tracker.open = tracker.blocks.find((b) => b.state === "running") ?? null;
    tracker.sequence = tracker.blocks.length;
    tracker.promptLine = tracker.blocks.at(-1)?.endLine ?? 0;
    return tracker;
  }

  /** True when the box text can be handed over exactly. */
  get exactInput(): boolean {
    if (this.integration === "none") return false;
    // zsh says so itself once its exact-input widget is bound (see szp.zsh).
    return familyOf(this.options.kind) === "powershell" || this.options.kind === "zsh" ? this.box : true;
  }

  /** cmd, or PowerShell without PSReadLine: nothing marks where output starts. */
  private get marksOutput(): boolean {
    return this.options.kind !== "cmd" && this.integration === "full";
  }

  get openBlock(): Block | null {
    return this.open;
  }

  /**
   * `line` is the absolute buffer line of the cursor when the mark arrived. False when the mark was
   * set aside: a redrawn prompt, which the caller must not take for a new one either.
   */
  apply(mark: Mark, line: number, now: number): boolean {
    this.seen(mark);
    // readline prints the prompt again, marks and all, while it takes a text in (seen in WSL, and
    // after a resize). A new prompt comes after a command end or a folder from the prompt hook, or
    // at least an output start: without one, the box text is still on its way and must be kept.
    if (mark.type === "prompt-end" && !this.answered && this.sent?.trim()) return false;
    if (mark.type === "output-start" || mark.type === "command-end" || mark.type === "cwd") this.answered = true;
    switch (mark.type) {
      case "prompt-start":
        if (this.open) this.close(null, line, now);
        break;
      case "prompt-end":
        this.unprompted = this.enteredSince = this.lost = false;
        if (this.state !== "prompt") this.dirty = false;
        this.state = "prompt";
        this.promptLine = line;
        this.runningSince = null;
        this.reported = this.sent = null;
        break;
      case "output-start":
        this.lateOutput = mark.late === true;
        this.outputStart(mark.late ? this.promptLine + 1 : line, now);
        break;
      case "command-end":
        if (this.open) this.close(mark.exitCode, line, now);
        break;
      case "cwd":
        this.folder(mark.path);
        break;
      case "command-text":
        this.reported = mark.text;
        break;
      case "capability":
        if (mark.name === "box") this.box = true;
        break;
    }
    return true;
  }

  private seen(mark: Mark): void {
    this.sawMark = true;
    if (this.lost) return;
    if (this.options.kind === "cmd") this.integration = "basic";
    else if (familyOf(this.options.kind) === "bash") this.integration = "full";
    else if (mark.type === "capability" || mark.type === "command-text" || mark.type === "output-start") this.integration = "full";
    else if (this.integration === "none") this.integration = "basic";
  }

  private folder(shellPath: string): void {
    const windows = toWindowsPath(shellPath, { kind: this.options.kind, ...this.options.paths });
    this.cwd = windows;
    this.shellCwd = windows === shellPath ? null : shellPath;
  }

  private outputStart(line: number, now: number): void {
    if (this.lost) return;
    // The shell took a new line without having shown a prompt we know of: something replaced the
    // prompt hook. (Several lines handed over at once also repeat this mark, without a new Enter.)
    if (this.unprompted && this.enteredSince && !this.sent?.includes("\n")) return this.loseMarks(line, now);
    this.unprompted = true;
    this.enteredSince = false;
    this.state = "running";
    this.runningSince ??= now;
    if (this.open) {
      // bash reports several lines as several commands: one block for all of them.
      if (this.sent === null && this.reported && this.reported !== this.lastCommand) {
        this.open.command = this.open.command ? `${this.open.command}\n${this.reported}` : this.reported;
        this.lastCommand = this.open.command;
      }
      return;
    }
    const command = this.sent ?? this.reported;
    // An empty line was entered: nothing to show. bash sends no text at all for a command it did
    // not record: there is a block, named later from the screen.
    if (command === null ? familyOf(this.options.kind) === "bash" : command.trim()) this.start(command ?? "", line, now);
  }

  private loseMarks(line: number, now: number): void {
    this.close(null, line, now);
    this.lost = true;
    this.integration = "none";
    this.state = "running";
    this.runningSince = null;
    this.sent = this.reported = null;
  }

  private start(command: string, outputLine: number, now: number): void {
    this.open = {
      id: `${this.options.terminalId}-${now.toString(36)}-${++this.sequence}`,
      terminalId: this.options.terminalId,
      command,
      cwd: this.cwd,
      start: now,
      end: null,
      exitCode: null,
      state: "running",
      line: Math.min(this.promptLine, outputLine),
      outputLine,
      endLine: null,
    };
    if (command) this.lastCommand = command;
    this.blocks.push(this.open);
    if (this.blocks.length > MAX_BLOCKS) this.blocks.shift();
  }

  private close(code: number | null, line: number, now: number): void {
    const block = this.open;
    if (!block) return;
    let state: BlockState = code === null ? "unknown" : code === 0 ? "ok" : "failed";
    if (code !== null && (INTERRUPT_CODES.has(code) || (code !== 0 && now - this.interruptedAt < INTERRUPT_MS))) state = "stopped";
    // PowerShell's own pipelines leave an older exit code behind when they are stopped.
    const stale = state === "stopped" && familyOf(this.options.kind) === "powershell" && code !== null && !INTERRUPT_CODES.has(code);
    const exitCode = stale ? null : code;
    Object.assign(block, { state, exitCode, end: now, endLine: Math.max(line, block.outputLine) });
    this.exitCode = exitCode;
    this.runningSince = null;
    this.open = null;
  }

  altScreen(on: boolean): void {
    if (this.state === "exited") return;
    if (on && this.state !== "fullscreen") {
      this.beforeFullscreen = this.state;
      this.state = "fullscreen";
    } else if (!on && this.state === "fullscreen") this.state = this.beforeFullscreen;
  }

  /** The input box handed `text` to the shell. */
  submitted(text: string, now: number): void {
    this.sent = text;
    this.answered = false;
    this.interruptedAt = Number.NEGATIVE_INFINITY;
    this.state = "running";
    this.runningSince = now;
    this.dirty = false;
    if (text.trim()) {
      this.lastCommand = text;
      // With no mark read yet, the prompt still on its way would close this block as a grey one of
      // its own: the output start names it instead.
      if (!this.marksOutput && this.integration !== "none") this.start(text, this.promptLine + 1, now);
    }
  }

  /** The shell never took the text: it is still at its prompt. */
  cancelSubmit(): void {
    if (this.sent === null) return;
    this.sent = null;
    if (this.open && !this.marksOutput) this.blocks = this.blocks.filter((b) => b !== this.open);
    this.open = null;
    this.state = "prompt";
    this.runningSince = null;
  }

  /**
   * Keys sent directly. Enter at the prompt means "running" until the shell says otherwise (a
   * continuation line must receive keys). `readLine` returns what is written after the prompt.
   */
  typed(data: string, now: number, readLine?: () => string): void {
    const keys = data.replace(REPORTS, "");
    if (!keys) return;
    if (keys.includes("\x03")) this.interruptedAt = now;
    const enter = keys.search(/[\r\n]/);
    if (this.state !== "prompt") {
      if (enter >= 0 && this.unprompted) this.enteredSince = true;
      return;
    }
    if (enter < 0) {
      // Ctrl+C abandons the line: only what follows it is on the new one.
      this.dirty = keys.lastIndexOf("\x03") < keys.length - 1;
      return;
    }
    const had = this.dirty || enter > 0;
    // A Ctrl+C before this Enter concerned the line being typed, not the command now starting.
    if (!keys.slice(enter).includes("\x03")) this.interruptedAt = Number.NEGATIVE_INFINITY;
    this.state = "running";
    this.runningSince = now;
    this.dirty = false;
    if (had && !this.marksOutput) {
      const command = readLine?.() ?? "";
      this.start(command, this.promptLine + 1, now);
    }
  }

  /** Text was inserted at the prompt without running it. */
  inserted(): void {
    if (this.state === "prompt") this.dirty = true;
  }

  /** No mark came in time: a plain terminal. */
  noMarks(): void {
    if (this.sawMark || this.state !== "starting") return;
    this.integration = "none";
    this.state = "running";
  }

  exited(code: number, now: number): void {
    if (this.open) {
      Object.assign(this.open, { state: "unknown" as BlockState, end: now, endLine: this.open.outputLine });
      this.open = null;
    }
    this.state = "exited";
    this.exitCode = code;
    this.runningSince = null;
  }
}
