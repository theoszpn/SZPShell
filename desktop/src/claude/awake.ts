// Keeps the computer awake (SPEC 8.7), for two reasons that are independent: the window asked, or a
// night session hosted here is at work. The second one needs no window.

export interface Blocker {
  start(): number;
  stop(id: number): void;
}

export class AwakeGuard {
  private asked = false;
  private working = false;
  /** A night session was at work since the last release: its end gets a grace period. */
  private worked = false;
  private blocker: number | null = null;
  private timer: ReturnType<typeof setTimeout> | null = null;

  constructor(
    private readonly power: Blocker,
    private readonly graceMs: number,
  ) {}

  /** The blocker's real state. */
  get held(): boolean {
    return this.blocker !== null;
  }

  /** The window's wish. It cannot take the blocker from a night session, nor cut its grace short. */
  ask(on: boolean): boolean {
    this.asked = on;
    if (on && !this.working) {
      this.worked = false;
      this.cancel();
    }
    this.apply();
    return this.held;
  }

  /** Whether some hosted night session is starting, working, asking or waiting for its limit. */
  update(working: boolean): void {
    this.working = working;
    if (working) {
      this.worked = true;
      this.cancel();
    } else if (this.worked) {
      this.timer ??= setTimeout(() => {
        this.timer = null;
        this.worked = false;
        this.asked = false;
        this.apply();
      }, this.graceMs);
    }
    this.apply();
  }

  /** Whether night work has been seen since the last release, to be given back to `retract`. */
  get hasWorked(): boolean {
    return this.worked;
  }

  /** A session that counted as work never started: unlike work that ends, it earns no grace period. */
  retract(working: boolean, workedBefore: boolean): void {
    if (working || workedBefore) return this.update(working);
    this.working = this.worked = false;
    this.cancel();
    this.apply();
  }

  dispose(): void {
    this.asked = this.working = this.worked = false;
    this.cancel();
    this.apply();
  }

  private cancel(): void {
    if (this.timer) clearTimeout(this.timer);
    this.timer = null;
  }

  private apply(): void {
    const wanted = this.asked || this.working || this.timer !== null;
    if (wanted) this.blocker ??= this.power.start();
    else if (this.blocker !== null) {
      this.power.stop(this.blocker);
      this.blocker = null;
    }
  }
}
