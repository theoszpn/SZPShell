// The blocks of one window terminal: marks come in from xterm, the core tracker says what they mean,
// and xterm markers remember which buffer lines each block owns.
import { explainError } from "@szpshell/core/shell/errors";
import { parseOsc } from "@szpshell/core/shell/marks";
import { familyOf } from "@szpshell/core/shell/paths";
import { BlockTracker, type TrackerOptions } from "@szpshell/core/shell/tracker";
import type { Block, ErrorExplanation, Mark, TerminalInfo } from "@szpshell/core/types";
import type { IDecoration, IMarker, Terminal } from "@xterm/xterm";
import { t } from "../../i18n";
import { currentOs } from "../../lib/os";
import { decorate } from "./decorate";
import { replaceLines, type SerializeLines } from "./rewrite";

/** Fewer output lines than this are not worth folding. */
const MIN_FOLD = 2;
/** How much of the output the error rules read. */
const ERROR_LINES = 60;
/** After a restore, only the latest failures are explained again. */
const RESTORED_ERRORS = 5;

interface Held {
  line: IMarker | null;
  output: IMarker | null;
  end: IMarker | null;
  decorations: IDecoration[];
}

interface Fold {
  removed: string;
  plain: string;
  count: number;
}

export interface KeeperHooks {
  /** Blocks were opened, closed, moved or removed. */
  changed(): void;
}

export class BlockKeeper {
  private tracker: BlockTracker;
  private readonly held = new Map<string, Held>();
  private readonly folds = new Map<string, Fold>();
  readonly errors = new Map<string, ErrorExplanation>();
  private promptMarker: IMarker | null = null;
  private decorated = true;
  /** True once a mark of ours was seen in this window. */
  sawMarks = false;

  constructor(
    private readonly term: Terminal,
    private readonly nonce: string,
    private readonly options: TrackerOptions,
    private readonly hooks: KeeperHooks,
  ) {
    this.tracker = new BlockTracker(options);
  }

  private cursorLine(): number {
    const buffer = this.term.buffer.normal;
    return buffer.baseY + buffer.cursorY;
  }

  private markerAt(line: number): IMarker | null {
    if (this.term.buffer.active.type !== "normal") return null;
    return this.term.registerMarker(line - this.cursorLine()) ?? null;
  }

  /** Takes over what the host already knows: after the snapshot's screen has been written. */
  restore(info: TerminalInfo, blocks: Block[]): void {
    this.tracker = BlockTracker.restore(this.options, {
      state: info.state,
      integration: info.integration,
      exactInput: info.exactInput,
      bracketedPaste: info.bracketedPaste,
      cwd: info.cwd,
      shellCwd: info.shellCwd,
      lastCommand: info.lastCommand,
      exitCode: info.exitCode,
      runningSince: info.runningSince,
      blocks,
    });
    if (info.state === "prompt") this.promptMarker = this.markerAt(this.cursorLine());
    for (const block of blocks) {
      this.held.set(block.id, {
        line: this.markerAt(block.line),
        output: this.markerAt(block.outputLine),
        end: block.endLine === null ? null : this.markerAt(block.endLine),
        decorations: [],
      });
    }
    for (const block of blocks.slice(-RESTORED_ERRORS)) this.explain(block);
    this.paint();
    this.hooks.changed();
  }

  /** An OSC 133 or 7717 sequence seen by xterm. */
  osc(code: "133" | "7717", body: string): void {
    const parsed = parseOsc(code, body, this.nonce);
    if (parsed.kind !== "mark") return;
    this.sawMarks = true;
    this.mark(parsed.mark);
  }

  private mark(mark: Mark): void {
    if (mark.type === "prompt-end") this.promptMarker = this.term.registerMarker(0) ?? null;
    this.track(() => this.tracker.apply(mark, this.cursorLine(), Date.now()));
  }

  submitted(text: string): void {
    this.track(() => this.tracker.submitted(text, Date.now()));
  }

  cancelSubmit(): void {
    this.track(() => this.tracker.cancelSubmit());
  }

  typed(data: string, at = Date.now()): void {
    this.track(() => this.tracker.typed(data, at, () => this.promptText()));
  }

  /** Ctrl+C pressed at `at`, said again for a command whose start has been read since. */
  interrupted(at: number): void {
    if (this.tracker.state !== "prompt") this.typed("\x03", at);
  }

  altScreen(on: boolean): void {
    this.tracker.altScreen(on);
  }

  exited(code: number): void {
    if (this.tracker.state !== "exited") this.track(() => this.tracker.exited(code, Date.now()));
  }

  /** Runs a tracker change and pins the blocks it opens or closes to the buffer. */
  private track(change: () => void): void {
    const before = this.tracker.openBlock;
    const count = this.tracker.blocks.length;
    change();
    const open = this.tracker.openBlock;
    let touched = count !== this.tracker.blocks.length;
    if (open && open !== before) {
      const line = this.promptMarker && this.promptMarker.line >= 0 ? this.promptMarker.line : this.cursorLine();
      this.held.set(open.id, { line: this.markerAt(line), output: this.markerAt(this.tracker.lateOutput ? line : Math.max(this.cursorLine(), line)), end: null, decorations: [] });
      this.paintOne(open);
      touched = true;
    }
    if (before && before !== open && before.state !== "running") {
      const held = this.held.get(before.id);
      if (held) {
        held.end = this.term.registerMarker(0) ?? null;
        // A line typed and entered at once had not been echoed yet at Enter: it has now.
        if (!before.command) before.command = this.promptText();
        this.paintOne(before);
        this.explain(before);
      }
      touched = true;
    }
    if (touched) this.prune();
    if (touched) this.hooks.changed();
  }

  /** Forgets blocks whose lines left the buffer (scrolled out, or `clear`). */
  private prune(): void {
    const present = new Set(this.tracker.blocks.map((b) => b.id));
    for (const [id, held] of this.held) {
      if (present.has(id) && !(held.line && held.line.line < 0 && (!held.end || held.end.line < 0))) continue;
      for (const each of held.decorations) each.dispose();
      this.held.delete(id);
      this.folds.delete(id);
      this.errors.delete(id);
    }
    this.tracker.blocks = this.tracker.blocks.filter((b) => this.held.has(b.id));
  }

  /** What is written after the prompt (to name a command typed directly in cmd). */
  private promptText(): string {
    const marker = this.promptMarker;
    if (!marker || marker.line < 0) return "";
    const buffer = this.term.buffer.normal;
    const first = buffer.getLine(marker.line)?.translateToString(true) ?? "";
    const start = /^.*?[>$#] ?/.exec(first)?.[0].length ?? 0;
    let text = first.slice(start);
    for (let i = marker.line + 1; buffer.getLine(i)?.isWrapped; i++) text += buffer.getLine(i)!.translateToString(true);
    return text.trim();
  }

  /** The blocks with the lines they have now. */
  blocks(): Block[] {
    const out: Block[] = [];
    for (const block of this.tracker.blocks) {
      const held = this.held.get(block.id);
      if (!held) continue;
      const line = held.line && held.line.line >= 0 ? held.line.line : 0;
      const marked = held.output && held.output.line >= 0 ? held.output.line : line + 1;
      out.push({ ...block, line, outputLine: Math.max(marked, this.afterCommand(line)), endLine: held.end && held.end.line >= 0 ? held.end.line : null });
    }
    return out;
  }

  /** The first line after the command line, however many rows it wraps onto. */
  private afterCommand(line: number): number {
    let next = line + 1;
    while (this.term.buffer.normal.getLine(next)?.isWrapped) next++;
    return next;
  }

  block(id: string): Block | null {
    return this.blocks().find((b) => b.id === id) ?? null;
  }

  private textOf(from: number, to: number): string {
    const buffer = this.term.buffer.normal;
    const lines: string[] = [];
    for (let i = from; i < Math.min(to, buffer.length); i++) {
      const line = buffer.getLine(i);
      if (!line) continue;
      const text = line.translateToString(!buffer.getLine(i + 1)?.isWrapped);
      if (line.isWrapped && lines.length) lines[lines.length - 1] += text;
      else lines.push(text);
    }
    return lines.join("\n").replace(/\n+$/, "");
  }

  /** The output as text, folded or not. */
  outputText(id: string): string {
    const fold = this.folds.get(id);
    if (fold) return fold.plain;
    const block = this.block(id);
    return block ? this.textOf(block.outputLine, block.endLine ?? this.cursorLine() + 1) : "";
  }

  private explain(block: Block): void {
    const shell = familyOf(this.options.kind);
    if (block.state !== "failed" || !shell) return;
    const output = this.outputText(block.id).split("\n").slice(-ERROR_LINES).join("\n");
    const found = explainError({ output, command: block.command, exitCode: block.exitCode, shell, os: currentOs() });
    if (found) this.errors.set(block.id, found);
  }

  isFolded(id: string): boolean {
    return this.folds.has(id);
  }

  foldedIds(): string[] {
    return [...this.folds.keys()];
  }

  hasOutputToFold(block: Block): boolean {
    return block.endLine !== null && block.state !== "running" && block.endLine - block.outputLine >= MIN_FOLD;
  }

  /** True when the block has entirely left the visible screen, so it can be rewritten at once. */
  inScrollback(id: string): boolean {
    const block = this.block(id);
    return block?.endLine != null && block.endLine <= this.term.buffer.normal.baseY;
  }

  /**
   * True when unfolding here loses nothing: the rebuild writes no row below the cursor, and the lines
   * put back must not push the block's own first lines out of a full scrollback.
   */
  unfoldsSafely(id: string): boolean {
    const block = this.block(id);
    const fold = this.folds.get(id);
    if (!block || !fold) return false;
    const buffer = this.term.buffer.normal;
    const cursor = this.cursorLine();
    for (let i = cursor + 1; i < buffer.length; i++) if (buffer.getLine(i)?.translateToString(true)) return false;
    // The pane may be narrower than when the block was folded: long lines then take more rows.
    const wrapped = fold.plain.split("\n").reduce((rows, line) => rows + Math.max(1, Math.ceil(line.length / this.term.cols)), 0);
    const total = cursor + 1 + Math.max(fold.count, wrapped) + (this.term.rows - 1 - buffer.cursorY);
    return total - (this.term.options.scrollback ?? 1000) - this.term.rows <= block.line;
  }

  /** The folded block whose "lines folded" line is this buffer line. */
  foldedAt(line: number): string | null {
    if (!this.folds.size) return null;
    return this.blocks().find((b) => b.outputLine === line && this.folds.has(b.id))?.id ?? null;
  }

  async fold(id: string, serialize: SerializeLines): Promise<void> {
    const block = this.block(id);
    if (!block || this.folds.has(id) || !this.hasOutputToFold(block)) return;
    const count = block.endLine! - block.outputLine;
    const plain = this.textOf(block.outputLine, block.endLine!);
    const summary = t("blocks.folded", { count }).slice(0, this.term.cols - 1);
    const removed = await this.rewrite(block.outputLine, block.endLine!, `\x1b[90m${summary}\x1b[0m`, serialize);
    this.folds.set(id, { removed, plain, count });
    this.paint();
    this.hooks.changed();
  }

  /**
   * After the shell's clear key, the prompt that was waiting has gone up into the scrollback and a new one
   * stands at the top of the screen. The old, empty one would read as an extra prompt: it is taken out.
   */
  async dropStalePrompt(serialize: SerializeLines): Promise<void> {
    const from = this.blocks().at(-1)?.endLine;
    const buffer = this.term.buffer.normal;
    const to = buffer.baseY;
    if (from == null || from >= to) return;
    const read = (line: number) => buffer.getLine(line)?.translateToString(true).trimEnd() ?? "";
    const current = new Set<string>([""]);
    for (let line = to; line <= this.cursorLine(); line++) current.add(read(line));
    // Anything that is not a copy of the waiting prompt stays.
    for (let line = from; line < to; line++) if (!current.has(read(line))) return;
    await this.rewrite(from, to, null, serialize);
    this.hooks.changed();
  }

  async unfold(id: string, serialize: SerializeLines): Promise<void> {
    const block = this.block(id);
    const fold = this.folds.get(id);
    if (!block || !fold || block.endLine === null) return;
    await this.rewrite(block.outputLine, block.endLine, fold.removed, serialize);
    this.folds.delete(id);
    this.paint();
    this.hooks.changed();
  }

  /** Replaces lines and puts every marker back: erasing the buffer disposed them all. */
  private async rewrite(from: number, to: number, replacement: string | null, serialize: SerializeLines): Promise<string> {
    const lines = this.blocks().map((b) => ({ id: b.id, line: b.line, output: b.outputLine, end: b.endLine }));
    for (const held of this.held.values()) for (const each of held.decorations) each.dispose();
    const done = await replaceLines(this.term, serialize, from, to, replacement);
    for (const { id, line, output, end } of lines) {
      this.held.set(id, {
        line: this.markerAt(done.map(line)),
        output: this.markerAt(done.map(output)),
        end: end === null ? null : this.markerAt(done.map(end)),
        decorations: [],
      });
    }
    // The cursor is on the prompt again.
    this.promptMarker = this.term.registerMarker(0) ?? null;
    this.prune();
    return done.removed;
  }

  /** Decorations are for improved mode only. */
  setDecorated(on: boolean): void {
    if (on === this.decorated) return;
    this.decorated = on;
    this.paint();
  }

  paint(): void {
    for (const block of this.blocks()) this.paintOne(block);
  }

  private paintOne(block: Block): void {
    const held = this.held.get(block.id);
    if (!held) return;
    for (const each of held.decorations) each.dispose();
    held.decorations = this.decorated && held.line && held.line.line >= 0 ? decorate(this.term, held.line, block) : [];
  }
}
