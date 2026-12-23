// The simulated `claude` terminal: a plausible screen, and the few keys that answer it.
import type { ShellHost } from "../fakeShell";
import type { Program } from "../program";
import type { Answer, Engine } from "./engine";
import { paint, type Kit } from "./kit";
import { followUp } from "./scenarios";

export class ClaudeTerm implements Program {
  private line = "";
  private kit: Kit | null = null;
  readonly atPrompt = false;

  constructor(
    private readonly engine: Engine,
    private sessionId: string,
    private readonly host: ShellHost,
  ) {}

  /** What `/clear` does here: the host of the simulation starts the next session in this terminal. */
  onClear: (() => void) | null = null;

  /** This terminal now belongs to another session. */
  adopt(sessionId: string): void {
    this.sessionId = sessionId;
  }

  attachKit(kit: Kit): void {
    this.kit = kit;
  }

  say(lines: string[]): void {
    // A bare line feed would step down without going back to the left edge.
    this.host.data(lines.map((line) => `${line.replace(/\r?\n/g, "\r\n")}\r\n`).join(""));
  }

  start(): void {
    this.host.change({ state: "running" });
  }

  dispose(): void {
    this.engine.gone(this.sessionId);
  }

  /** A prompt from the card or the composer: taken only when Claude waits for one. */
  send(text: string): boolean {
    const run = this.engine.run(this.sessionId);
    if (run?.waiting?.type !== "prompt") return false;
    this.line = "";
    run.resume(text);
    return true;
  }

  submit(text: string): void {
    this.send(text);
  }

  insert(text: string): void {
    this.line += text;
    this.host.data(text.replace(/\n/g, "\r\n"));
  }

  write(data: string): void {
    const run = this.engine.run(this.sessionId);
    if (!run || !this.kit) return;
    const text = data.replace(/\x1b\[20[01]~/g, "");
    // A lone Escape is the key; a longer sequence is an arrow or a report.
    if (text.startsWith("\x1b") && text.length > 1) return;
    for (const key of text) {
      const waiting = run.waiting;
      if (waiting?.type === "answer") {
        if (key === "1" || key === "\r") run.resume({ allowed: true, by: "terminal" } satisfies Answer);
        else if (key === "3" || key === "\x1b") run.resume({ allowed: false, by: "terminal" } satisfies Answer);
      } else if (waiting?.type === "choice") {
        if (/[1-9]/.test(key)) run.resume(Number(key));
        else if (key === "\r") run.resume(1);
      } else if (waiting?.type === "prompt") {
        this.type(key);
      } else if (key === "\x1b") {
        this.stop();
      }
    }
  }

  /** Esc while Claude works. */
  stop(): void {
    const run = this.engine.run(this.sessionId);
    const kit = this.kit;
    if (!run || !kit || run.waiting?.type === "prompt") return;
    run.interrupt(
      (function* () {
        kit.interrupt();
        yield* followUp(kit);
      })(),
    );
  }

  private type(key: string): void {
    if (key === "\r") {
      const text = this.line.trim();
      this.line = "";
      this.host.data("\r\n");
      if (text === "/clear") this.onClear?.();
      else if (text) this.engine.run(this.sessionId)?.resume(text);
      else this.host.data(`${paint.dim(">")} `);
    } else if (key === "\x7f" || key === "\b") {
      if (!this.line) return;
      this.line = this.line.slice(0, -1);
      this.host.data("\b \b");
    } else if (key >= " ") {
      this.line += key;
      this.host.data(key);
    }
  }
}
