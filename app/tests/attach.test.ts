import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { attachWhenReady } from "../src/terminal/attach";

beforeEach(() => void vi.useFakeTimers());
afterEach(() => void vi.useRealTimers());

describe("attaching to a terminal", () => {
  it("asks again while the host does not know the terminal yet", async () => {
    const attach = vi.fn<() => Promise<string | null>>().mockResolvedValueOnce(null).mockRejectedValueOnce(new Error("busy")).mockResolvedValue("screen");
    const answer = attachWhenReady(attach, () => false);
    await vi.runAllTimersAsync();
    expect(await answer).toBe("screen");
    expect(attach).toHaveBeenCalledTimes(3);
  });

  it("gives up in the end, and at once when the terminal is gone", async () => {
    const never = vi.fn(async () => null);
    const answer = attachWhenReady(never, () => false);
    await vi.runAllTimersAsync();
    expect(await answer).toBeNull();
    expect(never).toHaveBeenCalledTimes(9);

    const gone = vi.fn(async () => null);
    expect(await attachWhenReady(gone, () => true)).toBeNull();
    expect(gone).toHaveBeenCalledTimes(1);
  });
});
