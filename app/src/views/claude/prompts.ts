// The prompt library: the user's prompts and a few starters written for SZPShell.
import type { SavedPrompt } from "@szpshell/core/types";
import { t } from "../../i18n";
import { platform } from "../../platform";

const STARTERS = ["explore", "plan", "bugfix", "review", "autonomous", "report"] as const;

export function starters(): SavedPrompt[] {
  return STARTERS.map((id) => ({ id: `builtin:${id}`, title: t(`claude.starter.${id}.title`), text: t(`claude.starter.${id}.text`), tags: [t(`claude.starter.${id}.tag`)], project: null, builtin: true }));
}

export async function allPrompts(): Promise<SavedPrompt[]> {
  const own = await platform.state.prompts().catch(() => []);
  return [...own.filter((p) => !p.builtin), ...starters()];
}
