// A pretend board on COM7: it prints readings, answers what is sent, and lets go of its port on request.
import type { SerialPortInfo } from "@szpshell/core/types";
import type { ShellHost } from "./fakeShell";
import type { Program } from "./program";

export const SERIAL_PORTS: SerialPortInfo[] = [{ path: "COM7", name: "USB-SERIAL CH340 (COM7)", manufacturer: "wch.cn", vendorId: "1a86", productId: "7523" }];

const EVERY = 1000;
/** How long the board takes to come back after a reset. */
const BOOT = 1200;

export class SerialProgram implements Program {
  readonly atPrompt = false;
  private timer: ReturnType<typeof setInterval> | null = null;
  private boot: ReturnType<typeof setTimeout> | null = null;
  private count = 0;
  private typed = "";

  constructor(private readonly host: ShellHost) {}

  start(): void {
    this.host.change({ state: "running" });
    this.host.data("rst:0x1 (POWERON_RESET),boot:0x13\r\nGarden sensor ready\r\n");
    this.talk();
  }

  private talk(): void {
    this.timer = setInterval(() => {
      this.count++;
      this.host.data(`temp=${(20 + (this.count % 7) / 3).toFixed(1)} C  soil=${38 + (this.count % 5)} %\r\n`);
    }, EVERY);
  }

  release(release: boolean): void {
    this.dispose();
    if (release) return;
    // Taken back: the board has just been reset, as after an upload.
    this.host.change({ state: "starting" });
    this.boot = setTimeout(() => this.start(), BOOT);
  }

  write(data: string): void {
    this.typed += data;
    if (!/[\r\n]$/.test(data)) return;
    const line = this.typed.replace(/[\r\n]+$/, "");
    this.typed = "";
    this.host.data(`> ${line}\r\nok\r\n`);
  }

  submit(): void {}
  insert(): void {}

  dispose(): void {
    if (this.timer) clearInterval(this.timer);
    if (this.boot) clearTimeout(this.boot);
    this.timer = this.boot = null;
  }
}
