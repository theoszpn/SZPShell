// What the views do with a session. Each runs only on a click or a key.
import type { ClaudeSession, NewSessionOptions } from "@szpshell/core/types";
import { t } from "../../i18n";
import { isFolderGone } from "../../lib/paths";
import { insertBeside, newId } from "../../lib/tree";
import { platform } from "../../platform";
import { attempt, mustSucceed } from "../../state/attempt";
import { useClaude } from "../../state/claude";
import { besideBusy, closeBeside } from "../../state/companion";
import { useTerminals } from "../../state/terminals";
import { useUi } from "../../state/ui";
import { activeWorkspace, useWorkspaces } from "../../state/workspaces";
import { CELLS } from "./model/cells";
import { sessionName } from "./model/words";

export const hasTerminal = (session: ClaudeSession): boolean => session.terminalId !== null && useTerminals.getState().infos[session.terminalId] !== undefined;

/** The session's own terminal, large and ready for typing. */
export function showTerminal(id: string): void {
  const claude = useClaude.getState();
  claude.select(id);
  claude.setMode("sessions");
  claude.openDialog(null);
  useUi.getState().show("claude");
}

/** A new session joins the ones side by side when there is room; alone, it takes the place. */
function welcome(sessionId: string): void {
  const claude = useClaude.getState();
  if (claude.slots.length > 1 && claude.slots.length < CELLS) claude.pin(sessionId);
  claude.select(sessionId);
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
  // Whether it opened in a pane or not, the Claude view has it chosen.
  if (sessionId) welcome(sessionId);
  if (paneId) addPane(paneId, started.id, options.folder, sessionId);
  else useClaude.getState().setMode("sessions");
  return true;
}

export async function endSession(session: ClaudeSession): Promise<void> {
  if (!session.terminalId) return;
  const busy = besideBusy(session.id);
  const beside = useClaude.getState().beside[session.id] ? t(busy ? "confirm.beside.busy" : "claude.end.beside") : null;
  const body = [t("claude.end.body"), beside].filter(Boolean).join(" ");
  const yes = await useUi.getState().ask({ title: t("claude.end.title", { name: sessionName(session) }), body, action: t("claude.action.end"), danger: true });
  if (!yes) return;
  const terminalId = session.terminalId;
  if ((await attempt(platform.terminals.close(terminalId, true))) === null) return;
  if (busy) await closeBeside(session.id, true);
  // Its pane, if it had one, goes with it.
  const { terminalOf, closePane } = useWorkspaces.getState();
  const pane = Object.keys(terminalOf).find((each) => terminalOf[each] === terminalId);
  if (pane) await closePane(pane);
}

export async function removeSession(session: ClaudeSession): Promise<void> {
  const busy = besideBusy(session.id);
  const body = [t("claude.remove.body"), busy ? t("confirm.beside.busy") : null].filter(Boolean).join(" ");
  const yes = await useUi.getState().ask({ title: t("claude.remove.title", { name: sessionName(session) }), body, action: t("claude.action.remove"), danger: true });
  if (!yes) return;
  if (!(await useClaude.getState().remove(session.id))) return useUi.getState().fail(t("claude.remove.failed"));
  if (busy) await closeBeside(session.id, true);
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
