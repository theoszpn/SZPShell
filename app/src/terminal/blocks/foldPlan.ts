// What the fold button of a block does right now. A folded block has no refusal: its output can always
// be seen, in place when the window can be rebuilt exactly, beside the terminal otherwise.

export interface FoldFacts {
  folded: boolean;
  /** The shell waits at its prompt, on the normal screen. */
  atPrompt: boolean;
  /** The block has entirely left the visible screen. */
  inScrollback: boolean;
  /** Putting the lines back keeps everything: nothing below the cursor, nothing pushed out of the scrollback. */
  unfoldSafe: boolean;
  /** cmd has no key to clear its screen. */
  cmd: boolean;
}

export type FoldPlan = "fold" | "clear-then-fold" | "unfold" | "side" | "not-at-prompt" | "cmd";

export function foldPlan(facts: FoldFacts): FoldPlan {
  // Unfolding only adds lines above the prompt, which keeps its row of the screen: the row ConPTY
  // knows. So it needs no clear key, on screen or not, in any shell.
  if (facts.folded) return facts.atPrompt && facts.unfoldSafe ? "unfold" : "side";
  if (!facts.atPrompt) return "not-at-prompt";
  if (facts.inScrollback) return "fold";
  return facts.cmd ? "cmd" : "clear-then-fold";
}

export const isRefusal = (plan: FoldPlan): plan is "not-at-prompt" | "cmd" => plan === "not-at-prompt" || plan === "cmd";
