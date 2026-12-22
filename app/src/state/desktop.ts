// What the system tells the window: the global shortcut of the quick terminal.
import { t } from "../i18n";
import { platform } from "../platform";
import { useQuick } from "./quick";
import { useSettings } from "./settings";
import { useUi } from "./ui";

/** Registers the chord in force, and says so when another program already holds it. */
export async function applyQuickTerminal(): Promise<"taken" | "invalid" | null> {
  const { enabled, chord } = useSettings.getState().settings.quickTerminal;
  const result = await platform.system.setQuickTerminal(enabled, chord).catch(() => ({ ok: false as const, reason: "invalid" as const }));
  if (result.ok) return null;
  const reason = result.reason ?? "invalid";
  useUi.getState().fail(t(`quick.${reason}`, { chord }));
  return reason;
}

export function connectDesktop(): void {
  platform.system.onQuickTerminal(() => void useQuick.getState().toggle());
}
