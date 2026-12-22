// Watches a terminal's output for marks and mode changes. Chunks may be cut anywhere, so this is a
// state machine that keeps its place between them. It never alters the data: the caller passes the
// same chunk on unchanged.
import type { Mark } from "../types";
import { MAX_MARK_PAYLOAD, parseMark } from "./marks";

/** `end` is the offset in the current chunk just after the sequence (bytes for byte input). */
export type StreamEvent =
  | { type: "mark"; mark: Mark; end: number }
  | { type: "alt-screen"; on: boolean; end: number }
  | { type: "bracketed-paste"; on: boolean; end: number };

type State = "ground" | "escape" | "csi" | "osc" | "osc-escape";

const MAX_CSI = 64;

/** Bytes as one character each: every byte that matters to the syntax is ASCII. */
function latin1(bytes: Uint8Array): string {
  let out = "";
  for (let i = 0; i < bytes.length; i += 0x8000) out += String.fromCharCode(...bytes.subarray(i, i + 0x8000));
  return out;
}

export class StreamScanner {
  private state: State = "ground";
  private csi = "";
  private osc: string[] = [];
  private oscLength = 0;
  private bytes = false;
  /** Marks that did not carry the terminal's value. */
  forged = 0;

  constructor(private readonly nonce: string) {}

  /** Characters held between chunks (bounded, whatever a program prints). */
  get held(): number {
    return this.oscLength + this.csi.length;
  }

  /** Feed one terminal either text or bytes, not both. */
  push(chunk: string | Uint8Array): StreamEvent[] {
    this.bytes = typeof chunk !== "string";
    const text = typeof chunk === "string" ? chunk : latin1(chunk);
    const events: StreamEvent[] = [];
    let i = 0;
    while (i < text.length) {
      if (this.state === "ground") {
        const at = text.indexOf("\x1b", i);
        if (at < 0) break;
        this.state = "escape";
        i = at + 1;
      } else if (this.state === "osc") {
        i = this.readOsc(text, i, events);
      } else {
        this.step(text[i]!, i + 1, events);
        i++;
      }
    }
    return events;
  }

  private readOsc(text: string, from: number, events: StreamEvent[]): number {
    let i = from;
    for (; i < text.length; i++) {
      const c = text.charCodeAt(i);
      // BEL, ESC, CAN and SUB end the string.
      if (c === 0x07 || c === 0x1b || c === 0x18 || c === 0x1a) break;
    }
    this.keep(text.slice(from, i));
    if (i >= text.length) return i;
    const end = text[i]!;
    if (end === "\x07") this.finishOsc(i + 1, events);
    else if (end === "\x1b") this.state = "osc-escape";
    else this.reset();
    return i + 1;
  }

  private keep(part: string): void {
    if (!part) return;
    this.oscLength += part.length;
    // A string that never ends is abandoned: the rest is read as ordinary output.
    if (this.oscLength > MAX_MARK_PAYLOAD) this.reset();
    else this.osc.push(part);
  }

  private step(c: string, end: number, events: StreamEvent[]): void {
    if (this.state === "osc-escape") {
      if (c === "\\") this.finishOsc(end, events);
      else {
        // The ESC started a new sequence and cut the string short.
        this.reset();
        this.state = "escape";
        this.step(c, end, events);
      }
    } else if (this.state === "escape") {
      if (c === "]") {
        this.reset();
        this.state = "osc";
      } else if (c === "[") {
        this.state = "csi";
        this.csi = "";
      } else if (c === "c") {
        // Full reset: both modes are off again.
        this.state = "ground";
        events.push({ type: "alt-screen", on: false, end }, { type: "bracketed-paste", on: false, end });
      } else if (c !== "\x1b") this.state = "ground";
    } else if (this.state === "csi") {
      const code = c.charCodeAt(0);
      if (c === "\x1b") this.state = "escape";
      else if (code >= 0x40 && code <= 0x7e) this.finishCsi(c, end, events);
      else if (this.csi.length >= MAX_CSI || code === 0x18 || code === 0x1a) this.reset();
      else if (code >= 0x20) this.csi += c;
    }
  }

  private finishCsi(final: string, end: number, events: StreamEvent[]): void {
    const csi = this.csi;
    this.reset();
    if (!csi.startsWith("?") || (final !== "h" && final !== "l")) return;
    const on = final === "h";
    for (const mode of csi.slice(1).split(";")) {
      if (mode === "1049" || mode === "1047" || mode === "47") events.push({ type: "alt-screen", on, end });
      else if (mode === "2004") events.push({ type: "bracketed-paste", on, end });
    }
  }

  private finishOsc(end: number, events: StreamEvent[]): void {
    let payload = this.osc.join("");
    this.reset();
    if (!payload.startsWith("133;") && !payload.startsWith("7717;")) return;
    if (this.bytes) payload = new TextDecoder().decode(Uint8Array.from(payload, (ch) => ch.charCodeAt(0)));
    const parsed = parseMark(payload, this.nonce);
    if (parsed.kind === "forged") this.forged++;
    else if (parsed.kind === "mark") events.push({ type: "mark", mark: parsed.mark, end });
  }

  private reset(): void {
    this.state = "ground";
    this.csi = "";
    this.osc = [];
    this.oscLength = 0;
  }
}
