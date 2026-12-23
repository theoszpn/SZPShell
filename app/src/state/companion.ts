// The shell beside a Claude Code session: one per session, in its folder. It belongs to the session, not
// to a workspace, so the Terminals page never lists it, and it ends with the session.
import type { ClaudeSession } from "@szpshell/core/types";
import { t } from "../i18n";
import { isFolderGone } from "../lib/paths";
import { platform } from "../platform";
import { attempt } from "./attempt";
import { useClaude } from "./claude";
import { useSettings } from "./settings";
import { isBusy, useTerminals } from "./terminals";
import { useUi } from "./ui";

const PREFIX = "beside:";

/** The share of its cell a session keeps when the shell opens. */
const RATIO = 0.55;

/** Its terminal carries this instead of a pane id, so that a reloaded window knows whose it is. */
export const besidePane = (sessionId: string): string => `${PREFIX}${sessionId}`;

export const sessionOfPane = (paneId: string | null | undefined): string | null => (paneId?.startsWith(PREFIX) ? paneId.slice(PREFIX.length) : null);

const opening = new Set<string>();

function set(sessionId: string, terminalId: string | null, ratio = RATIO): void {
  useClaude.setState((s) => {
    const { [sessionId]: _old, ...beside } = s.beside;
    return { beside: terminalId ? { ...beside, [sessionId]: { terminalId, ratio } } : beside };
  });
}

/** A terminal found running after a window reload. */
export function adoptBeside(sessionId: string, terminalId: string): void {
  set(sessionId, terminalId);
}

export function setBesideRatio(sessionId: string, ratio: number): void {
  const entry = useClaude.getState().beside[sessionId];
  if (entry) set(sessionId, entry.terminalId, ratio);
}

export async function openBeside(session: ClaudeSession): Promise<void> {
  if (useClaude.getState().beside[session.id] || opening.has(session.id)) return;
  opening.add(session.id);
  const { settings } = useSettings.getState();
  try {
    const info = await platform.terminals.create({ profileId: settings.defaultProfileId, cwd: session.folder, cols: 80, rows: 24, mode: settings.defaultMode, paneId: besidePane(session.id) });
    // The session may have gone while the shell was starting.
    if (!useClaude.getState().sessions[session.id]) return void attempt(platform.terminals.close(info.id, true));
    if (!useTerminals.getState().infos[info.id]) useTerminals.getState().put(info);
    set(session.id, info.id);
  } catch (error) {
    useUi.getState().fail(isFolderGone(error) ? t("folders.gone", { path: session.folder }) : t("claude.beside.failed"));
  } finally {
    opening.delete(session.id);
  }
}

/** Closed by the user: a running command is asked about first. `force` when its session is gone. */
export async function closeBeside(sessionId: string, force = false): Promise<boolean> {
  const entry = useClaude.getState().beside[sessionId];
  if (!entry) return true;
  const closed = await attempt(platform.terminals.close(entry.terminalId, force));
  if (closed === null) return false;
  if (!closed) {
    const yes = await useUi.getState().ask({ title: t("confirm.closePane.title"), body: t("confirm.closePane.body"), action: t("action.close"), danger: true });
    if (!yes || (await attempt(platform.terminals.close(entry.terminalId, true))) === null) return false;
  }
  set(sessionId, null);
  return true;
}

export async function restartBeside(session: ClaudeSession): Promise<void> {
  if (await closeBeside(session.id, true)) await openBeside(session);
}

export function besideBusy(sessionId: string): boolean {
  const entry = useClaude.getState().beside[sessionId];
  return Boolean(entry && isBusy(useTerminals.getState().infos[entry.terminalId]));
}

/** Ends the shell with its session: removed, or left without its own terminal. */
export function connectCompanions(): () => void {
  const offTerminals = useTerminals.subscribe((state, before) => {
    if (state.infos === before.infos) return;
    for (const [sessionId, entry] of Object.entries(useClaude.getState().beside)) {
      const own = useClaude.getState().sessions[sessionId]?.terminalId;
      if (before.infos[entry.terminalId] && !state.infos[entry.terminalId]) set(sessionId, null);
      else if (own && before.infos[own] && !state.infos[own]) void closeBeside(sessionId, true);
    }
  });
  const offSessions = useClaude.subscribe((state, before) => {
    if (state.sessions === before.sessions) return;
    for (const sessionId of Object.keys(state.beside)) {
      const old = before.sessions[sessionId];
      const now = state.sessions[sessionId];
      if (old && (!now || (old.terminalId && !now.terminalId))) void closeBeside(sessionId, true);
    }
  });
  return () => {
    offTerminals();
    offSessions();
  };
}
