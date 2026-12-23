// What the system tells the window: the global shortcut of the quick terminal.
import { create } from "zustand";
import { platform } from "../platform";
import { useQuick } from "./quick";
import { currentCapabilities, useSettings } from "./settings";

/** Why the chord in force is not registered. Settings says it beside the shortcut: never over a terminal. */
export const useQuickProblem = create<{ problem: { reason: "taken" | "invalid"; chord: string } | null }>(() => ({ problem: null }));

export async function applyQuickTerminal(): Promise<"taken" | "invalid" | null> {
  if (!currentCapabilities().quickTerminal) return null;
  const { enabled, chord } = useSettings.getState().settings.quickTerminal;
  const result = await platform.system.setQuickTerminal(enabled, chord).catch(() => ({ ok: false as const, reason: "invalid" as const }));
  const reason = result.ok ? null : (result.reason ?? "invalid");
  useQuickProblem.setState({ problem: reason ? { reason, chord } : null });
  return reason;
}

export function connectDesktop(): void {
  platform.system.onQuickTerminal(() => void useQuick.getState().toggle());
}
