// The projects and what was started from them (SPEC 9). Running means a terminal of its own, in a
// workspace named after the project, where the command is written like any other.
import { findBusyPort, findLocalAddress, mergeChosen } from "@szpshell/core/projects/detect";
import type { PortUser, Project, ProjectAction, ProjectGroup } from "@szpshell/core/types";
import { create } from "zustand";
import { t } from "../i18n";
import { actionShell, actionFolder, isLive, paneChoice, runNext, sameFolder, startRun, type ActionRun, type RunEvent } from "../lib/projectRun";
import { panesOf } from "../lib/tree";
import { platform } from "../platform";
import { goTo } from "../terminal/goTo";
import { existingController } from "../terminal/registry";
import { insertText, submitTo, whenReady, type Active } from "./active";
import { useSettings } from "./settings";
import { useTerminals } from "./terminals";
import { useUi } from "./ui";
import { useWorkspaces } from "./workspaces";

export const runKey = (projectId: string, actionId: string) => `${projectId}/${actionId}`;

/** The actions as the user arranged them: his order, names and additions over what was detected. */
export function actionsOf(project: Project): ProjectAction[] {
  // A detected command the user rewrote keeps its id: his own, listed first, replaces the detected one.
  const seen = new Set<string>();
  return mergeChosen(project.detected, project.chosen).filter((a) => !seen.has(a.id) && seen.add(a.id));
}

export function mainAction(project: Project): ProjectAction | null {
  const shown = actionsOf(project).filter((a) => !a.hidden);
  return shown.find((a) => a.id === project.mainActionId) ?? shown.find((a) => a.role === "start") ?? null;
}

export interface Asking {
  project: Project;
  actions: ProjectAction[];
  resolve: (yes: boolean) => void;
}

/** Why the last start of an action ran nothing. */
export interface RunProblem {
  kind: "missing" | "unreached";
  folder: string;
}

interface ProjectsState {
  loaded: "loading" | "ready" | "failed";
  list: Project[];
  branches: Record<string, string | null>;
  runs: Record<string, ActionRun>;
  /** Who holds the busy port of a run. `null`: looked for, nobody found. */
  holders: Record<string, PortUser | null>;
  problems: Record<string, RunProblem>;
  dismissProblem: (key: string) => void;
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
  /** Writes a variant of an action's command at a PowerShell prompt in its folder, without running it. */
  offer: (projectId: string, actionId: string, command: string) => Promise<void>;
}

const STOP_WAIT = 3000;
/** How long after Stop the output is watched for cmd's batch question. */
const QUESTION_WAIT = 2000;
const QUESTION_POLL = 100;
const POLL = 700;
const PROBE_EVERY = 1400;
const ADDRESS_WAIT = 60_000;
const FOLDER_WAIT = 10_000;

/** "(Y/N)?", "(O/N) ?": cmd's question after Ctrl+C in a batch file, in the system's language. */
const BATCH_QUESTION = /\([A-Za-zÀ-ÿ]\s*\/\s*[A-Za-zÀ-ÿ]\)\s*\?\s*$/;
const questionsIn = (output: string) => output.split("\n").filter((line) => BATCH_QUESTION.test(line)).length;

/** True when the output ends with a batch question that was not there in `before`. */
export function asksToEndBatch(output: string, before = ""): boolean {
  return BATCH_QUESTION.test(output.trimEnd().split("\n").at(-1)!) && questionsIn(output) > questionsIn(before);
}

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

  /** The block of the run's own command in its terminal, once the shell has marked it. */
  const ownBlock = (key: string, terminalId: string) => {
    const keeper = existingController(terminalId)?.blocks;
    const block = keeper?.blocks().at(-1);
    return block && block.id !== firstBlock.get(key) ? { block, output: keeper!.outputText(block.id) } : null;
  };

  /**
   * npm.cmd and the other .cmd launchers answer Ctrl+C with a question, which a second Ctrl+C ends in
   * any language. It is sent only once the question shows: a program that shuts down cleanly on the
   * first one (a server, docker compose) would be killed by a second.
   */
  const endBatchQuestion = (key: string, terminalId: string, before: string) => {
    const since = Date.now();
    const look = () => {
      const run = get().runs[key];
      if (!run || !isLive(run) || run.terminalId !== terminalId) return;
      if (asksToEndBatch(ownBlock(key, terminalId)?.output ?? "", before)) return existingController(terminalId)?.interrupt();
      if (Date.now() - since < QUESTION_WAIT) setTimeout(look, QUESTION_POLL);
    };
    setTimeout(look, QUESTION_POLL);
  };

  /** Reads what the running actions printed: their end, an address, a busy port. */
  const poll = () => {
    const live = Object.entries(get().runs).filter(([, run]) => isLive(run) || run.busyPort === null);
    if (!live.some(([, run]) => isLive(run))) {
      clearInterval(timer!);
      timer = null;
    }
    for (const [key, run] of live) {
      const info = useTerminals.getState().infos[run.terminalId];
      const found = ownBlock(key, run.terminalId);
      const own = found?.block;
      const output = found?.output ?? "";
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
    const unknown = actions.filter((a) => !a.confirmed);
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

  const problem = (key: string, kind: RunProblem["kind"], folder: string): false => {
    set((s) => ({ problems: { ...s.problems, [key]: { kind, folder } } }));
    return false;
  };

  const exists = (folder: string) =>
    platform.files.stat([folder]).then(
      ([found]) => Boolean(found?.exists && found.dir),
      () => false,
    );

  /** The pane of this action while it waits at its prompt, else a new one beside the others. */
  const paneFor = async (key: string, project: Project, action: ProjectAction, folder: string): Promise<string> => {
    const workspaces = useWorkspaces.getState();
    const known = panes.get(key);
    const terminal = known ? useTerminals.getState().infos[workspaces.terminalOf[known] ?? ""] : undefined;
    // On a Mac the default terminal says whether the user works in zsh or bash.
    const shell = actionShell(useSettings.getState().settings.defaultProfileId);
    const home = workspaces.workspaces.find((w) => panesOf(w.root).some((p) => p.id === known));
    if (known && home && paneChoice(terminal, folder, shell) !== "new") {
      workspaces.select(home.id);
      workspaces.activate(known);
      return known;
    }
    const existing = workspaces.workspaces.find((w) => w.name === project.name);
    if (existing) workspaces.select(existing.id);
    else workspaces.newWorkspace();
    const last = existing ? panesOf(existing.root).at(-1)?.id : undefined;
    const pane = await useWorkspaces.getState().open({ profileId: shell, cwd: folder, title: action.label, ...(last ? { beside: last, side: "right" as const } : {}) });
    if (!existing) useWorkspaces.getState().rename(useWorkspaces.getState().activeId!, project.name);
    return pane;
  };

  /** Waits until the terminal reports the folder at its prompt. */
  const arrived = async (paneId: string, folder: string): Promise<Active | null> => {
    const since = Date.now();
    do {
      const active = await whenReady(paneId);
      if (!active || sameFolder(active.info.cwd, folder)) return active;
      await new Promise((resolve) => setTimeout(resolve, 100));
    } while (Date.now() - since < FOLDER_WAIT);
    return null;
  };

  /** A pane of this action standing at its prompt in the folder, or null once the reason is said. */
  const readyPane = async (key: string, project: Project, action: ProjectAction): Promise<Active | null> => {
    const folder = actionFolder(project.path, action.cwd);
    get().dismissProblem(key);
    const nothing = (kind: RunProblem["kind"]) => {
      problem(key, kind, folder);
      return null;
    };
    if (!(await exists(folder))) return nothing("missing");
    let paneId = await paneFor(key, project, action, folder);
    // The desktop refused the folder: the empty pane goes, the card says why.
    const refused = async () => {
      if (!useWorkspaces.getState().missing[paneId]) return false;
      await useWorkspaces.getState().closePane(paneId);
      problem(key, "missing", folder);
      return true;
    };
    let ready = await whenReady(paneId);
    if (!ready) {
      if (!(await refused())) useUi.getState().fail(t("projects.noTerminal"));
      return null;
    }
    // Elsewhere (the user moved, or his profile does): go there first, as a click on a folder does.
    if (!sameFolder(ready.info.cwd, folder)) {
      paneId = await goTo(ready.info.id, paneId, folder);
      ready = await arrived(paneId, folder);
      if (!ready) return (await refused()) ? null : nothing("unreached");
    }
    panes.set(key, paneId);
    return ready;
  };

  const launch = async (project: Project, action: ProjectAction): Promise<boolean> => {
    const key = runKey(project.id, action.id);
    if (isLive(get().runs[key])) return true;
    const ready = await readyPane(key, project, action);
    if (!ready) return false;
    firstBlock.set(key, existingController(ready.info.id)?.blocks?.blocks().at(-1)?.id ?? null);
    if (!(await submitTo(ready.info, action.command, actionFolder(project.path, action.cwd)))) return false;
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
    problems: {},
    dismissProblem(key) {
      set((s) => {
        const { [key]: _gone, ...problems } = s.problems;
        return { problems };
      });
    },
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
      if (!found) return false;
      // Nothing to confirm for a folder that is gone.
      const folder = actionFolder(found.project.path, found.action.cwd);
      if (!(await exists(folder))) return problem(runKey(projectId, actionId), "missing", folder);
      if (!(await confirm(found.project, [found.action]))) return false;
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
      const before = ownBlock(key, run.terminalId)?.output ?? "";
      existingController(run.terminalId)?.interrupt();
      // Pressed again while stopping, the key goes through but one watch is enough.
      if (run.phase === "running") endBatchQuestion(key, run.terminalId, before);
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
    async offer(projectId, actionId, command) {
      const found = actionById(projectId, actionId);
      // The run's own terminal while it waits there: never whatever happens to be active.
      if (found && (await readyPane(runKey(projectId, actionId), found.project, found.action))) await insertText(command);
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
