// The terminal the panels act on, and the two things they do with it: put text there, or run it.
import { findParts } from "@szpshell/core/commands/parts";
import { toShellPath } from "@szpshell/core/shell/paths";
import { isMac, shellFamily } from "../lib/os";
import type { TerminalInfo } from "@szpshell/core/types";
import { t } from "../i18n";
import { sameFolder } from "../lib/projectRun";
import { quoteArg } from "../lib/quote";
import { platform } from "../platform";
import { guard } from "../terminal/box/guard";
import { remember } from "../terminal/box/historyStore";
import { existingController } from "../terminal/registry";
import { useClaude } from "./claude";
import { besidePane, sessionOfPane } from "./companion";
import { useTerminals } from "./terminals";
import { useUi } from "./ui";
import { activeWorkspace, useWorkspaces } from "./workspaces";

export interface Active {
  paneId: string;
  info: TerminalInfo;
}

/** On the Sessions view, the shell beside the chosen session is the terminal in front of the user. */
function beside(view: string, mode: string, selected: string | null, map: Record<string, { terminalId: string }>): { paneId: string; terminalId: string } | null {
  const entry = view === "claude" && mode === "sessions" && selected ? map[selected] : undefined;
  return entry ? { paneId: besidePane(selected!), terminalId: entry.terminalId } : null;
}

export function activeTerminal(): Active | null {
  const claude = useClaude.getState();
  const near = beside(useUi.getState().view, claude.mode, claude.selected, claude.beside);
  const state = useWorkspaces.getState();
  const paneId = near?.paneId ?? activeWorkspace(state)?.activePaneId;
  const terminalId = near?.terminalId ?? state.terminalOf[paneId ?? ""];
  const info = terminalId ? useTerminals.getState().infos[terminalId] : undefined;
  return paneId && info ? { paneId, info } : null;
}

export function useActiveTerminal(): Active | null {
  const view = useUi((s) => s.view);
  const mode = useClaude((s) => s.mode);
  const selected = useClaude((s) => s.selected);
  const map = useClaude((s) => s.beside);
  const near = beside(view, mode, selected, map);
  const activePane = useWorkspaces((s) => activeWorkspace(s)?.activePaneId ?? null);
  const paneTerminal = useWorkspaces((s) => (activePane ? s.terminalOf[activePane] : undefined));
  const paneId = near?.paneId ?? activePane;
  const terminalId = near?.terminalId ?? paneTerminal;
  const info = useTerminals((s) => (terminalId ? s.infos[terminalId] : undefined));
  return paneId && info ? { paneId, info } : null;
}

/** Brings the Terminals page up, unless the terminal acted on is the one beside a session. */
export function showTerminals(active: Active | null): void {
  if (!active || !sessionOfPane(active.paneId)) useUi.getState().show("terminals");
}

function terminalOfPane(paneId: string): string | undefined {
  const session = sessionOfPane(paneId);
  return session ? useClaude.getState().beside[session]?.terminalId : useWorkspaces.getState().terminalOf[paneId];
}

/** Waits until the pane's shell is at its prompt with its box shown (or plain). Null if it never is. */
export function whenReady(paneId: string, timeout = 15_000): Promise<Active | null> {
  const since = Date.now();
  return new Promise((resolve) => {
    const check = () => {
      const terminalId = terminalOfPane(paneId);
      const info = terminalId ? useTerminals.getState().infos[terminalId] : undefined;
      if (info?.state === "prompt" && (info.mode === "plain" || existingController(info.id)?.box)) return resolve({ paneId, info });
      if (info?.state === "exited" || useWorkspaces.getState().failed[paneId] || Date.now() - since > timeout) return resolve(null);
      setTimeout(check, 50);
    };
    check();
  });
}

/** The active terminal if it can take text now, else a new one. */
async function target(): Promise<Active | null> {
  const active = activeTerminal();
  // An ended terminal (a failed SSH connection) takes no text: a new one does.
  const usable = active && active.info.state !== "exited" ? active : null;
  showTerminals(usable);
  if (usable) return usable;
  return whenReady(await useWorkspaces.getState().open());
}

/** Puts `text` in the box (or on the line of a plain terminal). Nothing runs. */
export async function insertText(text: string): Promise<boolean> {
  const active = await target();
  return active ? put(active, text) : false;
}

/** Puts a file or folder path there, named as that shell names it and quoted as one argument. */
export async function insertPath(path: string): Promise<boolean> {
  const active = await target();
  if (!active) return false;
  const { kind, profileId } = active.info;
  const family = shellFamily(kind);
  const distro = profileId.startsWith("wsl:") ? profileId.slice(4) : undefined;
  const quoted = family ? quoteArg(isMac() ? path : (toShellPath(path, distro === undefined ? { kind } : { kind, distro }) ?? path), family) : null;
  if (quoted !== null) return put(active, quoted);
  useUi.getState().fail(t("paths.cannotInsert"));
  return false;
}

function put(active: Active, text: string): boolean {
  const controller = existingController(active.info.id);
  if (controller?.box?.active()) {
    controller.box.insert(text);
    controller.box.focus();
    return true;
  }
  if (active.info.state !== "prompt") {
    useUi.getState().fail(t("run.busy"));
    return false;
  }
  platform.terminals.paste(active.info.id, text);
  controller?.term.focus();
  return true;
}

/**
 * Submits a command in a terminal waiting at its prompt, after the danger check. False when nothing
 * was run. With `folder`, it runs only if the terminal is still there at that moment.
 */
export async function submitTo(info: TerminalInfo, text: string, folder?: string): Promise<boolean> {
  if (!(await guard(info, text))) return false;
  const now = useTerminals.getState().infos[info.id];
  if (now?.state !== "prompt") {
    useUi.getState().fail(t("run.busy"));
    return false;
  }
  if (folder !== undefined && !sameFolder(now.cwd, folder)) {
    useUi.getState().fail(t("projects.folderMoved"));
    return false;
  }
  const controller = existingController(info.id);
  const sent = controller ? await controller.submit(text) : (await platform.terminals.submit(info.id, text).catch(() => ({ ok: false }))).ok;
  if (sent) remember(text, info.cwd);
  else useUi.getState().fail(t("run.refused"));
  return sent;
}

/** Run from a panel: a command with unfilled `<parts>` is inserted instead. */
export async function runText(text: string): Promise<boolean> {
  if (findParts(text).length) {
    if (await insertText(text)) useUi.getState().tell(t("run.fillParts"));
    return false;
  }
  const active = await target();
  if (!active) return false;
  if (active.info.state !== "prompt") {
    useUi.getState().fail(t("run.busy"));
    return false;
  }
  return submitTo(active.info, text);
}
