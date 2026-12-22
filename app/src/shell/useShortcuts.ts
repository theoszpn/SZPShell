// The app's keys, caught before the terminals see them. Everything else goes through untouched.
import { useEffect } from "react";
import { closeTopOverlay, hasOpenOverlay } from "../components/overlay";
import { platform } from "../platform";
import { attempt } from "../state/attempt";
import { useSettings } from "../state/settings";
import { useUi } from "../state/ui";
import { activeWorkspace, useWorkspaces } from "../state/workspaces";
import { shortcutFor, type ShortcutId } from "../shortcuts";
import { existingController } from "../terminal/registry";

function activeTerminal() {
  const state = useWorkspaces.getState();
  const pane = activeWorkspace(state)?.activePaneId;
  const id = pane ? state.terminalOf[pane] : undefined;
  return { pane, id, terminal: id ? existingController(id) : undefined };
}

/** Actions on the panes apply only while they are on screen. */
const ON_PANES = new Set<ShortcutId>(["close-pane", "split-right", "split-down", "maximize", "toggle-mode", "next-pane", "previous-pane", "copy", "paste", "find", "previous-block", "next-block", "block-actions"]);

export function runShortcut(id: ShortcutId): void {
  const ui = useUi.getState();
  const workspaces = useWorkspaces.getState();
  const { pane, id: terminalId, terminal } = activeTerminal();
  if (ON_PANES.has(id) && (ui.view !== "terminals" || !pane)) return;
  const actions: Record<ShortcutId, () => unknown> = {
    "new-terminal": () => workspaces.open(),
    "new-workspace": () => workspaces.newWorkspace(),
    "close-pane": () => workspaces.closePane(pane!),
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
    palette: () => ui.setPalette(!ui.palette),
    help: () => ui.show("help"),
  };
  void actions[id]();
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
      const id = shortcutFor(event, useSettings.getState().settings.shortcuts);
      if (!id || ui.question || ui.danger) return;
      event.preventDefault();
      event.stopPropagation();
      if (!event.repeat) runShortcut(id);
    };
    window.addEventListener("keydown", onKey, true);
    return () => window.removeEventListener("keydown", onKey, true);
  }, []);
}
