// The projects and what was started from them (SPEC 9). Running means a terminal of its own, in a
// workspace named after the project, where the command is written like any other.
import { findBusyPort, findLocalAddress, mergeChosen } from "@szpshell/core/projects/detect";
import type { PortUser, Project, ProjectAction, ProjectGroup } from "@szpshell/core/types";
import { create } from "zustand";
import { t } from "../i18n";
import { isLive, runNext, startRun, type ActionRun, type RunEvent } from "../lib/projectRun";
import { panesOf } from "../lib/tree";
import { platform } from "../platform";
import { existingController } from "../terminal/registry";
import { submitTo, whenReady } from "./active";
import { useSettings } from "./settings";
import { useTerminals } from "./terminals";
import { useUi } from "./ui";
import { useWorkspaces } from "./workspaces";

export const runKey = (projectId: string, actionId: string) => `${projectId}/${actionId}`;

/** The actions as the user arranged them: his order, names and additions over what was detected. */
export const actionsOf = (project: Project): ProjectAction[] => mergeChosen(project.detected, project.chosen);

export function mainAction(project: Project): ProjectAction | null {
  const shown = actionsOf(project).filter((a) => !a.hidden);
  return shown.find((a) => a.id === project.mainActionId) ?? shown.find((a) => a.role === "start") ?? null;
}

export interface Asking {
  project: Project;
  actions: ProjectAction[];
  resolve: (yes: boolean) => void;
}

interface ProjectsState {
  loaded: "loading" | "ready" | "failed";
  list: Project[];
  branches: Record<string, string | null>;
  runs: Record<string, ActionRun>;
  /** Who holds the busy port of a run. `null`: looked for, nobody found. */
  holders: Record<string, PortUser | null>;
  /** Commands waiting for their first confirmation. */
  asking: Asking | null;
  load: () => Promise<void>;
  add: (path: string) => Promise<boolean>;
  save: (project: Project) => Promise<void>;
  refresh: (id: string) => Promise<void>;
  remove: (id: string) => Promise<void>;
  answer: (yes: boolean) => void;
  start: (projectId: string, actionId: string) => Promise<boolean>;
  startGroup: (projectId: string, group: ProjectGroup) => Promise<void>;
  stop: (key: string) => void;
  endTree: (key: string) => Promise<void>;
  restart: (projectId: string, actionId: string) => Promise<void>;
  endHolder: (key: string) => Promise<void>;
}

const STOP_WAIT = 3000;
const POLL = 700;
const PROBE_EVERY = 1400;
const ADDRESS_WAIT = 60_000;

/** The panes and blocks of each run, kept outside the state: nothing renders from them. */
const panes = new Map<string, string>();
const firstBlock = new Map<string, string | null>();
const probed = new Map<string, number>();
let timer: ReturnType<typeof setInterval> | null = null;

export const useProjects = create<ProjectsState>((set, get) => {
  const fail = () => useUi.getState().fail(t("error.save"));
  const replace = (project: Project) => set((s) => ({ list: s.list.map((p) => (p.id === project.id ? project : p)) }));

  const dispatch = (key: string, event: RunEvent) =>
    set((s) => {
      const run = s.runs[key];
      if (!run) return {};
      const next = runNext(run, event);
      return next === run ? {} : { runs: { ...s.runs, [key]: next } };
    });

  /** Reads what the running actions printed: their end, an address, a busy port. */
  const poll = () => {
    const live = Object.entries(get().runs).filter(([, run]) => isLive(run) || run.busyPort === null);
    if (!live.some(([, run]) => isLive(run))) {
      clearInterval(timer!);
      timer = null;
    }
    for (const [key, run] of live) {
      const info = useTerminals.getState().infos[run.terminalId];
      const keeper = existingController(run.terminalId)?.blocks;
      const block = keeper?.blocks().at(-1);
      const own = block && block.id !== firstBlock.get(key) ? block : null;
      const output = own ? keeper!.outputText(own.id) : "";
      if (output) {
        const busyPort = findBusyPort(output);
        dispatch(key, { type: "output", url: busyPort === null ? findLocalAddress(output) : null, busyPort });
      }
      const gone = !info || info.state === "exited";
      if (isLive(run) && (gone || (own && own.state !== "running") || (info.state === "prompt" && Date.now() - run.since > STOP_WAIT))) {
        dispatch(key, { type: "ended", failed: own?.state === "failed" });
      }
      const now = get().runs[key]!;
      if (now.busyPort !== null && get().holders[key] === undefined) {
        set((s) => ({ holders: { ...s.holders, [key]: null } }));
        void platform.projects.portUser(now.busyPort).then((user) => set((s) => ({ holders: { ...s.holders, [key]: user } })), () => {});
      }
      if (isLive(now) && now.url && !now.answers && Date.now() - (probed.get(key) ?? 0) >= PROBE_EVERY) {
        probed.set(key, Date.now());
        void platform.projects.probe(now.url).then((yes) => yes && dispatch(key, { type: "answered" }), () => {});
      }
    }
  };

  /** Asks to confirm detected commands that never ran; remembers the yes. */
  const confirm = async (project: Project, actions: ProjectAction[]): Promise<boolean> => {
    const unknown = actions.filter((a) => a.source === "detected" && !a.confirmed);
    if (unknown.length === 0) return true;
    get().asking?.resolve(false);
    const yes = await new Promise<boolean>((resolve) => set({ asking: { project, actions: unknown, resolve } }));
    if (yes) {
      const current = get().list.find((p) => p.id === project.id) ?? project;
      const ids = new Set(unknown.map((a) => a.id));
      await get().save({ ...current, chosen: actionsOf(current).map((a) => (ids.has(a.id) ? { ...a, confirmed: true } : a)) });
    }
    return yes;
  };

  /** The pane of this action, reused while it waits at its prompt, else a new one beside the others. */
  const paneFor = async (key: string, project: Project, action: ProjectAction): Promise<string> => {
    const workspaces = useWorkspaces.getState();
    const known = panes.get(key);
    const terminal = known ? useTerminals.getState().infos[workspaces.terminalOf[known] ?? ""] : undefined;
    const home = workspaces.workspaces.find((w) => panesOf(w.root).some((p) => p.id === known));
    if (known && home && terminal?.state === "prompt") {
      workspaces.select(home.id);
      workspaces.activate(known);
      return known;
    }
    const existing = workspaces.workspaces.find((w) => w.name === project.name);
    if (existing) workspaces.select(existing.id);
    else workspaces.newWorkspace();
    const cwd = action.cwd ? `${project.path}\\${action.cwd}` : project.path;
    const profile = useSettings.getState().settings.defaultProfileId;
    const last = existing ? panesOf(existing.root).at(-1)?.id : undefined;
    const pane = await useWorkspaces.getState().open({ profileId: profile, cwd, title: action.label, ...(last ? { beside: last, side: "right" as const } : {}) });
    if (!existing) useWorkspaces.getState().rename(useWorkspaces.getState().activeId!, project.name);
    return pane;
  };

  const launch = async (project: Project, action: ProjectAction): Promise<boolean> => {
    const key = runKey(project.id, action.id);
    if (isLive(get().runs[key])) return true;
    const paneId = await paneFor(key, project, action);
    const ready = await whenReady(paneId);
    if (!ready) {
      useUi.getState().fail(t("projects.noTerminal"));
      return false;
    }
    panes.set(key, paneId);
    firstBlock.set(key, existingController(ready.info.id)?.blocks?.blocks().at(-1)?.id ?? null);
    if (!(await submitTo(ready.info, action.command))) return false;
    probed.delete(key);
    set((s) => {
      const { [key]: _gone, ...holders } = s.holders;
      return { holders, runs: { ...s.runs, [key]: startRun(ready.info.id, Date.now()) } };
    });
    timer ??= setInterval(poll, POLL);
    return true;
  };

  /** Resolves true once the run's address answers. */
  const answering = (key: string) =>
    new Promise<boolean>((resolve) => {
      const since = Date.now();
      const check = () => {
        const run = get().runs[key];
        if (run?.answers) return resolve(true);
        if (!isLive(run) || Date.now() - since > ADDRESS_WAIT) return resolve(false);
        setTimeout(check, 200);
      };
      check();
    });

  const actionById = (projectId: string, actionId: string) => {
    const project = get().list.find((p) => p.id === projectId);
    const action = project && actionsOf(project).find((a) => a.id === actionId);
    return project && action ? { project, action } : null;
  };

  return {
    loaded: "loading",
    list: [],
    branches: {},
    runs: {},
    holders: {},
    asking: null,
    async load() {
      try {
        const list = await platform.projects.list();
        set({ list, loaded: "ready" });
        const branches = await Promise.all(list.map((p) => platform.files.gitBranch(p.path).catch(() => null)));
        set({ branches: Object.fromEntries(list.map((p, i) => [p.id, branches[i]!])) });
      } catch {
        set({ loaded: "failed" });
      }
    },
    async add(path) {
      try {
        if (!(await platform.projects.add(path))) return false;
        await get().load();
        return true;
      } catch {
        fail();
        return false;
      }
    },
    async save(project) {
      replace(project);
      await platform.projects.save(project).catch(fail);
    },
    async refresh(id) {
      const found = await platform.projects.refresh(id).catch(() => null);
      if (!found) return useUi.getState().fail(t("projects.refreshFailed"));
      replace(found);
      useUi.getState().tell(t("projects.refreshed", { name: found.name }));
    },
    async remove(id) {
      await platform.projects.remove(id).catch(fail);
      set((s) => ({ list: s.list.filter((p) => p.id !== id) }));
    },
    answer(yes) {
      const asking = get().asking;
      set({ asking: null });
      asking?.resolve(yes);
    },
    async start(projectId, actionId) {
      const found = actionById(projectId, actionId);
      if (!found || !(await confirm(found.project, [found.action]))) return false;
      return launch(found.project, found.action);
    },
    async startGroup(projectId, group) {
      const project = get().list.find((p) => p.id === projectId);
      if (!project) return;
      const actions = group.actionIds.flatMap((id) => actionsOf(project).filter((a) => a.id === id));
      if (actions.length === 0 || !(await confirm(project, actions))) return;
      for (const [index, action] of actions.entries()) {
        if (!(await launch(project, action))) return;
        if (group.waitForAddress && index + 1 < actions.length && !(await answering(runKey(projectId, action.id)))) {
          return useUi.getState().fail(t("projects.group.noAddress", { name: action.label }));
        }
      }
    },
    stop(key) {
      const run = get().runs[key];
      if (!run) return;
      dispatch(key, { type: "stop" });
      existingController(run.terminalId)?.interrupt();
      setTimeout(() => dispatch(key, { type: "stop-timeout" }), STOP_WAIT);
      timer ??= setInterval(poll, POLL);
    },
    async endTree(key) {
      const run = get().runs[key];
      if (!run) return;
      if (!(await platform.projects.endTree(run.terminalId).catch(() => false))) useUi.getState().fail(t("projects.endTree.failed"));
    },
    async restart(projectId, actionId) {
      const key = runKey(projectId, actionId);
      if (isLive(get().runs[key])) {
        get().stop(key);
        const since = Date.now();
        while (isLive(get().runs[key])) {
          if (Date.now() - since > STOP_WAIT + POLL) return;
          await new Promise((resolve) => setTimeout(resolve, 100));
        }
      }
      await get().start(projectId, actionId);
    },
    async endHolder(key) {
      const user = get().holders[key];
      if (!user || user.system) return;
      const yes = await useUi.getState().ask({
        title: t("projects.port.endTitle", { name: user.name ?? String(user.pid) }),
        body: t("projects.port.endBody", { pid: String(user.pid), port: String(user.port) }),
        action: t("projects.port.end"),
        danger: true,
      });
      if (!yes) return;
      if (!(await platform.projects.endPortUser(user.port, user.pid).catch(() => false))) return useUi.getState().fail(t("projects.port.endFailed"));
      set((s) => {
        const { [key]: _run, ...runs } = s.runs;
        const { [key]: _holder, ...holders } = s.holders;
        return { runs, holders };
      });
      useUi.getState().tell(t("projects.port.ended", { port: String(user.port) }));
    },
  };
});
