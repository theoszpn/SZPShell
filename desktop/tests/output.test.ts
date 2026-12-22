import { describe, expect, it, vi } from "vitest";
import { OutputFlow, type OutputLimits } from "../src/host/output";
import { parseDistributions } from "../src/host/profiles";

const limits: OutputLimits = { batchMs: 5, batchChars: 10, windowHigh: 20, windowLow: 5, parseHigh: 100, parseLow: 10 };

function make() {
  const sent: string[] = [];
  const calls: string[] = [];
  const flow = new OutputFlow({ send: (d) => sent.push(d), pause: () => calls.push("pause"), resume: () => calls.push("resume") }, limits);
  return { flow, sent, calls };
}

describe("output flow", () => {
  it("pauses when the window falls behind and resumes when it catches up, losing nothing", () => {
    const { flow, sent, calls } = make();
    flow.hold();
    flow.attach();
    for (let i = 0; i < 4; i++) flow.push("0123456789");
    expect(calls).toEqual(["pause"]);
    flow.ack(40);
    flow.parsed(40);
    expect(calls).toEqual(["pause", "resume"]);
    expect(sent.join("")).toBe("0123456789".repeat(4));
  });

  it("batches, holds during an attach, and sends nothing without a window", () => {
    vi.useFakeTimers();
    const { flow, sent, calls } = make();
    flow.push("lost to no window: it is on the headless screen");
    flow.hold();
    flow.push("ab");
    vi.advanceTimersByTime(10);
    expect(sent).toEqual([]);
    flow.attach();
    flow.push("c");
    flow.push("d");
    vi.advanceTimersByTime(10);
    expect(sent).toEqual(["ab", "cd"]);
    flow.detach();
    flow.push("e");
    vi.advanceTimersByTime(10);
    expect(sent).toHaveLength(2);
    expect(calls).toEqual([]);
    vi.useRealTimers();
  });

  it("lets Ctrl+C through a paused program", () => {
    const { flow, calls } = make();
    flow.push("x".repeat(101));
    flow.release();
    expect(calls).toEqual(["pause", "resume"]);
  });
});

describe("WSL distributions", () => {
  it("reads UTF-16 and leaves Docker's own out", () => {
    const output = Buffer.from("\uFEFFUbuntu\r\nDebian\r\ndocker-desktop\r\n\r\n", "utf16le");
    expect(parseDistributions(output)).toEqual(["Ubuntu", "Debian"]);
  });
});
