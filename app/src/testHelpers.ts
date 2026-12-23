// Read-only helpers for tests, exposed only when the host says it is under test.
import { useClaude } from "./state/claude";
import { useSettings } from "./state/settings";
import { useTerminals } from "./state/terminals";
import { useUi } from "./state/ui";
import { useProjects } from "./state/projects";
import { useQuick } from "./state/quick";
import { sentNotifications } from "./state/notify";
import { activeWorkspace, useWorkspaces } from "./state/workspaces";
import { existingController } from "./terminal/registry";

export interface TestHelpers {
  terminalText: (id: string) => string;
  /** Where the window stands in the buffer: the live screen starts at `baseY`. */
  terminalView: (id: string) => { baseY: number; viewportY: number; cursorY: number; rows: number; cols: number; length: number } | null;
  terminalIds: () => string[];
  activeTerminalId: () => string | null;
  blocks: (id: string) => unknown[];
  boxText: (id: string) => string;
  foldedBlocks: (id: string) => string[];
  state: () => unknown;
  claudeSessions: () => unknown[];
  claudeView: () => unknown;
  notifications: () => unknown[];
  /** Does what the global shortcut does. */
  quickTerminal: () => void;
  projects: () => unknown;
}

declare global {
  interface Window {
    __szpTest?: TestHelpers;
  }
}

export function exposeTestHelpers(): void {
  if (!useSettings.getState().info?.testMode) return;
  window.__szpTest = Object.freeze({
    terminalText: (id: string) => existingController(id)?.text() ?? "",
    terminalView: (id: string) => {
      const term = existingController(id)?.term;
      if (!term) return null;
      const { baseY, viewportY, cursorY, length } = term.buffer.active;
      return { baseY, viewportY, cursorY, rows: term.rows, cols: term.cols, length };
    },
    terminalIds: () => Object.keys(useTerminals.getState().infos),
    activeTerminalId: () => {
      const s = useWorkspaces.getState();
      return s.terminalOf[activeWorkspace(s)?.activePaneId ?? ""] ?? null;
    },
    blocks: (id: string) => structuredClone(existingController(id)?.blocks?.blocks() ?? []),
    boxText: (id: string) => useTerminals.getState().boxes[id]?.draft ?? "",
    foldedBlocks: (id: string) => existingController(id)?.blocks?.foldedIds() ?? [],
    claudeSessions: () => structuredClone(Object.values(useClaude.getState().sessions)),
    claudeView: () => {
      const { loaded, installed, mode, selected, slots, dialog, limits, drafts, strip, details, autoHide, beside } = useClaude.getState();
      return structuredClone({ loaded, installed, mode, selected, slots, dialog: dialog?.type ?? null, limits, drafts, strip, details, autoHide, beside });
    },
    notifications: () => structuredClone(sentNotifications),
    quickTerminal: () => void useQuick.getState().toggle(),
    projects: () => {
      const { list, runs } = useProjects.getState();
      return structuredClone({ list, runs });
    },
    state: () => {
      const { workspaces, activeId, saved, terminalOf } = useWorkspaces.getState();
      const { view, panel } = useUi.getState();
      return structuredClone({ view, panel, workspaces, activeId, saved, terminalOf, terminals: useTerminals.getState().infos, settings: useSettings.getState().settings });
    },
  });
}
