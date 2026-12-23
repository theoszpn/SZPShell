// One xterm per terminal, living outside React: it survives moving, maximising and switching workspaces,
// and terminal output never causes a render.
import { FitAddon } from "@xterm/addon-fit";
import { SearchAddon } from "@xterm/addon-search";
import { SerializeAddon } from "@xterm/addon-serialize";
import { Unicode11Addon } from "@xterm/addon-unicode11";
import { WebLinksAddon } from "@xterm/addon-web-links";
import { WebglAddon } from "@xterm/addon-webgl";
import { Terminal, type ILinkProvider } from "@xterm/xterm";
import "@xterm/xterm/css/xterm.css";
import { t } from "../i18n";
import { fontStack } from "../lib/fonts";
import { isMac, primaryKey } from "../lib/os";
import { swallowQueries } from "../lib/queries";
import { cleanPaste, lineCount, needsPasteConfirm } from "../lib/sanitize";
import { platform } from "../platform";
import { useClaude } from "../state/claude";
import { useSerial } from "../state/serial";
import { useSettings } from "../state/settings";
import { stampLines, timeOfDay } from "../lib/stamps";
import { noteTyping, useTerminals } from "../state/terminals";
import { mustSucceed } from "../state/attempt";
import { useUi } from "../state/ui";
import { foldPlan, isRefusal, type FoldPlan } from "./blocks/foldPlan";
import { attachWhenReady } from "./attach";
import { BlockKeeper } from "./blocks/keeper";
import { claudeHasKeyboard, routeKey } from "./keys";
import { linkProvider } from "./links/provider";
import { readMatchColours, readTheme } from "./theme";

/** What the controller needs from the input box, when there is one. */
export interface BoxHandle {
  /** True when the box is shown and takes the typing. */
  active(): boolean;
  focus(): void;
  submit(): void;
  /** A line break at the caret; nothing where the shell reads one line. */
  newline(): void;
  insert(text: string): void;
  /** Replaces what is in the box. */
  replace(text: string): void;
  /** Puts the text in the box and submits it, with the same checks as Enter. */
  run(text: string): void;
  historyUp(): void;
  searchHistory(): void;
}

/** How long to wait for a cleared screen before giving up on folding. */
const CLEAR_TIMEOUT = 2000;
const CLEAR_QUIET = 120;
const PROMPT_QUIET = 200;

export class TerminalController {
  readonly element = document.createElement("div");
  readonly term: Terminal;
  box: BoxHandle | null = null;
  private readonly fit = new FitAddon();
  private readonly search = new SearchAddon();
  private readonly serialize = new SerializeAddon();
  private surface: "light" | "dark" = "dark";
  private lineStart = true;
  private promptEnd: { line: number; column: number } | null = null;
  private opened = false;
  private queue: string[] | null = [];
  /** Settles once the screen of the running terminal has been taken over. */
  private attached: Promise<void> = Promise.resolve();
  private observer: ResizeObserver;
  private frame = 0;
  private overlap = 0;
  private keeper: BlockKeeper | null = null;
  private lastData = 0;
  private folding = false;
  private disposed = false;
  private readonly views = new Set<() => void>();
  private viewFrame = 0;
  /** Block chosen with the keyboard. */
  selected: string | null = null;
  /** Counts the requests to reach the chosen block's actions with the keyboard. */
  actionsAsked = 0;

  constructor(readonly id: string) {
    const { settings, info } = useSettings.getState();
    this.element.style.height = "100%";
    this.term = new Terminal({
      allowProposedApi: true,
      fontSize: settings.terminalFontSize,
      fontFamily: fontStack(settings.terminalFont),
      scrollback: settings.scrollback,
      cursorBlink: !window.matchMedia("(prefers-reduced-motion: reduce)").matches,
      cursorInactiveStyle: "outline",
      // The host's headless terminal does the same: a cleared screen goes to the scrollback.
      scrollOnEraseInDisplay: true,
      windowsPty: info?.platform === "desktop" && info.os !== "macos" ? { backend: "conpty", buildNumber: info.windowsBuild ?? 22000 } : {},
      // OSC 8 links follow the same rule as plain ones: a click, the target shown first, http only.
      linkHandler: { activate: (_event, uri) => this.openLink(uri), hover: (_event, uri) => this.showTarget(uri), leave: () => this.showTarget(null) },
    });
    swallowQueries(this.term.parser);
    this.term.loadAddon(this.fit);
    this.term.loadAddon(this.search);
    this.term.loadAddon(this.serialize);
    this.term.loadAddon(new Unicode11Addon());
    this.term.unicode.activeVersion = "11";
    this.term.loadAddon(new WebLinksAddon((event, uri) => this.webLink(event, uri), { hover: (_event, uri) => this.showTarget(uri), leave: () => this.showTarget(null) }));
    this.term.registerLinkProvider(linkProvider(this));
    this.term.registerLinkProvider(this.foldedLines);
    for (const code of ["133", "7717"] as const) {
      this.term.parser.registerOscHandler(Number(code), (body) => {
        // The parser stands exactly where the prompt ends: what comes after it is what is on the line.
        if (code === "133" && body.startsWith("B")) this.promptEnd = this.cursor();
        this.keeper?.osc(code, body);
        return true;
      });
    }
    this.term.buffer.onBufferChange((buffer) => {
      this.keeper?.altScreen(buffer.type === "alternate");
      this.changedView();
    });
    this.term.onScroll(() => this.changedView());
    this.term.onRender(() => this.changedView());

    this.term.onData((data) => this.send(data));
    this.term.onBinary((data) => platform.terminals.write(this.id, data));
    this.term.attachCustomKeyEventHandler((event) => this.onKey(event));
    // Capture phase: the paste is cleaned and checked before xterm sees it.
    this.element.addEventListener("paste", this.onPaste, true);
    this.observer = new ResizeObserver(() => this.scheduleFit());
    this.attached = this.attach().catch(() => {});
  }

  private async attach(): Promise<void> {
    const snapshot = await attachWhenReady(
      () => platform.terminals.attach(this.id),
      () => this.disposed,
    );
    // Never answered: what still arrives must not stay queued, unseen.
    if (!snapshot) return this.thaw();
    const info = snapshot.info;
    useTerminals.getState().put(info);
    if (info.cols > 0 && info.rows > 0) this.term.resize(info.cols, info.rows);
    const profile = info.profileId.startsWith("wsl:") ? { distro: info.profileId.slice(4) } : null;
    this.keeper = new BlockKeeper(
      this.term,
      snapshot.nonce,
      { terminalId: this.id, kind: info.kind, startCwd: info.cwd, ...(profile ? { paths: profile } : {}) },
      { changed: () => this.publishBlocks() },
    );
    this.keeper.setDecorated(info.mode === "improved");
    await this.write(snapshot.screen);
    // A screen that still carries its marks has rebuilt its blocks by itself. One without (the host's)
    // is taken over, with its state: the next command must be recognised.
    if (!this.keeper.sawMarks) this.keeper.restore(info, snapshot.blocks);
    this.thaw();
    this.scheduleFit();
  }

  private write(data: string): Promise<void> {
    return new Promise((done) => this.term.write(data, done));
  }

  /** Lets through what arrived while the buffer was being prepared. */
  private thaw(): void {
    const waiting = this.queue ?? [];
    this.queue = null;
    for (const data of waiting) this.receive(data);
  }

  receive(data: string): void {
    this.lastData = Date.now();
    if (this.queue) return void this.queue.push(data);
    // The acknowledgement follows the drawing, which is what lets the host slow down a flood.
    this.term.write(this.stamped(data), () => platform.terminals.ack(this.id, data.length));
  }

  /** A serial board's lines get the time they arrived, when asked for. */
  private stamped(data: string): string {
    if (!useSerial.getState().boards[this.id]?.stamps) {
      this.lineStart = data.endsWith("\n");
      return data;
    }
    const marked = stampLines(data, this.lineStart, timeOfDay(new Date()));
    this.lineStart = marked.atStart;
    return marked.text;
  }

  mount(container: HTMLElement, surface: "light" | "dark"): void {
    container.append(this.element);
    this.setSurface(surface);
    if (!this.opened) {
      this.opened = true;
      this.term.open(this.element);
      this.useWebgl();
    }
    this.observer.observe(this.element);
    this.scheduleFit();
  }

  unmount(): void {
    this.observer.disconnect();
    this.element.remove();
  }

  private useWebgl(): void {
    try {
      const webgl = new WebglAddon();
      // A lost context leaves xterm's own DOM renderer, which always works.
      webgl.onContextLoss(() => webgl.dispose());
      this.term.loadAddon(webgl);
    } catch {
      // No WebGL at all: the DOM renderer is already in place.
    }
  }

  setSurface(surface: "light" | "dark"): void {
    this.surface = surface;
    this.term.options.theme = readTheme(surface);
  }

  applyFont(family: string, size: number, scrollback: number): void {
    this.term.options.fontFamily = fontStack(family);
    this.term.options.fontSize = size;
    this.term.options.scrollback = scrollback;
    this.scheduleFit();
  }

  private scheduleFit(): void {
    cancelAnimationFrame(this.frame);
    this.frame = requestAnimationFrame(() => {
      if (!this.opened || !this.element.isConnected || this.element.clientHeight === 0) return;
      this.fit.fit();
      platform.terminals.resize(this.id, this.term.cols, this.term.rows);
      this.applyOverlap();
      this.keeper?.paint();
      this.changedView();
    });
  }

  /**
   * A tall input box covers the bottom of the terminal without resizing it: the view slides up just
   * enough for the cursor's line to stay visible.
   */
  setOverlap(pixels: number): void {
    this.overlap = pixels;
    this.applyOverlap();
  }

  private applyOverlap(): void {
    const height = this.element.clientHeight;
    const cursorBottom = (this.term.buffer.active.cursorY + 1) * (height / this.term.rows);
    const shift = Math.max(0, Math.min(this.overlap, cursorBottom - (height - this.overlap)));
    this.element.style.transform = shift > 0 ? `translateY(${-shift}px)` : "";
    this.changedView();
  }

  focus(): void {
    if (this.box?.active()) this.box.focus();
    else this.term.focus();
  }

  private send(data: string): void {
    noteTyping(this.id, data);
    const pressed = Date.now();
    // Noted at once, with the time of the key: in a flood the end mark can be read long after.
    this.keeper?.typed(data, pressed);
    // And again once the output already received is read: a command whose start is still waiting to be
    // drawn would otherwise forget it was interrupted, and be shown as failed.
    if (data.includes("\x03") && !this.queue) this.term.write("", () => this.keeper?.interrupted(pressed));
    this.select(null);
    platform.terminals.write(this.id, data);
  }

  /** Ctrl+C from a button: the tracker must know the command was stopped. */
  interrupt(): void {
    this.send("\x03");
  }

  /** Text of the box. The block is opened first: the marks may arrive before the answer. */
  async submit(text: string): Promise<boolean> {
    this.select(null);
    // A command sent while the terminal is still being taken over would meet its older marks: two blocks.
    if (!this.keeper || this.queue) {
      await this.attached;
      await this.write("");
    }
    this.term.scrollToBottom();
    this.keeper?.submitted(text);
    const result = await platform.terminals.submit(this.id, text).catch(() => ({ ok: false as const }));
    if (!result.ok) this.keeper?.cancelSubmit();
    return result.ok;
  }

  private cursor() {
    const buffer = this.term.buffer.active;
    return { line: buffer.baseY + buffer.cursorY, column: buffer.cursorX };
  }

  /**
   * Resolves once the output has been quiet: true when nothing stands after the prompt, so no typed
   * text is waiting on the shell's line.
   */
  emptyLine(quiet = PROMPT_QUIET): Promise<boolean> {
    return new Promise((resolve) => {
      const check = () => {
        if (Date.now() - this.lastData < quiet) return void setTimeout(check, quiet / 2);
        // Lets xterm finish drawing what it was given.
        this.term.write("", () => {
          const end = this.promptEnd;
          const now = this.cursor();
          resolve(end !== null && end.line === now.line && end.column === now.column);
        });
      };
      setTimeout(check, quiet);
    });
  }

  get blocks(): BlockKeeper | null {
    return this.keeper;
  }

  private publishBlocks(): void {
    const blocks = this.keeper?.blocks() ?? [];
    useTerminals.setState((s) => ({ blocks: { ...s.blocks, [this.id]: blocks } }));
    this.changedView();
  }

  /** Told when what is on screen moved, at most once per frame. */
  onView(listener: () => void): () => void {
    this.views.add(listener);
    return () => void this.views.delete(listener);
  }

  private changedView(): void {
    if (this.viewFrame || !this.views.size) return;
    this.viewFrame = requestAnimationFrame(() => {
      this.viewFrame = 0;
      for (const listener of this.views) listener();
    });
  }

  select(id: string | null): void {
    if (this.selected === id) return;
    this.selected = id;
    this.changedView();
  }

  /** Moves the choice one block up or down and brings it into view. */
  jump(direction: -1 | 1): void {
    const blocks = this.keeper?.blocks() ?? [];
    if (!blocks.length || this.term.buffer.active.type !== "normal") return;
    const at = blocks.findIndex((b) => b.id === this.selected);
    // With nothing chosen, "up" starts from the block above what is on screen.
    const top = this.term.buffer.active.viewportY;
    const next = at >= 0 ? at + direction : direction < 0 ? blocks.length - 1 : blocks.findIndex((b) => b.line >= top);
    const block = blocks[Math.max(0, Math.min(blocks.length - 1, next < 0 ? blocks.length - 1 : next))]!;
    this.term.scrollToLine(Math.max(0, block.line));
    this.select(block.id);
  }

  /** Gives the keyboard to the actions of the chosen block. */
  showActions(): void {
    if (!this.selected) this.jump(-1);
    this.actionsAsked++;
    this.changedView();
  }

  private serializeLines = (start: number, end: number): string => this.serialize.serialize({ range: { start, end } });

  /** What the fold button of this block does right now. */
  foldPlan(id: string): FoldPlan {
    const info = useTerminals.getState().infos[this.id];
    const keeper = this.keeper;
    const folded = keeper?.isFolded(id) ?? false;
    return foldPlan({
      folded,
      atPrompt: info?.state === "prompt" && this.term.buffer.active.type === "normal",
      inScrollback: keeper?.inScrollback(id) ?? false,
      unfoldSafe: folded && keeper!.unfoldsSafely(id),
      cmd: info?.kind === "cmd",
    });
  }

  /** Folds or unfolds. "side" when the folded output was opened beside the terminal instead. */
  async toggleFold(id: string): Promise<"side" | "here"> {
    const keeper = this.keeper;
    if (!keeper || this.folding) return "here";
    const plan = this.foldPlan(id);
    if (isRefusal(plan)) {
      useUi.getState().fail(t(`blocks.foldNo.${plan}`));
      return "here";
    }
    if (plan === "side") {
      useUi.getState().showOutput({ command: keeper.block(id)?.command ?? "", text: keeper.outputText(id) });
      return "side";
    }
    this.folding = true;
    try {
      // ConPTY knows the visible screen only: the shell's own clear key scrolls the block away first.
      const cleared = plan === "clear-then-fold";
      if (cleared && !(await this.clearScreen(id))) {
        useUi.getState().fail(t("blocks.foldNo.failed"));
        return "here";
      }
      this.queue = [];
      try {
        if (cleared) await keeper.dropStalePrompt(this.serializeLines);
        if (plan === "unfold") await keeper.unfold(id, this.serializeLines);
        else await keeper.fold(id, this.serializeLines);
      } finally {
        // Whatever happened, the terminal's output must flow again.
        this.thaw();
      }
      const block = keeper.block(id);
      if (block) this.term.scrollToLine(Math.max(0, block.line));
      return "here";
    } finally {
      this.folding = false;
      this.changedView();
    }
  }

  /** The "lines folded" line is clicked like the button. */
  private readonly foldedLines: ILinkProvider = {
    provideLinks: (row, done) => {
      const normal = this.term.buffer.active.type === "normal";
      const id = normal ? this.keeper?.foldedAt(row - 1) : null;
      if (!id) return done(undefined);
      const text = this.term.buffer.normal.getLine(row - 1)!.translateToString(true);
      done([
        {
          text,
          range: { start: { x: 1, y: row }, end: { x: text.length, y: row } },
          activate: (event) => {
            if (event.button === 0) void this.toggleFold(id);
          },
          hover: () => {
            this.element.title = t(this.foldPlan(id) === "unfold" ? "blocks.unfold" : "blocks.showFolded");
          },
          leave: () => this.showTarget(null),
        },
      ]);
    },
  };

  private clearScreen(id: string): Promise<boolean> {
    platform.terminals.write(this.id, "\x0c");
    const since = Date.now();
    this.lastData = since;
    return new Promise((resolve) => {
      const check = () => {
        const quiet = Date.now() - this.lastData >= CLEAR_QUIET;
        if (quiet && this.keeper?.inScrollback(id)) return resolve(true);
        if (Date.now() - since > CLEAR_TIMEOUT) return resolve(false);
        setTimeout(check, CLEAR_QUIET / 2);
      };
      setTimeout(check, CLEAR_QUIET);
    });
  }

  /** The host's news about this terminal. */
  info(info: { mode: "improved" | "plain"; state: string; exitCode: number | null }): void {
    this.keeper?.setDecorated(info.mode === "improved");
    if (info.state === "exited") this.keeper?.exited(info.exitCode ?? 0);
    this.changedView();
  }

  private onKey(event: KeyboardEvent): boolean {
    if (event.type !== "keydown") return true;
    const active = this.box?.active() ?? false;
    const route = routeKey(
      { key: event.key, ctrlKey: event.ctrlKey, altKey: event.altKey, shiftKey: event.shiftKey, metaKey: event.metaKey, altGraph: event.getModifierState("AltGraph") },
      { boxActive: active, hasSelection: this.term.hasSelection(), isClaude: this.isClaude(), mac: isMac() },
    );
    switch (route) {
      case "terminal":
        return true;
      case "copy":
        this.copySelection();
        event.preventDefault();
        return false;
      case "paste":
        if (active) this.box!.focus();
        return false;
      case "submit":
        event.preventDefault();
        this.box!.submit();
        return false;
      case "newline":
        event.preventDefault();
        this.box!.newline();
        return false;
      case "history-up":
        event.preventDefault();
        this.box!.historyUp();
        return false;
      case "history-search":
        event.preventDefault();
        this.box!.searchHistory();
        return false;
      default:
        // The box is shown: what is typed here belongs to it. Without preventDefault the browser then
        // types the character (AltGr and dead keys too) into the box.
        if (route === "box-only") event.preventDefault();
        this.box!.focus();
        return false;
    }
  }

  private isClaude(): boolean {
    const info = useTerminals.getState().infos[this.id];
    const session = info?.claudeSessionId ? useClaude.getState().sessions[info.claudeSessionId] : undefined;
    return claudeHasKeyboard(info, session?.state.value);
  }

  private onPaste = (event: ClipboardEvent): void => {
    event.preventDefault();
    event.stopPropagation();
    void this.paste(event.clipboardData?.getData("text/plain") ?? "");
  };

  async paste(raw: string): Promise<void> {
    const text = cleanPaste(raw);
    if (!text) return;
    if (this.box?.active()) return this.box.insert(text);
    const info = useTerminals.getState().infos[this.id];
    if (info && needsPasteConfirm(text, info)) {
      const yes = await useUi.getState().ask({ title: t("confirm.paste.title", { count: lineCount(text) }), body: t("confirm.paste.body"), action: t("action.paste") });
      if (!yes) return this.term.focus();
    }
    // xterm adds the bracketed-paste markers when the program asked for them.
    this.term.paste(text);
    this.term.focus();
  }

  /** Empties the screen and the scrollback, keeping the line being typed (Command+K). */
  clear(): void {
    // A full-screen program or Claude Code owns what is on screen: it is not ours to empty.
    if (this.term.buffer.active.type === "alternate" || this.isClaude()) return;
    this.term.clear();
    platform.terminals.clear(this.id);
    this.changedView();
  }

  copySelection(): void {
    const text = this.term.getSelection();
    if (text) void platform.system.copy(text).catch(() => useUi.getState().fail(t("error.clipboard")));
  }

  private webLink(event: MouseEvent, uri: string): void {
    if (!/^https?:\/\//i.test(uri)) return;
    if (primaryKey(event)) return this.openLink(uri);
    useUi.getState().showLinkMenu({ x: event.clientX, y: event.clientY, kind: "web", target: uri, terminalId: this.id, line: null, column: null, dir: false });
  }

  private openLink(uri: string): void {
    if (!/^https?:\/\//i.test(uri)) return;
    mustSucceed(platform.files.openLink(uri), "link.failed");
  }

  showTarget(uri: string | null): void {
    if (uri) this.element.title = t("link.open", { url: uri });
    else this.element.removeAttribute("title");
  }

  find(query: string, backwards: boolean, incremental = false): boolean {
    if (!query) {
      this.search.clearDecorations();
      return true;
    }
    const options = { incremental, decorations: readMatchColours(this.surface) };
    return backwards ? this.search.findPrevious(query, options) : this.search.findNext(query, options);
  }

  endFind(): void {
    this.search.clearDecorations();
    this.term.clearSelection();
  }

  /** The buffer as text, scrollback included (test helper). */
  text(): string {
    const buffer = this.term.buffer.active;
    const lines: string[] = [];
    for (let i = 0; i < buffer.length; i++) {
      const line = buffer.getLine(i);
      if (!line) continue;
      if (line.isWrapped && lines.length) lines[lines.length - 1] += line.translateToString(true);
      else lines.push(line.translateToString(true));
    }
    return lines.join("\n").replace(/\n+$/, "");
  }

  dispose(): void {
    this.disposed = true;
    cancelAnimationFrame(this.frame);
    cancelAnimationFrame(this.viewFrame);
    this.views.clear();
    this.observer.disconnect();
    this.element.remove();
    this.term.dispose();
  }
}
