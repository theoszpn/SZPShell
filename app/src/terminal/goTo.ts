// Going to a folder: typed into the terminal when it waits at its prompt, else in a new one (SPEC 7.4).
import { changeFolderCommand } from "@szpshell/core/shell/cd";
import { sessionOfPane } from "../state/companion";
import { useTerminals } from "../state/terminals";
import { useWorkspaces } from "../state/workspaces";
import { controller } from "./registry";

/** Returns the pane that goes there: this one, or the new one. */
export async function goTo(terminalId: string, paneId: string, path: string): Promise<string> {
  const info = useTerminals.getState().infos[terminalId];
  if (info?.state === "prompt" && !useTerminals.getState().boxes[terminalId]?.held) {
    // Null: this shell cannot name the folder safely. A new terminal starts there instead.
    const command = changeFolderCommand(path, info.kind, info.profileId.startsWith("wsl:") ? info.profileId.slice(4) : undefined);
    // Through the terminal's own submit, as the box does: its blocks must know (cmd has no command marks).
    if (command && (await controller(terminalId).submit(command))) return paneId;
  }
  // The shell beside a session has no pane to split: the new one opens in the current workspace.
  return useWorkspaces.getState().open(sessionOfPane(paneId) ? { cwd: path } : { beside: paneId, cwd: path });
}
