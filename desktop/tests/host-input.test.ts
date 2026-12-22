// The order of what reaches a terminal's program, and where a shell may start.
import { describe, expect, it } from "vitest";
import { startingFolder } from "../src/host/folder";
import { InputQueue } from "../src/host/inputQueue";

const later = () => new Promise((resolve) => setTimeout(resolve, 5));

describe("the input queue", () => {
  it("runs at once when idle", () => {
    const out: string[] = [];
    new InputQueue().push(() => void out.push("a"));
    expect(out).toEqual(["a"]);
  });

  it("lets nothing overtake a step that writes in two goes, or what waits behind a hold", async () => {
    const queue = new InputQueue();
    const out: string[] = [];
    const write = (text: string) => () => void out.push(text);
    queue.hold();
    queue.push(write("key"));
    queue.push(async () => {
      out.push("clear");
      await later();
      out.push("line");
    });
    queue.push(write("ctrl-c"));
    queue.first(write("older"));
    expect(out).toEqual([]);
    queue.release();
    queue.push(write("after"));
    await later();
    await later();
    expect(out).toEqual(["older", "key", "clear", "line", "ctrl-c", "after"]);
  });

  it("queues what a step pushes behind it, and goes on after one that fails", async () => {
    const queue = new InputQueue();
    const out: string[] = [];
    queue.push(() => {
      queue.push(() => void out.push("second"));
      out.push("first");
    });
    queue.push(() => Promise.reject(new Error("expected by the test")));
    queue.push(() => {
      throw new Error("expected by the test");
    });
    queue.push(() => void out.push("third"));
    await later();
    expect(out).toEqual(["first", "second", "third"]);
  });
});

describe("the folder of a new terminal", () => {
  const exists = (folder: string) => ["C:\\asked", "C:\\start", "C:\\home"].includes(folder);
  const start = (asked: string | null | undefined, first: string | null = "C:\\start") => startingFolder(asked, [first, "C:\\home"], "C:\\home", exists);

  it("uses the folder asked for", () => expect(start("C:\\asked")).toBe("C:\\asked"));
  it("refuses a folder asked for that is missing: never another one", () => expect(() => start("C:\\gone")).toThrow("folder-not-found"));
  it("falls back only when none was asked for", () => {
    expect([start(null), start(undefined), start(""), start(null, "C:\\gone"), start(null, null)]).toEqual(["C:\\start", "C:\\start", "C:\\start", "C:\\home", "C:\\home"]);
  });
});
