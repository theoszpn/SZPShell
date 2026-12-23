// The app's keys, caught before the terminals see them. Everything else goes through untouched.
import { useEffect } from "react";
import { closeTopOverlay, hasOpenOverlay } from "../components/overlay";
import { isMac } from "../lib/os";
import { platform } from "../platform";
import { attempt } from "../state/attempt";
import { useClaude } from "../state/claude";
import { useModals } from "../state/modals";
import { closeBeside, sessionOfPane } from "../state/companion";
import { useSettings } from "../state/settings";
import { useUi } from "../state/ui";
import { leftToBrowser, ON_SESSION_TERMINAL } from "./shortcutTargets";
import { activeWorkspace, useWorkspaces } from "../state/workspaces";
import { shortcutFor, type ShortcutId } from "../shortcuts";
import { existingController } from "../terminal/registry";

/** The shell beside a session, when the keyboard is in it. */
function besideFocused() {
  const pane = document.activeElement?.closest<HTMLElement>("[data-pane-id]");
  const session = sessionOfPane(pane?.dataset["paneId"]);
  const id = pane?.dataset["terminalId"];
  return session && id ? { session, pane: pane.dataset["paneId"]!, id, terminal: existingController(id) } : null;
}

function activeTerminal() {
  const state = useWorkspaces.getState();
  const pane = activeWorkspace(state)?.activePaneId;
  const id = pane ? state.terminalOf[pane] : undefined;
  return { pane, id, terminal: id ? existingController(id) : undefined };
}

/** Actions on the panes apply only while they are on screen. */
const ON_PANES = new Set<ShortcutId>(["close-pane", "split-right", "split-down", "maximize", "toggle-mode", "next-pane", "previous-pane", "copy", "paste", "find", "previous-block", "next-block", "block-actions", "clear"]);

/** The pane actions that also make sense in a shell beside a session. */
const ON_BESIDE = new Set<ShortcutId>(["close-pane", "toggle-mode", "copy", "paste", "find", "previous-block", "next-block", "block-actions", "clear"]);

/** Toggles of the Sessions view: nothing to do elsewhere. */
function toggleSessions(what: "strip" | "details"): void {
  const claude = useClaude.getState();
  if (useUi.getState().view === "claude" && claude.mode === "sessions") claude.toggle(what);
}

export function runShortcut(id: ShortcutId): void {
  const ui = useUi.getState();
  const workspaces = useWorkspaces.getState();
  const near = besideFocused();
  const own = ON_SESSION_TERMINAL.has(id) ? sessionTerminalFocused() : null;
  const { pane, id: terminalId, terminal } = near ?? own ?? activeTerminal();
  if (!own && ON_PANES.has(id) && (near ? !ON_BESIDE.has(id) : ui.view !== "terminals" || !pane)) return;
  const actions: Record<ShortcutId, () => unknown> = {
    "new-terminal": () => workspaces.open(),
    "new-workspace": () => workspaces.newWorkspace(),
    "close-pane": () => (near ? closeBeside(near.session) : workspaces.closePane(pane!)),
    "split-right": () => workspaces.open({ beside: pane!, side: "right" }),
    "split-down": () => workspaces.open({ beside: pane!, side: "bottom" }),
    maximize: () => workspaces.toggleMaximize(pane!),
    "toggle-mode": () => {
      const element = terminalId ? document.querySelector<HTMLElement>(`[data-terminal-id="${terminalId}"] [data-testid=toggle-mode]`) : null;
      element?.click();
    },
    "next-pane": () => workspaces.cyclePane(1),
    "previous-pane": () => workspaces.cyclePane(-1),
    "next-workspace": () => workspaces.cycleWorkspace(),
    copy: () => terminal?.copySelection(),
    paste: () =>
      attempt(platform.system.readClipboard(), "error.clipboard").then((text) => {
        if (text !== null) void terminal?.paste(text);
      }),
    find: () => ui.setFindIn(terminalId ?? null),
    "previous-block": () => terminal?.jump(-1),
    "next-block": () => terminal?.jump(1),
    "block-actions": () => terminal?.showActions(),
    "toggle-sidebar": () => useSettings.getState().update({ sidebarHidden: !useSettings.getState().settings.sidebarHidden }),
    "view-terminals": () => ui.show("terminals"),
    "view-claude": () => ui.show("claude"),
    "view-projects": () => ui.show("projects"),
    "panel-commands": () => ui.togglePanel("commands"),
    "panel-folders": () => ui.togglePanel("folders"),
    "claude-strip": () => toggleSessions("strip"),
    "claude-details": () => toggleSessions("details"),
    palette: () => ui.setPalette(!ui.palette),
    help: () => ui.show("help"),
    clear: () => terminal?.clear(),
    settings: () => ui.show("settings"),
  };
  void actions[id]();
}

/** A Claude session's own terminal, when the keyboard is in it: it has no pane. Mac only: elsewhere its keys are its own. */
function sessionTerminalFocused() {
  const id = isMac() ? document.activeElement?.closest<HTMLElement>("[data-session-terminal]")?.dataset["sessionTerminal"] : undefined;
  return id ? { pane: undefined, id, terminal: existingController(id) } : null;
}

function keyTarget(element: Element) {
  const field = element.matches("input, textarea") && !element.classList.contains("xterm-helper-textarea");
  return { field, filled: field && (element as HTMLInputElement).value !== "", selection: Boolean(window.getSelection()?.toString()) };
}

export function useShortcuts(): void {
  useEffect(() => {
    const onKey = (event: KeyboardEvent) => {
      // A field that is recording a new shortcut gets every key.
      if ((event.target as Element).closest?.("[data-capture-keys]")) return;
      const ui = useUi.getState();
      if (event.key === "Escape") {
        // Escape in a terminal, in a pane or in the Claude view, belongs to the program.
        const inPane = (event.target as Element).closest?.("[data-pane-id], [data-term]");
        if (hasOpenOverlay()) closeTopOverlay();
        else if (ui.panel && !inPane) ui.closePanel();
        else return;
        event.preventDefault();
        event.stopPropagation();
        return;
      }
      // During the welcome and the tour nothing behind them may be opened or changed.
      if (!useSettings.getState().settings.welcomeSeen || useModals.getState().modal?.type === "tour") return;
      const id = shortcutFor(event, useSettings.getState().settings.shortcuts);
      if (!id || ui.question || ui.danger || leftToBrowser(isMac(), id, keyTarget(event.target as Element))) return;
      event.preventDefault();
      event.stopPropagation();
      if (!event.repeat) runShortcut(id);
    };
    window.addEventListener("keydown", onKey, true);
    return () => window.removeEventListener("keydown", onKey, true);
  }, []);
}
