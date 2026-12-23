// Workspaces, their split trees and the terminal behind each pane.
import { isMac } from "../lib/os";
import type { NewSessionOptions, PaneItem, SerialOptions, SessionSnapshot, Workspace } from "@szpshell/core/types";
import { create } from "zustand";
import { t } from "../i18n";
import { isFolderGone } from "../lib/paths";
import { findPane, insertBeside, movePane, newId, panesOf, removePane, resize, updatePane, type Side } from "../lib/tree";
import { platform } from "../platform";
import { attempt } from "./attempt";
import { adoptBeside, busyBesides, closeBeside, sessionOfPane } from "./companion";
import { useSettings } from "./settings";
import { isBusy, useTerminals } from "./terminals";
import { useUi } from "./ui";

export interface OpenOptions {
  profileId?: string;
  cwd?: string | null;
  /** Split this pane; without it the terminal joins the active workspace beside the active pane. */
  beside?: string | null;
  side?: Side;
  newWorkspace?: boolean;
  /** Name of the pane; for SSH the saved machine, for serial the port: what a restart needs. */
  title?: string;
  sshHostId?: string;
  serial?: SerialOptions;
}

/** How a serial board is opened when nothing else was chosen. */
export const SERIAL_DEFAULTS = { baudRate: 115200, lineEnding: "lf", timestamps: false, reconnect: true } as const;

export const QUICK_PANE = "quick";

interface WorkspacesState {
  workspaces: Workspace[];
  activeId: string | null;
  saved: Workspace[];
  /** The layout of the last run, offered by "Resume where I left off". */
  previous: SessionSnapshot | null;
  /** Pane id to terminal id. A pane without one is starting, or failed. */
  terminalOf: Record<string, string>;
  failed: Record<string, true>;
  /** Failed panes whose folder is gone: the pane says which, and offers the home folder. */
  missing: Record<string, string>;
  openInHome: (paneId: string) => Promise<void>;
  /** After Resume: the last command of a pane, offered for insertion, never run. */
  offers: Record<string, { command: string | null; claudeSessionId: string | null }>;

  init: () => Promise<void>;
  /** Returns the new pane. */
  open: (options?: OpenOptions) => Promise<string>;
  start: (paneId: string) => Promise<void>;
  closePane: (paneId: string) => Promise<void>;
  closeWorkspace: (id: string) => Promise<void>;
  newWorkspace: () => void;
  select: (id: string) => void;
  cycleWorkspace: () => void;
  rename: (id: string, name: string) => void;
  activate: (paneId: string) => void;
  cyclePane: (step: 1 | -1) => void;
  toggleMaximize: (paneId: string) => void;
  move: (paneId: string, targetId: string, side: Side) => void;
  moveToWorkspace: (paneId: string, workspaceId: string | null) => void;
  resizeSplit: (splitId: string, index: number, delta: number) => void;
  save: (id: string) => void;
  openSaved: (id: string) => void;
  removeSaved: (id: string) => void;
  resume: () => void;
  dismissOffer: (paneId: string) => void;
  /** Continues the Claude Code session of a restored pane. False when it could not be started. */
  continueClaude: (paneId: string) => Promise<boolean>;
}

/** What "Continue" starts: shown as a command line before the click, then run as it is. */
export const resumeOptions = (folder: string, resumeId: string): NewSessionOptions => ({ folder, model: null, effort: null, mode: "default", name: null, prompt: null, resumeId });

export const activeWorkspace = (s: { workspaces: Workspace[]; activeId: string | null }): Workspace | null => s.workspaces.find((w) => w.id === s.activeId) ?? null;

export const workspaceOfPane = (workspaces: Workspace[], paneId: string): Workspace | null => workspaces.find((w) => findPane(w.root, paneId)) ?? null;

function nextName(workspaces: Workspace[]): string {
  for (let number = 1; ; number++) {
    const name = t("workspace.default", { number });
    if (!workspaces.some((w) => w.name === name)) return name;
  }
}

const emptyWorkspace = (workspaces: Workspace[]): Workspace => ({ id: newId("ws"), name: nextName(workspaces), root: null, activePaneId: null, maximizedPaneId: null });

export const useWorkspaces = create<WorkspacesState>((set, get) => {
  const change = (id: string, patch: (w: Workspace) => Partial<Workspace>) => set((s) => ({ workspaces: s.workspaces.map((w) => (w.id === id ? { ...w, ...patch(w) } : w)) }));

  /** Takes a pane out of its workspace; an emptied workspace goes with it. */
  const detach = (paneId: string) =>
    set((s) => {
      const workspaces = s.workspaces.flatMap((w) => {
        if (!findPane(w.root, paneId)) return [w];
        const order = panesOf(w.root).map((p) => p.id);
        const root = removePane(w.root, paneId);
        if (!root) return [];
        const rest = panesOf(root).map((p) => p.id);
        const activePaneId = w.activePaneId === paneId ? (rest[Math.max(0, order.indexOf(paneId) - 1)] ?? rest[0]!) : w.activePaneId;
        return [{ ...w, root, activePaneId, maximizedPaneId: w.maximizedPaneId === paneId ? null : w.maximizedPaneId }];
      });
      const activeId = workspaces.some((w) => w.id === s.activeId) ? s.activeId : (workspaces[0]?.id ?? null);
      return { workspaces, activeId };
    });

  const restore = (source: Workspace[]): Workspace[] => {
    const offers = { ...get().offers };
    const copies = source.map((w) => {
      let root = w.root;
      const ids = new Map<string, string>();
      for (const pane of panesOf(w.root)) {
        const id = newId("pane");
        ids.set(pane.id, id);
        root = updatePane(root, pane.id, { id });
        // A Claude Code pane restores as itself and offers its session in the pane.
        if (pane.profileId !== "claude" && (pane.lastCommand || pane.claudeSessionId)) offers[id] = { command: pane.lastCommand, claudeSessionId: pane.claudeSessionId };
      }
      return { ...w, id: newId("ws"), root, activePaneId: ids.get(w.activePaneId ?? "") ?? null, maximizedPaneId: ids.get(w.maximizedPaneId ?? "") ?? null };
    });
    set({ offers });
    return copies;
  };

  /** What a pane was opened with beyond its profile (SSH machine, serial port). */
  const extras = new Map<string, Pick<OpenOptions, "sshHostId" | "serial">>();

  const connection = async (pane: PaneItem): Promise<Pick<OpenOptions, "sshHostId" | "serial">> => {
    const known = extras.get(pane.id);
    if (known) return known;
    // A restored pane: found again by its name.
    if (pane.profileId === "serial" && pane.title) return { serial: { path: pane.title, ...SERIAL_DEFAULTS } };
    if (pane.profileId !== "ssh") return {};
    const host = (await platform.state.sshHosts()).find((h) => h.name === pane.title);
    return host ? { sshHostId: host.id } : {};
  };

  return {
    workspaces: [],
    activeId: null,
    saved: [],
    previous: null,
    terminalOf: {},
    failed: {},
    missing: {},
    offers: {},

    async init() {
      const [stored, live] = await Promise.all([platform.state.workspaces().catch(() => ({ saved: [], last: null })), platform.terminals.list().catch(() => [])]);
      set({ saved: stored.saved, previous: stored.last && stored.last.workspaces.some((w) => w.root) ? stored.last : null });
      // Claude Code terminals opened from the Claude view have no pane: they stay there.
      // Shells beside a session go back to the Claude view.
      for (const info of live) {
        const session = sessionOfPane(info.paneId);
        if (session) adoptBeside(session, info.id);
      }
      const panes = live.filter((info) => (info.kind !== "claude" || info.paneId) && info.paneId !== QUICK_PANE && !sessionOfPane(info.paneId));
      for (const info of live) if (!panes.includes(info)) useTerminals.getState().put(info);
      if (panes.length === 0) return;
      // The window reloaded while programs kept running: put them back where they were.
      const terminalOf: Record<string, string> = {};
      for (const info of panes) {
        useTerminals.getState().put(info);
        if (info.paneId) terminalOf[info.paneId] = info.id;
      }
      let workspaces = (stored.last?.workspaces ?? []).flatMap((w) => {
        let root = w.root;
        for (const pane of panesOf(w.root)) if (!terminalOf[pane.id]) root = removePane(root, pane.id);
        return root ? [{ ...w, root }] : [];
      });
      const placed = new Set(workspaces.flatMap((w) => panesOf(w.root).map((p) => p.id)));
      for (const info of panes) {
        const paneId = info.paneId ?? newId("pane");
        if (placed.has(paneId)) continue;
        terminalOf[paneId] = info.id;
        const pane: PaneItem = { id: paneId, profileId: info.profileId, kind: info.kind, cwd: info.cwd, title: info.title, claudeSessionId: info.claudeSessionId, lastCommand: info.lastCommand, mode: info.mode };
        const first = workspaces[0] ?? emptyWorkspace(workspaces);
        const next = { ...first, root: insertBeside(first.root, first.activePaneId, "right", pane), activePaneId: first.activePaneId ?? paneId };
        workspaces = [next, ...workspaces.slice(1)];
      }
      const activeId = workspaces.find((w) => w.id === stored.last?.activeWorkspaceId)?.id ?? workspaces[0]?.id ?? null;
      set({ workspaces, activeId, terminalOf, previous: null });
    },

    async open(options = {}) {
      const { settings } = useSettings.getState();
      let workspace = activeWorkspace(get());
      if (options.beside) workspace = workspaceOfPane(get().workspaces, options.beside) ?? workspace;
      if (!workspace || options.newWorkspace) {
        workspace = emptyWorkspace(get().workspaces);
        const added = workspace;
        set((s) => ({ workspaces: [...s.workspaces, added] }));
      }
      const beside = options.beside ?? workspace.activePaneId;
      const source = beside ? findPane(workspace.root, beside) : null;
      const info = source ? useTerminals.getState().infos[get().terminalOf[source.id] ?? ""] : undefined;
      const inherited = options.beside && source && !["ssh", "serial", "claude"].includes(source.profileId) ? source.profileId : null;
      const profileId = options.profileId ?? inherited ?? settings.defaultProfileId;
      // A split starts where the split pane is.
      const cwd = profileId === "ssh" || profileId === "serial" ? null : (options.cwd ?? (options.beside ? (info?.cwd ?? source?.cwd) : null) ?? settings.startFolder);
      const pane: PaneItem = { id: newId("pane"), profileId, kind: source?.kind ?? (isMac() ? "zsh" : "powershell"), cwd, title: options.title ?? null, claudeSessionId: null, lastCommand: null, mode: null };
      if (options.sshHostId || options.serial) extras.set(pane.id, { ...(options.sshHostId ? { sshHostId: options.sshHostId } : {}), ...(options.serial ? { serial: options.serial } : {}) });
      const id = workspace.id;
      set({ activeId: id });
      change(id, (w) => ({ root: insertBeside(w.root, beside, options.side ?? "right", pane), activePaneId: pane.id, maximizedPaneId: null }));
      useUi.getState().show("terminals");
      await get().start(pane.id);
      return pane.id;
    },

    async start(paneId) {
      const workspace = workspaceOfPane(get().workspaces, paneId);
      const pane = workspace && findPane(workspace.root, paneId);
      if (!pane) return;
      // Claude Code is never started by itself: the pane offers to continue its session, on a click.
      if (pane.profileId === "claude") {
        return set((s) => {
          const { [paneId]: _gone, ...terminalOf } = s.terminalOf;
          return { terminalOf };
        });
      }
      const { settings } = useSettings.getState();
      set((s) => {
        const { [paneId]: _gone, ...failed } = s.failed;
        const { [paneId]: _folder, ...missing } = s.missing;
        return { failed, missing };
      });
      try {
        const info = await platform.terminals.create({ ...(await connection(pane)), profileId: pane.profileId, cwd: pane.cwd, title: pane.title, cols: 80, rows: 24, mode: pane.mode ?? settings.defaultMode, paneId });
        // The pane may have been closed while the shell was starting.
        if (!workspaceOfPane(get().workspaces, paneId)) return void attempt(platform.terminals.close(info.id, true));
        // A newer update may have arrived already: it wins.
        if (!useTerminals.getState().infos[info.id]) useTerminals.getState().put(info);
        set((s) => ({ terminalOf: { ...s.terminalOf, [paneId]: info.id } }));
        change(workspaceOfPane(get().workspaces, paneId)!.id, (w) => ({ root: updatePane(w.root, paneId, { kind: info.kind, profileId: info.profileId }) }));
      } catch (error) {
        const gone = isFolderGone(error) && pane.cwd ? { [paneId]: pane.cwd } : {};
        set((s) => ({ failed: { ...s.failed, [paneId]: true }, missing: { ...s.missing, ...gone } }));
      }
    },

    async closePane(paneId) {
      const terminal = get().terminalOf[paneId];
      const beside = terminal ? busyBesides([terminal]) : [];
      if (terminal) {
        // With a command running beside, the question comes first, even for an idle pane.
        const closed = beside.length > 0 ? false : await attempt(platform.terminals.close(terminal, false));
        if (closed === null) return;
        if (!closed) {
          const running = beside.length === 0 || isBusy(useTerminals.getState().infos[terminal]);
          const body = [running ? t("confirm.closePane.body") : null, beside.length > 0 ? t("confirm.beside.busy") : null].filter(Boolean).join(" ");
          const yes = await useUi.getState().ask({ title: t("confirm.closePane.title"), body, action: t("action.close"), danger: true });
          if (!yes) return;
          if ((await attempt(platform.terminals.close(terminal, true))) === null) return;
        }
      }
      detach(paneId);
      await Promise.all(beside.map((id) => closeBeside(id, true)));
    },

    async closeWorkspace(id) {
      const workspace = get().workspaces.find((w) => w.id === id);
      if (!workspace) return;
      const terminals = panesOf(workspace.root).flatMap((p) => get().terminalOf[p.id] ?? []);
      const busy = terminals.some((terminal) => isBusy(useTerminals.getState().infos[terminal]));
      const beside = busyBesides(terminals);
      if (busy || beside.length > 0) {
        const yes = await useUi.getState().ask({
          title: t("confirm.closeWorkspace.title", { name: workspace.name }),
          body: [busy ? t("confirm.closeWorkspace.body") : null, beside.length > 0 ? t("confirm.beside.busy") : null].filter(Boolean).join(" "),
          action: t("confirm.closeWorkspace.action"),
          danger: true,
        });
        if (!yes) return;
      }
      set((s) => {
        const workspaces = s.workspaces.filter((w) => w.id !== id);
        return { workspaces, activeId: s.activeId === id ? (workspaces[0]?.id ?? null) : s.activeId };
      });
      await Promise.all(terminals.map((terminal) => attempt(platform.terminals.close(terminal, true))));
      await Promise.all(beside.map((id) => closeBeside(id, true)));
    },

    newWorkspace() {
      const workspace = emptyWorkspace(get().workspaces);
      set((s) => ({ workspaces: [...s.workspaces, workspace], activeId: workspace.id }));
      useUi.getState().show("terminals");
    },

    select(id) {
      set({ activeId: id });
      useUi.getState().show("terminals");
    },

    cycleWorkspace() {
      const { workspaces, activeId } = get();
      const next = workspaces[(workspaces.findIndex((w) => w.id === activeId) + 1) % workspaces.length];
      if (next) get().select(next.id);
    },

    rename(id, name) {
      const clean = name.trim().slice(0, 60);
      if (clean) change(id, () => ({ name: clean }));
    },

    activate(paneId) {
      const workspace = workspaceOfPane(get().workspaces, paneId);
      if (workspace && workspace.activePaneId !== paneId) change(workspace.id, () => ({ activePaneId: paneId }));
    },

    cyclePane(step) {
      const workspace = activeWorkspace(get());
      const ids = panesOf(workspace?.root ?? null).map((p) => p.id);
      if (!workspace || ids.length === 0) return;
      const next = ids[(ids.indexOf(workspace.activePaneId ?? "") + step + ids.length) % ids.length]!;
      change(workspace.id, (w) => ({ activePaneId: next, maximizedPaneId: w.maximizedPaneId ? next : null }));
    },

    toggleMaximize(paneId) {
      const workspace = workspaceOfPane(get().workspaces, paneId);
      if (workspace) change(workspace.id, (w) => ({ activePaneId: paneId, maximizedPaneId: w.maximizedPaneId === paneId ? null : paneId }));
    },

    move(paneId, targetId, side) {
      const workspace = workspaceOfPane(get().workspaces, targetId);
      if (workspace) change(workspace.id, (w) => ({ root: movePane(w.root, paneId, targetId, side), activePaneId: paneId }));
    },

    moveToWorkspace(paneId, workspaceId) {
      const source = workspaceOfPane(get().workspaces, paneId);
      const pane = source && findPane(source.root, paneId);
      if (!pane || source.id === workspaceId) return;
      const target = get().workspaces.find((w) => w.id === workspaceId) ?? emptyWorkspace(get().workspaces);
      detach(paneId);
      set((s) => {
        const moved = { ...target, root: insertBeside(target.root, target.activePaneId, "right", pane), activePaneId: paneId, maximizedPaneId: null };
        const exists = s.workspaces.some((w) => w.id === moved.id);
        return { workspaces: exists ? s.workspaces.map((w) => (w.id === moved.id ? moved : w)) : [...s.workspaces, moved], activeId: moved.id };
      });
    },

    resizeSplit(splitId, index, delta) {
      const workspace = activeWorkspace(get());
      if (workspace) change(workspace.id, (w) => ({ root: resize(w.root, splitId, index, delta) }));
    },

    save(id) {
      const workspace = snapshot().workspaces.find((w) => w.id === id);
      if (!workspace?.root) return;
      // Saving under the same name replaces the earlier one.
      const saved = [...get().saved.filter((w) => w.name !== workspace.name), workspace];
      set({ saved });
      void platform.state.saveWorkspaces(saved).catch(() => useUi.getState().fail(t("error.save")));
    },

    openSaved(id) {
      const source = get().saved.find((w) => w.id === id);
      if (!source) return;
      // A saved workspace opens as a fresh set of terminals; last commands are not offered for it.
      const [copy] = restore([{ ...source, root: panesOf(source.root).reduce((root, p) => updatePane(root, p.id, { lastCommand: null }), source.root) }]);
      // A second copy gets its own name, so that two tabs never read the same.
      const taken = new Set(get().workspaces.map((w) => w.name));
      for (let n = 2; taken.has(copy!.name); n++) copy!.name = `${source.name} (${n})`;
      set((s) => ({ workspaces: [...s.workspaces, copy!], activeId: copy!.id }));
      useUi.getState().show("terminals");
      for (const pane of panesOf(copy!.root)) void get().start(pane.id);
    },

    removeSaved(id) {
      const saved = get().saved.filter((w) => w.id !== id);
      set({ saved });
      void platform.state.saveWorkspaces(saved).catch(() => useUi.getState().fail(t("error.save")));
    },

    resume() {
      const previous = get().previous;
      if (!previous) return;
      const sources = previous.workspaces.filter((w) => w.root);
      const copies = restore(sources);
      const active = copies[Math.max(0, sources.findIndex((w) => w.id === previous.activeWorkspaceId))];
      set((s) => ({ workspaces: [...s.workspaces, ...copies], activeId: active?.id ?? s.activeId, previous: null }));
      useUi.getState().show("terminals");
      for (const copy of copies) for (const pane of panesOf(copy.root)) void get().start(pane.id);
    },

    async continueClaude(paneId) {
      const workspace = workspaceOfPane(get().workspaces, paneId);
      const pane = workspace && findPane(workspace.root, paneId);
      if (!pane?.cwd || !pane.claudeSessionId) return false;
      const folder = pane.cwd;
      const started = await platform.claude.start(resumeOptions(folder, pane.claudeSessionId), 80, 24, paneId).catch((error: unknown) => {
        if (isFolderGone(error)) set((s) => ({ missing: { ...s.missing, [paneId]: folder } }));
        return null;
      });
      if (!started) return false;
      if (!workspaceOfPane(get().workspaces, paneId)) {
        void attempt(platform.terminals.close(started.id, true));
        return true;
      }
      useTerminals.getState().put(started);
      set((s) => ({ terminalOf: { ...s.terminalOf, [paneId]: started.id } }));
      change(workspaceOfPane(get().workspaces, paneId)!.id, (current) => ({ root: updatePane(current.root, paneId, { claudeSessionId: started.claudeSessionId }) }));
      return true;
    },

    async openInHome(paneId) {
      const workspace = workspaceOfPane(get().workspaces, paneId);
      if (!workspace) return;
      // No folder asked: the desktop starts at home.
      const home = useSettings.getState().info?.home || null;
      change(workspace.id, (w) => ({ root: updatePane(w.root, paneId, { cwd: home }) }));
      await get().start(paneId);
    },

    dismissOffer(paneId) {
      set((s) => {
        const { [paneId]: _gone, ...offers } = s.offers;
        return { offers };
      });
    },
  };
});

/** The layout as it should be remembered: each pane with its terminal's folder, title and last command. */
function snapshot(): SessionSnapshot {
  const { workspaces, activeId, terminalOf, offers } = useWorkspaces.getState();
  const { infos } = useTerminals.getState();
  return {
    savedAt: Date.now(),
    activeWorkspaceId: activeId,
    workspaces: workspaces.map((w) => ({
      ...w,
      root: panesOf(w.root).reduce((root, pane) => {
        const info = infos[terminalOf[pane.id] ?? ""];
        if (!info) return root;
        return updatePane(root, pane.id, {
          cwd: info.cwd,
          title: info.title,
          mode: info.mode,
          claudeSessionId: info.claudeSessionId ?? offers[pane.id]?.claudeSessionId ?? null,
          lastCommand: info.lastCommand ?? offers[pane.id]?.command ?? null,
        });
      }, w.root),
    })),
  };
}

let timer: ReturnType<typeof setTimeout> | null = null;

function write(): void {
  timer = null;
  const current = snapshot();
  // An empty window never overwrites what "Resume" would bring back.
  if (!useSettings.getState().settings.resumeHistory || !current.workspaces.some((w) => w.root)) return;
  void platform.state.saveSnapshot(current).catch(() => {});
}

function schedule(): void {
  timer ??= setTimeout(write, 300);
}

export function watchSnapshot(): void {
  useWorkspaces.subscribe(schedule);
  useTerminals.subscribe((s, before) => s.infos !== before.infos && schedule());
  window.addEventListener("pagehide", write);
}
