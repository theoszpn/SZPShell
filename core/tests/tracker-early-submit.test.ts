import { describe, expect, it } from "vitest";
import { BlockTracker } from "../src/shell/tracker";
import type { Mark } from "../src/types";

// A new terminal's window can submit (a project's Start) before it has read the shell's first prompt:
// the host says "at the prompt" at once, the output follows in batches.
describe("a submit before the first mark was read", () => {
  for (const kind of ["zsh", "bash", "powershell"] as const) {
    it(`${kind}: one block, and no grey one left by the prompt read afterwards`, () => {
      const tracker = new BlockTracker({ terminalId: "t", kind });
      tracker.submitted("npm run dev", 1);
      const marks: Mark[] = [{ type: "prompt-start" }, { type: "prompt-end" }, { type: "command-text", text: "npm run dev" }, { type: "output-start" }, { type: "command-end", exitCode: 0 }];
      for (const mark of marks) tracker.apply(mark, 0, 2);
      expect(tracker.blocks.map((b) => [b.command, b.state])).toEqual([["npm run dev", "ok"]]);
    });
  }
});
