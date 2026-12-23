import { describe, expect, it } from "vitest";
import { foldPlan, isRefusal, type FoldFacts } from "../src/terminal/blocks/foldPlan";

const every: FoldFacts[] = Array.from({ length: 32 }, (_, n) => ({
  folded: !!(n & 1),
  atPrompt: !!(n & 2),
  inScrollback: !!(n & 4),
  unfoldSafe: !!(n & 8),
  cmd: !!(n & 16),
}));

describe("the fold button", () => {
  it("never refuses a folded block, in any shell or state", () => {
    for (const facts of every.filter((f) => f.folded)) expect(isRefusal(foldPlan(facts)), JSON.stringify(facts)).toBe(false);
  });

  it("unfolds a cmd block in place even when it is on screen", () => {
    expect(foldPlan({ folded: true, atPrompt: true, inScrollback: false, unfoldSafe: true, cmd: true })).toBe("unfold");
  });

  it("opens the side view when the terminal is busy or unfolding would lose lines", () => {
    expect(foldPlan({ folded: true, atPrompt: false, inScrollback: true, unfoldSafe: true, cmd: false })).toBe("side");
    expect(foldPlan({ folded: true, atPrompt: true, inScrollback: true, unfoldSafe: false, cmd: true })).toBe("side");
  });

  it("folds an unfolded block as before", () => {
    const facts = { folded: false, atPrompt: true, inScrollback: false, unfoldSafe: false, cmd: true };
    expect(foldPlan(facts)).toBe("cmd");
    expect(foldPlan({ ...facts, cmd: false })).toBe("clear-then-fold");
    expect(foldPlan({ ...facts, inScrollback: true })).toBe("fold");
    expect(foldPlan({ ...facts, atPrompt: false })).toBe("not-at-prompt");
  });
});
