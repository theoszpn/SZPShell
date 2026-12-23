// Choosing a folder anywhere in the app: there in the active terminal if it waits, else in a new one.
import { platform } from "../../platform";
import { activeTerminal, showTerminals } from "../../state/active";
import { useWorkspaces } from "../../state/workspaces";
import { goTo } from "../../terminal/goTo";

export async function goToFolder(path: string): Promise<void> {
  platform.files.visited(path);
  const active = activeTerminal();
  showTerminals(active);
  if (active) await goTo(active.info.id, active.paneId, path);
  else await useWorkspaces.getState().open({ cwd: path });
}
