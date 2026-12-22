// A Claude Code session with the defaults, in a new pane. The full "New session" form belongs to the
// Claude views.
import { platform } from "../platform";
import { useSettings } from "../state/settings";
import { useTerminals } from "../state/terminals";
import { useUi } from "../state/ui";
import { activeWorkspace, useWorkspaces } from "../state/workspaces";
import { insertBeside, newId } from "../lib/tree";
import { t } from "../i18n";

export async function openClaude(): Promise<void> {
  const state = useWorkspaces.getState();
  if (!activeWorkspace(state)) state.newWorkspace();
  const workspace = activeWorkspace(useWorkspaces.getState())!;
  const { settings, info } = useSettings.getState();
  const folder = useTerminals.getState().infos[useWorkspaces.getState().terminalOf[workspace.activePaneId ?? ""] ?? ""]?.cwd ?? settings.startFolder ?? info?.home;
  if (!folder) return;
  const paneId = newId("pane");
  const choice = settings.claudeDefaults[folder];
  const started = await platform.claude.start({ folder, model: choice?.model ?? null, effort: choice?.effort ?? null, mode: choice?.mode ?? "default", name: null, prompt: null }, 80, 24, paneId);
  if (!started) return useUi.getState().fail(t("error.create"));
  useTerminals.getState().put(started);
  useWorkspaces.setState((s) => ({
    terminalOf: { ...s.terminalOf, [paneId]: started.id },
    workspaces: s.workspaces.map((w) =>
      w.id === workspace.id
        ? { ...w, activePaneId: paneId, maximizedPaneId: null, root: insertBeside(w.root, w.activePaneId, "right", { id: paneId, profileId: started.profileId, kind: started.kind, cwd: folder, title: null, claudeSessionId: started.claudeSessionId, lastCommand: null, mode: null }) }
        : w,
    ),
  }));
  useUi.getState().show("terminals");
}
