// The main process's side of the terminal host: starts it, passes requests, notices its death.
import { MessageChannelMain, utilityProcess, type UtilityProcess, type WebContents } from "electron";
import path from "node:path";
import { CHANNEL } from "./channels";
import type { FromHost, HostConfig, HostRequests, HostSends, ToHost } from "./hostProtocol";

export class HostClient {
  private child: UtilityProcess | null = null;
  private readonly waiting = new Map<number, { resolve: (value: never) => void; reject: (error: Error) => void }>();
  private next = 0;

  constructor(
    private readonly config: () => HostConfig,
    private readonly died: () => void,
    private readonly terminal: (message: Extract<FromHost, { type: "terminal" | "terminalClosed" }>) => void = () => undefined,
  ) {}

  get running(): boolean {
    return this.child !== null;
  }

  private start(): UtilityProcess {
    if (this.child) return this.child;
    const child = utilityProcess.fork(path.join(__dirname, "host.cjs"), [], { serviceName: "szpshell-terminals", stdio: "inherit" });
    this.child = child;
    child.on("message", (message: FromHost) => {
      if (message.type !== "reply") return this.terminal(message);
      const request = this.waiting.get(message.id);
      this.waiting.delete(message.id);
      if (message.ok) request?.resolve(message.value as never);
      else request?.reject(new Error(message.error));
    });
    child.on("exit", () => {
      if (this.child !== child) return;
      this.child = null;
      for (const request of this.waiting.values()) request.reject(new Error("the terminal host stopped"));
      this.waiting.clear();
      this.died();
    });
    child.postMessage({ type: "config", config: this.config() } satisfies ToHost);
    return child;
  }

  configChanged(): void {
    this.child?.postMessage({ type: "config", config: this.config() } satisfies ToHost);
  }

  request<M extends keyof HostRequests>(method: M, ...args: HostRequests[M][0]): Promise<HostRequests[M][1]> {
    return new Promise((resolve, reject) => {
      const id = ++this.next;
      this.waiting.set(id, { resolve, reject });
      this.start().postMessage({ type: "request", id, method, args } satisfies ToHost);
    });
  }

  send<M extends keyof HostSends>(method: M, ...args: HostSends[M]): void {
    this.child?.postMessage({ type: "send", method, args } satisfies ToHost);
  }

  /** Gives this page its own data channel to the host. */
  connect(contents: WebContents): void {
    const { port1, port2 } = new MessageChannelMain();
    this.start().postMessage({ type: "port" } satisfies ToHost, [port1]);
    contents.postMessage(CHANNEL.port, null, [port2]);
  }

  /** Ends every terminal, then the host. */
  async stop(): Promise<void> {
    const child = this.child;
    if (!child) return;
    this.child = null;
    const gone = new Promise<void>((resolve) => child.once("exit", () => resolve()));
    child.postMessage({ type: "send", method: "shutdown", args: [] } satisfies ToHost);
    await Promise.race([gone, new Promise<void>((resolve) => setTimeout(resolve, 2000))]);
    child.kill();
  }
}
