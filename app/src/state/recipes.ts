// A recipe running in a terminal (SPEC 10.1): each step is its own block; the next starts when the
// previous ended well.
import type { Block } from "@szpshell/core/types";
import { create } from "zustand";
import { recipeNext, startRecipe, type RecipeEvent, type RecipeRun } from "../lib/recipe";
import { existingController } from "../terminal/registry";
import { submitTo, whenReady } from "./active";
import { useTerminals } from "./terminals";

export interface Running extends RecipeRun {
  title: string;
  paneId: string;
}

interface Recipes {
  /** By terminal. */
  runs: Record<string, Running>;
  run: (paneId: string, terminalId: string, title: string, steps: string[]) => void;
  send: (terminalId: string, event: RecipeEvent) => void;
  dismiss: (terminalId: string) => void;
}

export const useRecipes = create<Recipes>((set, get) => {
  /** Waits for the block the step opened to be over. */
  const ended = (terminalId: string, before: string | undefined) =>
    new Promise<Block | null>((resolve) => {
      const look = () => {
        const state = useTerminals.getState();
        if (!state.infos[terminalId] || state.infos[terminalId]!.state === "exited") return done(null);
        const last = state.blocks[terminalId]?.at(-1);
        if (last && last.id !== before && last.state !== "running") done(last);
      };
      const unsubscribe = useTerminals.subscribe(look);
      const done = (block: Block | null) => {
        unsubscribe();
        resolve(block);
      };
      look();
    });

  const drive = async (terminalId: string) => {
    const current = get().runs[terminalId];
    if (!current || current.phase !== "running") return;
    const ready = await whenReady(current.paneId);
    if (get().runs[terminalId]?.phase !== "running") return;
    if (!ready) return get().send(terminalId, { type: "stop" });
    const before = existingController(terminalId)?.blocks?.blocks().at(-1)?.id;
    if (!(await submitTo(ready.info, current.steps[current.step]!))) return get().send(terminalId, { type: "refused" });
    const block = await ended(terminalId, before);
    if (get().runs[terminalId]?.step !== current.step) return;
    get().send(terminalId, block ? { type: "ended", state: block.state } : { type: "stop" });
  };

  return {
    runs: {},
    run(paneId, terminalId, title, steps) {
      set((s) => ({ runs: { ...s.runs, [terminalId]: { ...startRecipe(steps), title, paneId } } }));
      void drive(terminalId);
    },
    send(terminalId, event) {
      const current = get().runs[terminalId];
      if (!current) return;
      const next = { ...current, ...recipeNext(current, event) };
      set((s) => ({ runs: { ...s.runs, [terminalId]: next } }));
      // Stop also stops what the current step is doing.
      if (event.type === "stop" && useTerminals.getState().infos[terminalId]?.state === "running") existingController(terminalId)?.interrupt();
      if (next.phase === "running" && (next.step !== current.step || current.phase === "ask")) void drive(terminalId);
    },
    dismiss: (terminalId) =>
      set((s) => {
        const { [terminalId]: _gone, ...runs } = s.runs;
        return { runs };
      }),
  };
});
