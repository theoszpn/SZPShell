// The private pipe PowerShell reads the box text from. It gives the text only once, and only
// while one is waiting.
import { randomBytes } from "node:crypto";
import net from "node:net";

export class InputPipe {
  readonly name = `szp-${randomBytes(16).toString("hex")}`;
  private readonly server: net.Server;
  private pending: { text: string; done: (read: boolean) => void } | null = null;

  constructor() {
    this.server = net.createServer((socket) => {
      socket.on("error", () => undefined);
      const waiting = this.pending;
      this.pending = null;
      socket.end(Buffer.from(waiting?.text ?? "", "utf8"));
      waiting?.done(true);
    });
    this.server.on("error", () => undefined);
    // Only PowerShell reads it, and only Windows has named pipes (elsewhere this would be a file).
    if (process.platform === "win32") this.server.listen(`\\\\.\\pipe\\${this.name}`);
  }

  get busy(): boolean {
    return this.pending !== null;
  }

  /** Resolves true once the shell has read the text, false if it never came (then nobody can). */
  offer(text: string, timeoutMs: number): Promise<boolean> {
    this.pending?.done(false);
    return new Promise((resolve) => {
      const timer = setTimeout(() => {
        this.pending = null;
        resolve(false);
      }, timeoutMs);
      this.pending = {
        text,
        done: (read) => {
          clearTimeout(timer);
          resolve(read);
        },
      };
    });
  }

  close(): void {
    this.pending?.done(false);
    this.pending = null;
    this.server.close();
  }
}
