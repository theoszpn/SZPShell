// The steps of the welcome. Claude Code is asked about only where it is installed.
export type WelcomeStep = "language" | "theme" | "terminal" | "claude";

export function welcomeSteps(claudeInstalled: boolean): WelcomeStep[] {
  return claudeInstalled ? ["language", "theme", "terminal", "claude"] : ["language", "theme", "terminal"];
}

/** The step `by` further on, staying within the list; a step no longer listed counts as the last. */
export function moveStep(steps: WelcomeStep[], current: WelcomeStep, by: 1 | -1): WelcomeStep {
  const at = steps.indexOf(current);
  const from = at < 0 ? steps.length - 1 : at;
  return steps[Math.min(steps.length - 1, Math.max(0, from + by))]!;
}
