// A small pretend shell for work in a normal browser and for tests. It emits the same marks as the real
// integration scripts (docs/PROOFS.md (b)) and understands a handful of harmless commands.
import type { TerminalKind, TerminalState } from "@szpshell/core/types";
import { HOME, branchOf, list, resolve } from "./disk";
import { freePort, holdPort, portHolder } from "./ports";
import { colourChart, RECORDINGS } from "./recordings";

export interface ShellChange {
  state?: TerminalState;
  cwd?: string | null;
  shellCwd?: string | null;
  gitBranch?: string | null;
  runningSince?: number | null;
  lastCommand?: string;
  exitCode?: number | null;
}

export interface ShellHost {
  data(text: string): void;
  change(change: ShellChange): void;
  exit(): void;
}

const ALT_ON = "\x1b[?1049h";
const ALT_OFF = "\x1b[?1049l";

export class FakeShell {
  private line = "";
  private state: TerminalState = "starting";
  private timer: ReturnType<typeof setTimeout> | null = null;
  /** Receives keys while a command runs (a question, a full-screen program). */
  private program: ((key: string) => void) | null = null;
  private cwd: string;
  /** The port this shell's server holds. */
  private port: number | null = null;

  constructor(
    private readonly kind: TerminalKind,
    cwd: string,
    private readonly nonce: string,
    private readonly host: ShellHost,
    /** For an SSH session: `user@machine`. */
    private readonly remote: string | null = null,
  ) {
    this.cwd = resolve(HOME, cwd) ?? HOME;
  }

  get atPrompt(): boolean {
    return this.state === "prompt";
  }

  start(): void {
    this.host.data("\x1b[?2004h");
    if (this.kind !== "cmd") this.mark7717("F", "box");
    this.prompt();
  }

  dispose(): void {
    if (this.timer) clearTimeout(this.timer);
    this.timer = null;
    this.program = null;
    this.release();
  }

  private release(): void {
    if (this.port !== null) freePort(this.port);
    this.port = null;
  }

  /** Ends what runs, as ending the process tree would. */
  endRunning(): boolean {
    if (this.state !== "running") return false;
    this.stop();
    return true;
  }

  /** Text handed over by the input box: shown after the prompt, then run. */
  submit(text: string): void {
    this.host.data(`${text.replace(/\n/g, "\r\n")}\r\n`);
    this.line = "";
    this.run(text);
  }

  /** Text placed on the line without running it. */
  insert(text: string): void {
    for (const key of text.replace(/\n/g, " ")) this.type(key);
  }

  /** Keys typed directly. */
  write(data: string): void {
    const keys = data.replace(/\x1b\[20[01]~/g, "").replace(/\x1b(\[[0-9;?]*[A-Za-z~]|O[A-Za-z])/g, "");
    for (const key of keys) {
      if (this.state === "prompt") this.type(key);
      else if (key === "\x03") this.stop();
      else this.program?.(key);
    }
  }

  private type(key: string): void {
    if (key === "\r") {
      const text = this.line;
      this.line = "";
      this.host.data("\r\n");
      this.run(text);
    } else if (key === "\x7f" || key === "\b") {
      if (!this.line) return;
      this.line = this.line.slice(0, -1);
      this.host.data("\b \b");
    } else if (key === "\x03") {
      this.line = "";
      this.host.data("^C\r\n");
      this.prompt();
    } else if (key === "\x0c") {
      this.host.data("\x1b[H\x1b[2J");
      this.prompt();
      this.host.data(this.line);
    } else if (key >= " " || key === "\t") {
      this.line += key;
      this.host.data(key);
    }
  }

  private mark(body: string): void {
    this.host.data(`\x1b]133;${body};szp=${this.nonce}\x07`);
  }

  private mark7717(type: string, value: string): void {
    this.host.data(`\x1b]7717;${this.nonce};${type};${value}\x07`);
  }

  private posix(): string {
    const prefix = this.kind === "wsl" ? "/mnt" : "";
    return this.cwd.replace(/^([A-Za-z]):\\?/, (_, drive: string) => `${prefix}/${drive.toLowerCase()}/`).replace(/\\/g, "/").replace(/(.)\/$/, "$1");
  }

  private prompt(): void {
    if (this.remote) {
      this.mark("A");
      this.host.data(`\x1b[32;1m${this.remote}\x1b[0m:\x1b[34;1m~ $\x1b[0m `);
      this.mark("B");
      this.state = "prompt";
      this.host.change({ state: "prompt", cwd: null, shellCwd: "/home/pi", gitBranch: null, runningSince: null });
      return;
    }
    this.mark7717("W", this.cwd);
    this.mark("A");
    const cwd = this.cwd;
    const text =
      this.kind === "gitbash"
        ? `\x1b[32msam@atelier\x1b[0m \x1b[33m${this.posix()}\x1b[0m $ `
        : this.kind === "wsl"
          ? `\x1b[32;1msam@atelier\x1b[0m:\x1b[34;1m${this.posix()}\x1b[0m$ `
          : this.kind === "cmd"
            ? `${cwd}>`
            : `PS ${cwd}> `;
    this.host.data(text);
    this.mark("B");
    this.state = "prompt";
    const shellCwd = this.kind === "gitbash" || this.kind === "wsl" ? this.posix() : null;
    this.host.change({ state: "prompt", cwd, shellCwd, gitBranch: branchOf(cwd), runningSince: null });
  }

  private print(lines: string[]): void {
    this.host.data(lines.map((line) => `${line}\r\n`).join(""));
  }

  private finish(code: number): void {
    this.release();
    this.timer = null;
    this.program = null;
    if (this.kind === "cmd") this.mark("D");
    else this.mark(`D;${code}`);
    this.host.change({ exitCode: this.kind === "cmd" ? null : code });
    this.prompt();
  }

  private stop(): void {
    if (this.state !== "running" && this.state !== "fullscreen") return;
    if (this.timer) clearTimeout(this.timer);
    this.host.data("^C\r\n");
    this.finish(this.kind === "gitbash" || this.kind === "wsl" ? 130 : 1);
  }

  private run(text: string): void {
    const command = text.trim();
    if (!command) {
      this.prompt();
      return;
    }
    if (this.kind !== "cmd") {
      // Encoded as the bash integration does, so that several lines stay one mark.
      this.mark7717("E", `esc:${command.replace(/\\/g, "\\\\").replace(/\n/g, "\\n").replace(/[\x00-\x1f]/g, " ")}`);
      this.mark("C");
    }
    this.state = "running";
    this.host.change({ state: "running", runningSince: Date.now(), lastCommand: command });

    if (this.remote) return this.remoteRun(command);
    if (this.serve(command) || this.tool(command)) return;

    const [name = "", ...rest] = command.split(/\s+/);
    const argument = command.slice(name.length).trim();
    const recording = RECORDINGS[command.toLowerCase()];
    if (recording) {
      this.print(recording.lines);
      if (!recording.forever) this.finish(recording.code);
      return;
    }
    switch (name.toLowerCase()) {
      case "echo":
        this.print([argument.replace(/^(['"])(.*)\1$/, "$2")]);
        return this.finish(0);
      case "cd":
      case "set-location": {
        const typed = argument.replace(/^(\/d|--|-LiteralPath)\s+/i, "");
        const target = resolve(this.cwd, typed);
        if (!target) {
          this.print([`\x1b[31mcd: no such folder: ${typed}\x1b[0m`]);
          return this.finish(1);
        }
        this.cwd = target;
        return this.finish(0);
      }
      case "pwd":
        this.print([this.cwd]);
        return this.finish(0);
      case "ls":
      case "dir":
        this.print((list(this.cwd) ?? []).map((entry) => (entry.dir ? `\x1b[34m${entry.name}/\x1b[0m` : entry.name)));
        return this.finish(0);
      case "clear":
      case "cls":
        this.host.data("\x1b[H\x1b[2J\x1b[3J");
        return this.finish(0);
      case "help":
        this.print(["Simulated shell. Commands: echo, cd, dir, ls, pwd, clear, fail, sleep N,", "big N, ask, full, colors, git status, git diff, npm test, npm run dev,", "python app.py, claude, exit, fail notfound|scripts|port|module|git|ssh."]);
        return this.finish(0);
      case "fail":
        this.print(["\x1b[31mfail: this command always fails\x1b[0m"]);
        return this.finish(1);
      case "sleep":
        this.timer = setTimeout(() => this.finish(0), Math.min(3600, Number(rest[0]) || 1) * 1000);
        return;
      case "big":
        return this.big(Math.min(200_000, Number(rest[0]) || 1000), 1);
      case "colors":
        this.print(colourChart());
        return this.finish(0);
      case "ask":
        this.host.data("Continue? [y/N] ");
        this.program = (key) => {
          this.host.data(`${key === "\r" ? "" : key}\r\n`);
          this.finish(key.toLowerCase() === "y" ? 0 : 1);
        };
        return;
      case "full":
        this.host.data(`${ALT_ON}\x1b[H\x1b[2J\x1b[7m simulated full-screen program \x1b[0m\r\n\r\nPress q to quit.`);
        this.state = "fullscreen";
        this.host.change({ state: "fullscreen" });
        this.program = (key) => {
          if (key !== "q") return;
          this.host.data(ALT_OFF);
          this.finish(0);
        };
        return;
      case "exit":
        this.state = "exited";
        this.host.change({ state: "exited", exitCode: 0, runningSince: null });
        return this.host.exit();
      default:
        this.print([`\x1b[31m${name}: command not found\x1b[0m`]);
        return this.finish(127);
    }
  }

  /** Development servers: they hold their port until stopped, and say when it is taken. */
  private serve(command: string): boolean {
    // Project actions call the .cmd launchers (npm.cmd run dev): the same tools.
    command = command.replace(/^(npm|pnpm|yarn)\.cmd\b/i, "$1");
    const vite = /^npm run (dev|preview)\b/.test(command);
    const flask = /\bflask\b.*\brun\b/.test(command);
    if (!vite && !flask) return false;
    const port = Number(/--port[= ](\d+)/.exec(command)?.[1] ?? (vite ? 5190 : 5000));
    if (portHolder(port)) {
      this.print([vite ? `\x1b[31mError: Port ${port} is already in use\x1b[0m` : `\x1b[31mAddress already in use. Port ${port} is in use by another program.\x1b[0m`]);
      this.finish(1);
      return true;
    }
    this.port = port;
    holdPort(port, vite ? "node.exe" : "python.exe", () => this.stop());
    this.print(
      vite
        ? ["", "\x1b[90m> meteo@0.3.0 dev\x1b[0m", "\x1b[90m> vite\x1b[0m", "", "  \x1b[32;1mVITE v8.4.2\x1b[0m  \x1b[90mready in 214 ms\x1b[0m", "", `  \x1b[32m➜\x1b[0m  Local:   \x1b[36mhttp://localhost:${port}/\x1b[0m`]
        : [" * Serving Flask app 'app'", " * Debug mode: on", ` * Running on http://127.0.0.1:${port}`, "Press CTRL+C to quit"],
    );
    return true;
  }

  /** The other commands a project runs. */
  private tool(command: string): boolean {
    // Project actions call the .cmd launchers (npm.cmd run dev): the same tools.
    command = command.replace(/^(npm|pnpm|yarn)\.cmd\b/i, "$1");
    const lines = /^git add\b/.test(command)
      ? []
      : /^git commit\b/.test(command)
        ? ["[releves 4f1c2ab] releves du soir", " 3 files changed, 24 insertions(+), 3 deletions(-)"]
        : /\bpytest\b/.test(command)
      ? ["collected 4 items", "", "tests\\test_notes.py \x1b[32m....\x1b[0m", "", "\x1b[32m4 passed in 0.21s\x1b[0m"]
      : /\bpip install\b/.test(command)
        ? ["Requirement already satisfied: flask", "Requirement already satisfied: pytest"]
        : /^(npm|pnpm|yarn) install$/.test(command)
          ? ["added 42 packages in 2s"]
          : /^pio run\b/.test(command)
            ? ["Processing esp32dev (board: esp32dev)", "Building .pio\\build\\esp32dev\\firmware.bin", "\x1b[32m[SUCCESS] Took 6.20 seconds\x1b[0m"]
            : null;
    if (!lines) return false;
    this.print(lines);
    this.finish(0);
    return true;
  }

  private remoteRun(command: string): void {
    const [name, ...rest] = command.split(/\s+/);
    if (name === "exit" || name === "logout") {
      this.state = "exited";
      this.print(["logout"]);
      this.host.change({ state: "exited", exitCode: 0, runningSince: null });
      return this.host.exit();
    }
    const out: Record<string, string> = { ls: "capteurs  notes.txt", pwd: "/home/pi", uname: "Linux raspberrypi 6.12 aarch64 GNU/Linux", hostname: "raspberrypi", echo: rest.join(" ") };
    this.print([Object.hasOwn(out, name!) ? out[name!]! : `-bash: ${name}: command not found`]);
    this.finish(Object.hasOwn(out, name!) ? 0 : 127);
  }

  /** Long output arrives in pieces, so that Ctrl+C can still interrupt it. */
  private big(total: number, from: number): void {
    const to = Math.min(total, from + 499);
    this.print(Array.from({ length: to - from + 1 }, (_, i) => `line ${from + i} of ${total}`));
    if (to === total) return this.finish(0);
    this.timer = setTimeout(() => this.big(total, to + 1), 0);
  }
}
