// A serial port shown as a terminal (SPEC 10.3): incoming bytes go through the same headless screen
// and flow control as a program's output, and what is typed is sent unchanged. The window chooses
// line endings and draws time stamps.
import { randomBytes } from "node:crypto";
import { createRequire } from "node:module";
import path from "node:path";
import { StringDecoder } from "node:string_decoder";
import { SerializeAddon } from "@xterm/addon-serialize";
import { Terminal } from "@xterm/headless";
import type { SubmitResult, TerminalSnapshot } from "@szpshell/core/api";
import type { SerialOptions, SerialPortInfo, TerminalInfo, TerminalMode } from "@szpshell/core/types";
import type * as SerialModule from "serialport";
import { OutputFlow } from "./output";
import type { SessionOwner } from "./session";

const RETRY_MS = 1000;
/** Tests only: a port that exists in memory and sends back what it receives. */
const MOCK = process.env.SZPSHELL_TEST === "1" && process.env.SZPSHELL_SERIAL_MOCK === "1";
const MOCK_PATH = "COM99";

let loaded: typeof SerialModule | null = null;

function serial(nativeDir: string): typeof SerialModule {
  if (!loaded) {
    loaded = createRequire(path.join(nativeDir, "index.js"))("serialport") as typeof SerialModule;
    if (MOCK) createMock(loaded);
  }
  return loaded;
}

const createMock = (module: typeof SerialModule) => module.SerialPortMock.binding.createPort(MOCK_PATH, { echo: true, record: false, manufacturer: "SZP test board" });

export async function serialPorts(nativeDir: string): Promise<SerialPortInfo[]> {
  const module = serial(nativeDir);
  const ports = MOCK ? await module.SerialPortMock.list() : await module.SerialPort.list();
  return ports.map((p) => {
    const maker = p.manufacturer ?? null;
    const friendly = (p as { friendlyName?: string }).friendlyName;
    return {
      path: p.path,
      name: friendly || (maker ? `${maker} (${p.path})` : p.path),
      manufacturer: maker,
      vendorId: p.vendorId ?? null,
      productId: p.productId ?? null,
    };
  });
}

interface Port {
  open(callback: (error: Error | null) => void): void;
  close(callback?: (error: Error | null) => void): void;
  write(data: Buffer): boolean;
  on(event: "data", listener: (data: Buffer) => void): void;
  on(event: "close" | "error", listener: (error?: Error | null) => void): void;
  pause(): void;
  resume(): void;
  readonly isOpen: boolean;
}

export class SerialSession {
  private readonly nonce = randomBytes(16).toString("hex");
  private readonly term: Terminal;
  private readonly serializer = new SerializeAddon();
  private readonly flow: OutputFlow;
  private port: Port | null = null;
  private decoder = new StringDecoder("utf8");
  private state: "starting" | "running" | "exited" = "starting";
  private released = false;
  private retry: ReturnType<typeof setTimeout> | null = null;
  private afterReturn = false;
  /** One "waiting" line per absence, not one per attempt. */
  private told = false;
  private paused = false;
  private cols: number;
  private rows: number;
  private title: string;
  private mode: TerminalMode;
  private notifications: boolean;
  private attaching: Array<{ reqId: string; reply: (reqId: string, snapshot: TerminalSnapshot | null) => void }> = [];
  private attachGeneration = 0;
  private readonly startedAt = Date.now();
  private disposed = false;

  constructor(
    private readonly options: { id: string; serial: SerialOptions; cols: number; rows: number; mode: TerminalMode; paneId: string | null; title: string },
    private readonly owner: SessionOwner,
  ) {
    const config = owner.config();
    this.cols = options.cols;
    this.rows = options.rows;
    this.title = options.title;
    this.mode = options.mode;
    this.notifications = config.notifications;
    this.term = new Terminal({ cols: this.cols, rows: this.rows, scrollback: config.scrollback, allowProposedApi: true });
    this.term.loadAddon(this.serializer as unknown as Parameters<Terminal["loadAddon"]>[0]);
    // What the headless terminal would answer to the board's "questions" is never sent to it.
    this.flow = new OutputFlow({
      send: (data) => owner.data(options.id, data),
      pause: () => {
        this.paused = true;
        this.port?.pause();
      },
      resume: () => {
        this.paused = false;
        this.port?.resume();
      },
    });
    this.open();
  }

  private print(data: string): void {
    if (!data || this.disposed) return;
    this.flow.push(data);
    this.term.write(data, () => this.flow.parsed(data.length));
  }

  private status(en: string, fr: string): void {
    this.print(`\r\n\x1b[2m-- ${this.owner.config().french ? fr : en} --\x1b[0m\r\n`);
    this.afterReturn = false;
  }

  /** A lone line feed goes down and back to the left, as serial monitors show it. */
  private receive(chunk: Buffer): void {
    const text = this.decoder.write(chunk);
    if (!text) return;
    const fixed = text.replace(/\r?\n/g, (found, at: number) => (found === "\r\n" || (at === 0 && this.afterReturn) ? found : "\r\n"));
    this.afterReturn = text.endsWith("\r");
    this.print(fixed);
  }

  private open(): void {
    if (this.disposed || this.released || this.port) return;
    const { path: device, baudRate, reconnect } = this.options.serial;
    let port: Port;
    try {
      const module = serial(this.owner.config().nativeDir);
      const Port = MOCK ? module.SerialPortMock : module.SerialPort;
      port = new Port({ path: device, baudRate, autoOpen: false }) as unknown as Port;
    } catch (error) {
      return this.failed(error instanceof Error ? error.message : String(error));
    }
    this.port = port;
    port.on("error", () => undefined);
    port.on("data", (data) => this.receive(data));
    port.on("close", () => {
      if (this.port !== port) return;
      this.port = null;
      if (this.disposed || this.released) return;
      this.status(`${device} disconnected`, `${device} déconnecté`);
      if (reconnect) this.wait();
      else this.end();
    });
    port.open((error) => {
      if (this.port !== port) {
        if (!error) port.close();
        return;
      }
      if (error) {
        this.port = null;
        return this.failed(error.message);
      }
      if (this.disposed || this.released) return port.close();
      this.decoder = new StringDecoder("utf8");
      this.state = "running";
      this.told = false;
      if (this.paused) port.pause();
      this.status(`${device} open at ${baudRate} baud`, `${device} ouvert à ${baudRate} bauds`);
      this.changed();
    });
  }

  private failed(reason: string): void {
    if (!this.told) {
      this.told = true;
      const clean = reason.replace(/[\u0000-\u001f\u007f-\u009f]/g, " ").slice(0, 200);
      this.status(`${this.options.serial.path} cannot be opened: ${clean}`, `impossible d’ouvrir ${this.options.serial.path} : ${clean}`);
    }
    if (this.options.serial.reconnect) this.wait();
    else this.end();
  }

  private wait(): void {
    this.state = "starting";
    this.changed();
    if (this.retry) clearTimeout(this.retry);
    this.retry = setTimeout(() => {
      this.retry = null;
      this.open();
    }, RETRY_MS);
  }

  private end(): void {
    this.state = "exited";
    this.changed();
  }

  /** True when the port is now as asked. */
  release(release: boolean): boolean {
    if (this.disposed) return false;
    if (release === this.released) return true;
    this.released = release;
    if (this.retry) clearTimeout(this.retry);
    this.retry = null;
    if (release) {
      const port = this.port;
      this.port = null;
      if (port?.isOpen) port.close();
      this.state = "starting";
      this.status("port released", "port libéré");
      this.changed();
    } else {
      this.told = false;
      this.state = "starting";
      this.changed();
      this.open();
    }
    return true;
  }

  write(data: string): void {
    if (this.state !== "running" || !this.port?.isOpen) return;
    if (data.includes("\x03")) this.flow.release();
    if (MOCK && data.startsWith("!unplug")) return this.unplug();
    this.port.write(Buffer.from(data, "utf8"));
  }

  /** Tests only: the board resets, and comes back a moment later. */
  private unplug(): void {
    const module = serial(this.owner.config().nativeDir);
    const port = this.port;
    module.SerialPortMock.binding.reset();
    port?.close();
    setTimeout(() => createMock(module), 1500);
  }

  paste(text: string): void {
    this.write(text);
  }

  submit(): Promise<SubmitResult> {
    return Promise.resolve({ ok: false, reason: this.state === "exited" ? "exited" : "not-at-prompt" });
  }

  info(): TerminalInfo {
    return {
      id: this.options.id,
      kind: "serial",
      profileId: "serial",
      title: this.title,
      cwd: null,
      shellCwd: null,
      gitBranch: null,
      mode: this.mode,
      state: this.state,
      integration: "none",
      exactInput: false,
      bracketedPaste: false,
      cols: this.cols,
      rows: this.rows,
      startedAt: this.startedAt,
      runningSince: null,
      lastCommand: null,
      exitCode: null,
      claudeSessionId: null,
      paneId: this.options.paneId,
      notifications: this.notifications,
    };
  }

  private changed(): void {
    if (!this.disposed) this.owner.info(this.info());
  }

  get busy(): boolean {
    return false;
  }

  attach(reqId: string, reply: (reqId: string, snapshot: TerminalSnapshot | null) => void): void {
    this.attaching.push({ reqId, reply });
    if (this.attaching.length > 1) return;
    const generation = this.attachGeneration;
    this.flow.hold();
    this.term.write("", () => {
      if (generation !== this.attachGeneration || this.disposed) return;
      const snapshot: TerminalSnapshot = { info: this.info(), screen: this.serializer.serialize(), blocks: [], nonce: this.nonce };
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

  resize(cols: number, rows: number): void {
    if (cols === this.cols && rows === this.rows) return;
    this.cols = cols;
    this.rows = rows;
    this.term.resize(cols, rows);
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

  clear(): void {
    this.term.write("", () => this.term.clear());
  }

  rename(title: string): void {
    this.title = title;
    this.changed();
  }

  setClaudeSession(): void {
    /* never a Claude Code session */
  }

  dispose(): Promise<void> {
    if (this.disposed) return Promise.resolve();
    this.disposed = true;
    for (const waiting of this.attaching.splice(0)) waiting.reply(waiting.reqId, null);
    if (this.retry) clearTimeout(this.retry);
    this.flow.detach();
    const port = this.port;
    this.port = null;
    this.term.dispose();
    return port?.isOpen ? new Promise((resolve) => port.close(() => resolve())) : Promise.resolve();
  }
}
