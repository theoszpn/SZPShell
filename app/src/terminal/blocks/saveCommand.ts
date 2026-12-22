// A past command, kept in Commands.
import type { ShellFamily } from "@szpshell/core/types";
import { t } from "../../i18n";
import { useCommands, userCommand } from "../../state/commands";
import { useUi } from "../../state/ui";

export async function saveCommand(text: string, family: ShellFamily): Promise<void> {
  const commands = useCommands.getState();
  await commands.load();
  const { stored, loaded } = useCommands.getState();
  if (loaded === "failed") return useUi.getState().fail(t("error.save"));
  if (stored.some((c) => c.source === "user" && c.text[family] === text)) return useUi.getState().tell(t("blocks.alreadySaved"));
  await useCommands.getState().put(userCommand(text.split("\n")[0]!.slice(0, 80), "", text, family, []));
  useUi.getState().tell(t("blocks.saved"));
}
