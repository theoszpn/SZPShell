// Output on its way out of a pty: batched for the window, and held back when the window or the
// headless terminal cannot keep up. Nothing is ever dropped: the program is made to wait.

export interface OutputLimits {
  batchMs: number;
  batchChars: number;
  /** Characters sent and not yet drawn by the window. */
  windowHigh: number;
  windowLow: number;
  /** Characters not yet read by the headless terminal. */
  parseHigh: number;
  parseLow: number;
}

export const LIMITS: OutputLimits = {
  batchMs: 10,
  batchChars: 64 * 1024,
  windowHigh: 600_000,
  windowLow: 150_000,
  parseHigh: 1_000_000,
  parseLow: 200_000,
};

export interface OutputTarget {
  send(data: string): void;
  pause(): void;
  resume(): void;
}

export class OutputFlow {
  private batch = "";
  private timer: ReturnType<typeof setTimeout> | null = null;
  private unacked = 0;
  private unparsed = 0;
  private attached = false;
  /** True between an attach request and its snapshot: output is kept, not sent. */
  private holding = false;
  paused = false;

  constructor(
    private readonly target: OutputTarget,
    private readonly limits: OutputLimits = LIMITS,
  ) {}

  /** New output from the pty. */
  push(data: string): void {
    this.unparsed += data.length;
    if (this.attached || this.holding) {
      this.batch += data;
      if (this.batch.length >= this.limits.batchChars) this.flush();
      else this.timer ??= setTimeout(() => this.flush(), this.limits.batchMs);
    }
    this.check();
  }

  parsed(chars: number): void {
    this.unparsed = Math.max(0, this.unparsed - chars);
    this.check();
  }

  ack(chars: number): void {
    this.unacked = Math.max(0, this.unacked - chars);
    this.check();
  }

  /** What is batched so far is in the snapshot being taken. */
  hold(): void {
    this.attached = false;
    this.holding = true;
    this.batch = "";
    this.unacked = 0;
  }

  /** The snapshot was sent: what came after it follows. */
  attach(): void {
    this.holding = false;
    this.attached = true;
    this.flush();
    this.check();
  }

  /** No window any more: the program must not wait for it. */
  detach(): void {
    this.holding = this.attached = false;
    this.batch = "";
    this.unacked = 0;
    this.check();
  }

  flush(): void {
    if (this.timer) clearTimeout(this.timer);
    this.timer = null;
    if (!this.attached || !this.batch) return;
    const data = this.batch;
    this.batch = "";
    this.unacked += data.length;
    this.target.send(data);
    this.check();
  }

  /** Ctrl+C must get through at once: let the program run until the next measure. */
  release(): void {
    if (!this.paused) return;
    this.paused = false;
    this.target.resume();
  }

  private check(): void {
    const full = this.unacked > this.limits.windowHigh || this.unparsed > this.limits.parseHigh;
    if (!this.paused && full) {
      this.paused = true;
      this.target.pause();
    } else if (this.paused && this.unacked <= this.limits.windowLow && this.unparsed <= this.limits.parseLow) {
      this.paused = false;
      this.target.resume();
    }
  }
}
