// Every action the palette can do: the shortcuts, and what has none.
import { t } from "../../i18n";
import type { PaletteItem } from "../../lib/palette";
import { isMac } from "../../lib/os";
import { chordsOf, chordText, shortcutList } from "../../shortcuts";
import { useClaude } from "../../state/claude";
import { useModals } from "../../state/modals";
import { useQuick } from "../../state/quick";
import { currentCapabilities, useSettings } from "../../state/settings";
import { useUi } from "../../state/ui";
import { runShortcut } from "../../shell/useShortcuts";
import { openClaude } from "../../shell/openClaude";

export function actionItems(): Array<{ item: PaletteItem; run: () => unknown }> {
  const chords = chordsOf(useSettings.getState().settings.shortcuts);
  const action = (id: string, title: string, run: () => unknown, shortcut?: string, words?: string) => ({ item: { id: `action-${id}`, group: "action" as const, title, ...(shortcut ? { shortcut } : {}), ...(words ? { words } : {}) }, run });
  const capabilities = currentCapabilities();
  const theme = useSettings.getState().theme;
  return [
    ...shortcutList().filter((s) => s.id !== "palette" && s.id !== "settings").map((s) => action(s.id, t(s.labelKey), () => runShortcut(s.id), chordText(chords[s.id]))),
    action("settings", t("rail.settings"), () => useUi.getState().show("settings"), isMac() ? chordText(chords.settings) : undefined),
    action("claude-session", t("new.claude"), openClaude),
    action("claude-night", t("claude.action.night"), () => (useUi.getState().show("claude"), useClaude.getState().openDialog({ type: "new", night: true }))),
    action("claude-past", t("claude.action.past"), () => (useUi.getState().show("claude"), useClaude.getState().openDialog({ type: "past" }))),
    action("claude-library", t("claude.action.library"), () => (useUi.getState().show("claude"), useClaude.getState().openDialog({ type: "library" }))),
    action("ssh", t("new.ssh"), () => useModals.getState().open({ type: "ssh" }), undefined, "raspberry pi"),
    ...(capabilities.serial ? [action("serial", t("new.serial"), () => useModals.getState().open({ type: "serial" }), undefined, "esp32 arduino com port")] : []),
    ...(capabilities.quickTerminal ? [action("quick", t("quick.title"), () => useQuick.getState().toggle())] : []),
    action("theme", t("palette.theme"), () => useSettings.getState().update({ theme: theme === "dark" ? "light" : "dark" })),
    action("tour", t("help.tour"), () => useModals.getState().open({ type: "tour" })),
  ];
}
