// The life of a running recipe (SPEC 10.1): one step at a time, stopping at the first failure.
import type { BlockState } from "@szpshell/core/types";
import { findParts } from "@szpshell/core/commands/parts";

export interface RecipeRun {
  steps: string[];
  /** Index of the step running or waiting. */
  step: number;
  phase: "running" | "ask" | "failed" | "done" | "stopped";
}

export type RecipeEvent = { type: "ended"; state: BlockState } | { type: "continue" } | { type: "stop" } | { type: "refused" };

export const startRecipe = (steps: string[]): RecipeRun => ({ steps, step: 0, phase: steps.length ? "running" : "done" });

const advance = (run: RecipeRun): RecipeRun => (run.step + 1 >= run.steps.length ? { ...run, phase: "done" } : { ...run, step: run.step + 1, phase: "running" });

export function recipeNext(run: RecipeRun, event: RecipeEvent): RecipeRun {
  if (run.phase === "done" || run.phase === "stopped" || run.phase === "failed") return run;
  if (event.type === "stop") return { ...run, phase: "stopped" };
  if (event.type === "refused") return { ...run, phase: "stopped" };
  if (event.type === "continue") return run.phase === "ask" ? advance(run) : run;
  if (run.phase !== "running") return run;
  if (event.state === "ok") return advance(run);
  // Command Prompt reports no exit code: only the user can say.
  if (event.state === "unknown") return run.step + 1 >= run.steps.length ? { ...run, phase: "done" } : { ...run, phase: "ask" };
  if (event.state === "running") return run;
  return { ...run, phase: "failed" };
}

/** The distinct `<parts>` of all steps, in order of appearance. */
export function recipeParts(steps: string[]): string[] {
  return [...new Set(steps.flatMap((step) => findParts(step).map((p) => p.name)))];
}

export function fillParts(step: string, values: Record<string, string>): string {
  let text = step;
  // From the end, so that earlier positions stay right.
  for (const part of findParts(step).reverse()) text = text.slice(0, part.start) + (values[part.name] ?? `<${part.name}>`) + text.slice(part.end);
  return text;
}
