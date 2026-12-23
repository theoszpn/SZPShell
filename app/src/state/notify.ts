// Windows notifications for what happens out of sight (SPEC 7.6). Terminal output is only looked at
// here to see whether a program asks something; it is never kept.
import type { ClaudeSession } from "@szpshell/core/types";
import { t } from "../i18n";
import { claudeNotice, commandNotice, looksLikeQuestion } from "../lib/notifyRules";
import { panesOf } from "../lib/tree";
import { platform } from "../platform";
import { sessionName } from "../views/claude/model/words";
import { useClaude } from "./claude";
import { useSettings } from "./settings";
import { useTerminals } from "./terminals";
import { useUi } from "./ui";
import { activeWorkspace, useWorkspaces } from "./workspaces";

export interface Sent {
  title: string;
  body: string;
  target: { terminalId?: string; sessionId?: string };
}

/** What was raised, for the tests. */
export const sentNotifications: Sent[] = [];

function send(title: string, body: string, target: Sent["target"]): void {
  sentNotifications.push({ title, body, target });
  if (sentNotifications.length > 50) sentNotifications.shift();
  platform.system.notify(title, body, target);
}

/** True when the terminal is on screen in the focused window. */
export function terminalVisible(id: string): boolean {
  if (!document.hasFocus() || document.visibilityState !== "visible") return false;
  if (useUi.getState().view !== "terminals") return besideVisible(id);
  const state = useWorkspaces.getState();
  const workspace = activeWorkspace(state);
  if (!workspace) return false;
  return panesOf(workspace.root).some((p) => state.terminalOf[p.id] === id && (workspace.maximizedPaneId === null || workspace.maximizedPaneId === p.id));
}

/** A shell beside a session is on screen while that session is. */
function besideVisible(id: string): boolean {
  const { mode, slots, beside } = useClaude.getState();
  return useUi.getState().view === "claude" && mode === "sessions" && slots.some((session) => beside[session]?.terminalId === id);
}

function sessionVisible(session: ClaudeSession): boolean {
  if (!document.hasFocus()) return false;
  if (session.terminalId && terminalVisible(session.terminalId)) return true;
  // The Claude view shows every session's state at a glance.
  return useUi.getState().view === "claude";
}

const QUIET_FOR_QUESTION = 1500;
const tails = new Map<string, string>();
const timers = new Map<string, ReturnType<typeof setTimeout>>();
const workingSince = new Map<string, number>();

function watchQuestion(id: string, data: string): void {
  if (useTerminals.getState().infos[id]?.state !== "running") return;
  tails.set(id, ((tails.get(id) ?? "") + data).slice(-200));
  clearTimeout(timers.get(id));
  timers.set(
    id,
    setTimeout(() => {
      const info = useTerminals.getState().infos[id];
      if (!info || info.state !== "running" || info.kind === "claude" || info.kind === "serial") return;
      if (!useSettings.getState().settings.notifications || !info.notifications || terminalVisible(id)) return;
      if (looksLikeQuestion(tails.get(id) ?? "")) send(t("notify.asks"), info.lastCommand?.split("\n")[0] ?? info.title, { terminalId: id });
    }, QUIET_FOR_QUESTION),
  );
}

export function connectNotifications(): void {
  platform.terminals.onData(watchQuestion);
  useTerminals.subscribe((s, before) => {
    if (s.infos === before.infos) return;
    for (const info of Object.values(s.infos)) {
      const old = before.infos[info.id];
      if (!old || old.state !== "running" || info.state === "running") continue;
      clearTimeout(timers.get(info.id));
      tails.delete(info.id);
      if (old.runningSince === null) continue;
      const block = s.blocks[info.id]?.at(-1);
      const failed = info.exitCode !== null && info.exitCode !== 0;
      const kind = commandNotice({
        enabled: useSettings.getState().settings.notifications,
        terminalOn: info.notifications,
        visible: terminalVisible(info.id),
        duration: Date.now() - old.runningSince,
        state: block?.state === "stopped" || info.exitCode === 130 ? "stopped" : failed ? "failed" : "ok",
      });
      if (kind) send(t(`notify.command.${kind}`), info.lastCommand?.split("\n")[0] ?? info.title, { terminalId: info.id });
    }
  });
  useClaude.subscribe((s, before) => {
    if (s.sessions === before.sessions) return;
    for (const session of Object.values(s.sessions)) {
      const old = before.sessions[session.id]?.state.value ?? null;
      const state = session.state.value;
      if (old === state) continue;
      if (state === "working" && !workingSince.has(session.id)) workingSince.set(session.id, Date.now());
      const kind = claudeNotice({ enabled: useSettings.getState().settings.notifications, visible: sessionVisible(session), before: old, after: state, workingFor: Date.now() - (workingSince.get(session.id) ?? Date.now()) });
      if (state !== "working" && state !== "needs-you") workingSince.delete(session.id);
      if (kind) send(t(`notify.claude.${kind}`), sessionName(session), { sessionId: session.id, ...(session.terminalId ? { terminalId: session.terminalId } : {}) });
    }
  });
}

/** Clicking a notification goes to what it spoke of. */
export function connectNotificationClicks(showSession: (id: string) => void): void {
  platform.system.onNotificationClick(({ terminalId, sessionId }) => {
    if (sessionId) return showSession(sessionId);
    const near = Object.entries(useClaude.getState().beside).find(([, each]) => each.terminalId === terminalId);
    if (near) return showSession(near[0]);
    const { terminalOf, workspaces, select, activate } = useWorkspaces.getState();
    const paneId = Object.keys(terminalOf).find((pane) => terminalOf[pane] === terminalId);
    const workspace = paneId ? workspaces.find((w) => panesOf(w.root).some((p) => p.id === paneId)) : null;
    if (!workspace || !paneId) return;
    useUi.getState().show("terminals");
    select(workspace.id);
    activate(paneId);
  });
}
