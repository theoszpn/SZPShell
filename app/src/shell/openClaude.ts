// "Claude Code session" in the + menu: the New session form, with the folder of the active terminal.
// The session then gets a pane beside it.
import { useClaude } from "../state/claude";
import { useSettings } from "../state/settings";
import { useTerminals } from "../state/terminals";
import { useUi } from "../state/ui";
import { activeWorkspace, useWorkspaces } from "../state/workspaces";

export async function openClaude(): Promise<void> {
  const state = useWorkspaces.getState();
  const pane = activeWorkspace(state)?.activePaneId ?? "";
  const { settings, info } = useSettings.getState();
  const folder = useTerminals.getState().infos[state.terminalOf[pane] ?? ""]?.cwd ?? settings.startFolder ?? info?.home ?? null;
  useClaude.getState().openDialog({ type: "new", night: false, folder, pane: true });
  useUi.getState().show("claude");
}
