import { activeWorkspace, useWorkspaces } from "../../state/workspaces";
import { SplitArea } from "./SplitArea";
import { StartScreen } from "./StartScreen";

export function TerminalsView() {
  const workspace = useWorkspaces(activeWorkspace);
  return workspace?.root ? <SplitArea key={workspace.id} workspace={workspace} /> : <StartScreen />;
}
