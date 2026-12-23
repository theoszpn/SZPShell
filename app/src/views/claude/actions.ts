// What the views do with a session. Each runs only on a click or a key.
import type { ClaudeSession, NewSessionOptions } from "@szpshell/core/types";
import { t } from "../../i18n";
import { isFolderGone } from "../../lib/paths";
import { insertBeside, newId } from "../../lib/tree";
import { platform } from "../../platform";
import { attempt, mustSucceed } from "../../state/attempt";
import { useClaude } from "../../state/claude";
import { useTerminals } from "../../state/terminals";
import { useUi } from "../../state/ui";
import { activeWorkspace, useWorkspaces } from "../../state/workspaces";
import { bringIntoGrid } from "./model/order";
import { sessionName } from "./model/words";

export const hasTerminal = (session: ClaudeSession): boolean => session.terminalId !== null && useTerminals.getState().infos[session.terminalId] !== undefined;

/** The session's own terminal, large and ready for typing. */
export function showTerminal(id: string): void {
  const claude = useClaude.getState();
  claude.select(id);
  claude.setMode("focus");
  claude.openDialog(null);
  useUi.getState().show("claude");
}

export function showInGrid(id: string): void {
  const claude = useClaude.getState();
  claude.setSlots(bringIntoGrid(claude.slots, id, Object.values(claude.sessions)));
  claude.select(id);
}

/** Gives a session a pane in the current workspace (a session opened from the "+" menu). */
function addPane(paneId: string, terminalId: string, folder: string, sessionId: string | null): void {
  const workspace = activeWorkspace(useWorkspaces.getState())!;
  useWorkspaces.setState((s) => ({
    terminalOf: { ...s.terminalOf, [paneId]: terminalId },
    workspaces: s.workspaces.map((w) =>
      w.id === workspace.id
        ? { ...w, activePaneId: paneId, maximizedPaneId: null, root: insertBeside(w.root, w.activePaneId, "right", { id: paneId, profileId: "claude", kind: "claude", cwd: folder, title: null, claudeSessionId: sessionId, lastCommand: null, mode: null }) }
        : w,
    ),
  }));
  useUi.getState().show("terminals");
}

export async function startSession(options: NewSessionOptions, inPane: boolean): Promise<boolean> {
  let paneId: string | null = null;
  if (inPane) {
    if (!activeWorkspace(useWorkspaces.getState())) useWorkspaces.getState().newWorkspace();
    useUi.getState().show("claude");
    paneId = newId("pane");
  }
  let gone = false;
  const started = await platform.claude.start(options, 80, 24, paneId).catch((error: unknown) => {
    gone = isFolderGone(error);
    return null;
  });
  if (!started) {
    useUi.getState().fail(gone ? t("folders.gone", { path: options.folder }) : t("claude.new.failed"));
    return false;
  }
  useTerminals.getState().put(started);
  const sessionId = started.claudeSessionId;
  if (paneId) addPane(paneId, started.id, options.folder, sessionId);
  else if (sessionId) {
    const claude = useClaude.getState();
    claude.setSlots(bringIntoGrid(claude.slots, sessionId, Object.values(claude.sessions)));
    claude.select(sessionId);
    if (claude.mode !== "grid") claude.setMode("focus");
  }
  return true;
}

export async function endSession(session: ClaudeSession): Promise<void> {
  if (!session.terminalId) return;
  const yes = await useUi.getState().ask({ title: t("claude.end.title", { name: sessionName(session) }), body: t("claude.end.body"), action: t("claude.action.end"), danger: true });
  if (!yes) return;
  const terminalId = session.terminalId;
  if ((await attempt(platform.terminals.close(terminalId, true))) === null) return;
  // Its pane, if it had one, goes with it.
  const { terminalOf, closePane } = useWorkspaces.getState();
  const pane = Object.keys(terminalOf).find((each) => terminalOf[each] === terminalId);
  if (pane) await closePane(pane);
}

export async function removeSession(session: ClaudeSession): Promise<void> {
  const yes = await useUi.getState().ask({ title: t("claude.remove.title", { name: sessionName(session) }), body: t("claude.remove.body"), action: t("claude.action.remove"), danger: true });
  if (!yes) return;
  if (!(await useClaude.getState().remove(session.id))) useUi.getState().fail(t("claude.remove.failed"));
}

export function stopSession(session: ClaudeSession): void {
  mustSucceed(platform.claude.stop(session.id), "claude.stop.failed");
}

export function openFolder(folder: string): void {
  mustSucceed(platform.files.showInFolder(folder), "error.folder");
}

export function copyText(text: string, done: string): void {
  void platform.system.copy(text).then(
    () => useUi.getState().tell(done),
    () => useUi.getState().fail(t("error.clipboard")),
  );
}
