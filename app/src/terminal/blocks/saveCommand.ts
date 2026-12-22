// A past command, kept in Commands.
import { dangerLevel } from "@szpshell/core/commands/danger";
import type { SavedCommand, ShellFamily } from "@szpshell/core/types";
import { t } from "../../i18n";
import { platform } from "../../platform";
import { useUi } from "../../state/ui";

export async function saveCommand(text: string, family: ShellFamily): Promise<void> {
  const title = text.split("\n")[0]!.slice(0, 80);
  const command: SavedCommand = {
    id: `user-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 6)}`,
    title: { fr: title, en: title },
    explanation: { fr: "", en: "" },
    text: { [family]: text },
    tags: [],
    danger: dangerLevel(text),
    source: "user",
    pinned: false,
    useCount: 0,
    lastUsed: null,
  };
  try {
    const saved = await platform.state.commands();
    if (saved.some((c) => c.source === "user" && c.text[family] === text)) return useUi.getState().tell(t("blocks.alreadySaved"));
    await platform.state.saveCommands([...saved, command]);
    useUi.getState().tell(t("blocks.saved"));
  } catch {
    useUi.getState().fail(t("error.save"));
  }
}
