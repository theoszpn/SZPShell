// What the system tells the window: the global shortcut of the quick terminal.
import { create } from "zustand";
import { platform } from "../platform";
import { useQuick } from "./quick";
import { currentCapabilities, useSettings } from "./settings";
import { useTerminals } from "./terminals";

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
  // A folder the user moved to is one he visited (SPEC 7.4): the Folders panel lists it as recent.
  useTerminals.subscribe((state, before) => {
    if (state.infos === before.infos) return;
    for (const [id, info] of Object.entries(state.infos)) {
      const was = before.infos[id]?.cwd;
      // A folder of another machine is none of this computer's.
      if (was && info.cwd && info.cwd !== was && info.kind !== "ssh") platform.files.visited(info.cwd);
    }
  });
}
