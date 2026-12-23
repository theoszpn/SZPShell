// The whole ClaudeApi of the browser platform. `?claude=<name>` chooses the story:
//   simple, subagents, permission, question, plan, limit, error, compaction  played by "New session"
//   four, night, limited                                                    already there at start
//   starting                                                                a session that has not answered yet
//   mcp                                                                     a tool SZPShell does not know, asking
//   unread                                                                  no night check can be read
//   missing                                                                 Claude Code not installed
//   empty                                                                   installed, no past session
import type { ClaudeApi } from "@szpshell/core/api";
import { buildClaudeArgs, displayCommand } from "@szpshell/core/claude/settings";
import { buildSummary } from "@szpshell/core/claude/summary";
import { NIGHT_FACTS, type NewSessionOptions, type NightCheck, type TerminalInfo } from "@szpshell/core/types";
import { baseName } from "../../../lib/paths";
import { branchOf } from "../disk";
import type { BrowserTerminals } from "../terminals";
import { Engine, Run, realClock, type Clock, type Script } from "./engine";
import { HOUR, Kit, MINUTE, SECOND } from "./kit";
import { CLEANUP_DAYS, pastSessions, preview } from "./past";
import { followUp, header, NIGHT_LENGTH, SCENARIO_NAMES, SCENARIOS, type ScenarioName } from "./scenarios";
import { ClaudeTerm } from "./term";

const METEO = "C:\\Projets\\meteo";
const CARNET = "C:\\Projets\\carnet";
const JARDIN = "C:\\Projets\\jardin-connecte";

interface Live {
  kit: Kit;
  term: ClaudeTerm;
  info: TerminalInfo;
}

export interface BrowserClaude {
  api: ClaudeApi;
  engine: Engine;
}

export function createClaude(terminals: BrowserTerminals, scenario: string | null, clock: Clock = realClock): BrowserClaude {
  const engine = new Engine(clock);
  const live = new Map<string, Live>();
  let next = 1;
  let awake = false;
  const installed = scenario !== "missing";

  function open(folder: string, ago: number, options: { night?: boolean; name?: string | null; model?: string | null; cols?: number; rows?: number; paneId?: string | null }, story: (kit: Kit) => Script): Live {
    const id = `sim-${next++}`;
    const run: Run = new Run(engine, ago, () => followUp(entry.kit));
    let term!: ClaudeTerm;
    const info = terminals.spawn({ profileId: "claude", cwd: folder, cols: options.cols ?? 80, rows: options.rows ?? 24, title: baseName(folder), paneId: options.paneId ?? null, claudeSessionId: id }, (host) => {
      term = new ClaudeTerm(engine, id, host);
      return term;
    });
    engine.create(id, folder, run.now(), { terminalId: info.id, night: options.night ?? false, name: options.name ?? null });
    const kit = new Kit(engine, id, folder, run, term);
    if (options.model) kit.model = options.model;
    kit.name = options.name ?? null;
    term.attachKit(kit);
    term.say(header(folder, kit.model));
    const entry: Live = { kit, term, info };
    live.set(id, entry);
    term.onClear = () => clear(entry, id);
    engine.start(id, run.play(story(kit)));
    return entry;
  }

  /** `/clear`: the session ends and another takes its terminal. The old one lets go of it first. */
  function clear(old: Live, oldId: string): void {
    const id = `sim-${next++}`;
    old.kit.end();
    engine.run(oldId)?.cancel();
    engine.patch(oldId, { terminalId: null });
    live.delete(oldId);
    const { folder } = old.kit;
    const run: Run = new Run(engine, 0, () => followUp(entry.kit));
    engine.create(id, folder, run.now(), { terminalId: old.info.id });
    const kit = new Kit(engine, id, folder, run, old.term);
    kit.model = old.kit.model;
    old.term.adopt(id);
    old.term.attachKit(kit);
    const entry: Live = { kit, term: old.term, info: old.info };
    live.set(id, entry);
    old.term.onClear = () => clear(entry, id);
    engine.start(
      id,
      run.play(
        (function* () {
          kit.start("clear");
          yield* followUp(kit);
        })(),
      ),
    );
  }

  function preload(): void {
    if (scenario === "night") {
      open(METEO, NIGHT_LENGTH + 2 * MINUTE, { night: true, name: "nuit-capteurs" }, (kit) => SCENARIOS.night(kit));
    } else if (scenario === "starting") {
      open(CARNET, 0, { name: "first-visit" }, (kit) => SCENARIOS.starting(kit));
    } else if (scenario === "mcp") {
      open(METEO, 2 * MINUTE, { name: "station-api" }, (kit) => SCENARIOS.mcp(kit));
    } else if (scenario === "limited") {
      engine.create("outside-1", CARNET, clock.now() - 25 * MINUTE, { source: "limited", name: "terminal-externe", state: { value: "working", updatedAt: clock.now() } });
    } else if (scenario === "four") {
      open(JARDIN, 19 * MINUTE, {}, (kit) => SCENARIOS.simple(kit, "Add the dry-soil threshold to the settings"));
      open(METEO, 14 * MINUTE, { model: "Opus 5.5", name: "station-api" }, function* (kit) {
        kit.start();
        kit.status({ context: 34, five: 62, seven: 41 });
        kit.prompt("Make the station client survive a station that stops answering");
        kit.todos([["Map the service", "completed"], ["Add a time-out", "completed"], ["Write the tests", "in_progress"], ["Update the README", "pending"]]);
        const first = kit.agent("Explore", "Find every call of the weather service");
        const second = kit.agent("general-purpose", "Write tests for the time-out");
        const third = kit.agent("reviewer", "Review the retry logic");
        yield { type: "wait", ms: 3 * MINUTE };
        kit.agentEnd(first, "Three calls, all in src/stations.ts.");
        yield* kit.tool("Grep", { pattern: "fetchStation" }, SECOND, { agent: second.id });
        yield* kit.tool("Read", { file_path: `${kit.folder}\\src\\stations.ts` }, SECOND, { agent: third.id });
        kit.grow(12, 96, 23);
        kit.file("src/stations.ts", 61, 19);
        kit.file("tests/stations.test.ts", 35, 4);
        kit.stop("The tests and the review are running. I will report when both are back.");
        yield { type: "wait", ms: 24 * HOUR };
      });
      open(CARNET, 7 * MINUTE, {}, (kit) => SCENARIOS.permission(kit, "Add a script that exports the notes to CSV"));
      open(METEO, 9 * MINUTE, { name: "doc-pages" }, (kit) => SCENARIOS.error(kit, "Summarise what changed in the pages this week"));
      open(JARDIN, 3 * MINUTE, { name: "wiring-notes" }, (kit) => SCENARIOS.question(kit, "Keep a log of the sensor readings"));
    }
  }

  if (installed) preload();

  const chosen: ScenarioName | null = SCENARIO_NAMES.includes(scenario as ScenarioName) && scenario !== "night" ? (scenario as ScenarioName) : null;

  // As strict as the desktop (desktop/src/validate.ts), so that web tests catch a call made too early.
  const checkFolder = (folder: string): void => {
    if (!/^[A-Za-z]:\\/.test(folder)) throw new Error("invalid folder");
  };

  const api: ClaudeApi = {
    available: async () => ({ installed, version: installed ? "2.1.355" : null }),
    sessions: async () => engine.sessions(),
    limits: async () => engine.limits,
    async commandLine(options) {
      checkFolder(options.folder);
      return displayCommand(buildClaudeArgs(options, null, null));
    },
    async start(options: NewSessionOptions, cols, rows, paneId = null) {
      checkFolder(options.folder);
      if (!installed) return null;
      const past = options.resumeId ? pastSessions(clock.now()).find((p) => p.id === options.resumeId) : undefined;
      const model = options.model ? { opus: "Opus 5.5", sonnet: "Sonnet 5.5", haiku: "Haiku 4.5", fable: "Fable" }[options.model] ?? options.model : null;
      const entry = open(options.folder, 0, { night: options.night ?? false, name: options.name ?? past?.name ?? null, model, cols, rows, paneId }, function* (kit) {
        kit.mode = options.mode;
        if (options.effort) kit.effort = options.effort;
        if (chosen && !options.resumeId) return yield* SCENARIOS[chosen](kit, options.prompt ?? undefined);
        kit.start(options.resumeId ? "resume" : "startup");
        kit.status({ context: options.resumeId ? 37 : 6, five: 24, seven: 31 });
        if (options.prompt) return yield* SCENARIOS.simple(kit, options.prompt);
      });
      return { ...entry.info };
    },
    events: async (id, from, to) => engine.events(id, from, to),
    async git(id) {
      const session = engine.session(id);
      const facts = live.get(id)?.kit.facts;
      const same = engine.sessions().filter((s) => s.folder === session?.folder && s.state.value !== "ended").length;
      const available = session !== null && branchOf(session.folder) !== null;
      return { available, files: available ? [...(facts?.files ?? [])] : [], commits: available ? [...(facts?.commits ?? [])] : [], shared: same > 1, updatedAt: clock.now() };
    },
    answerPermission: async (sessionId, requestId, answer) => engine.answer(sessionId, requestId, answer),
    answerQuestion: async () => false,
    async stop(id) {
      const entry = live.get(id);
      if (!entry) return false;
      entry.term.stop();
      return true;
    },
    sendPrompt: async (id, text) => live.get(id)?.term.send(text) ?? false,
    async rename(id, name) {
      const clean = name.trim().slice(0, 120);
      const entry = live.get(id);
      if (entry) entry.kit.name = clean || null;
      engine.patch(id, { name: clean || null });
    },
    async past(query, limit) {
      const wanted = query.trim().toLowerCase();
      const all = scenario === "empty" || !installed ? [] : pastSessions(clock.now());
      const found = all.filter((p) => !wanted || [p.folder, p.name, p.firstPrompt, p.lastActivity ? new Date(p.lastActivity).toISOString().slice(0, 10) : ""].some((v) => v?.toLowerCase().includes(wanted)));
      return { sessions: found.slice(0, limit), cleanupDays: CLEANUP_DAYS };
    },
    preview: async (id) => preview(id, clock.now()),
    async nightChecks(folder, mode): Promise<NightCheck[]> {
      checkFolder(folder);
      const repository = branchOf(folder) !== null;
      if (scenario === "unread") {
        return Object.entries(NIGHT_FACTS).map(([checkId, keys]) => ({
          id: checkId as NightCheck["id"],
          state: "unknown",
          facts: Object.fromEntries(keys.map((key) => [key, null])),
        }));
      }
      return [
        { id: "power", state: "ok", facts: { plugged: true } },
        { id: "disk", state: "ok", facts: { freeGb: 214 } },
        // As the desktop: nothing holds the computer awake until a night session runs.
        { id: "awake", state: awake ? "ok" : "warning", facts: { on: awake } },
        { id: "windows-update", state: "unknown", facts: { restartPending: null, paused: null } },
        { id: "permission-mode", state: mode === "auto" || mode === "acceptEdits" ? "ok" : "problem", facts: { mode, deniesQuestions: false } },
        { id: "auto-continue", state: "warning", facts: { value: false } },
        { id: "git-clean", state: !repository ? "unknown" : "warning", facts: { repository, changes: repository ? 2 : null } },
        { id: "trusted", state: "ok", facts: { trusted: true } },
      ];
    },
    keepAwake: async (on) => (awake = on),
    async summary(id) {
      const session = engine.session(id);
      if (!session) return null;
      const facts = live.get(id)?.kit.facts;
      return buildSummary(session, engine.events(id), { commits: facts?.commits ?? [], files: facts?.files ?? [] }, facts?.reports ?? [], clock.now());
    },
    deleteEvents: async (id) => engine.forget(id),
    openInSzpflow: async () => false,
    async remove(id) {
      const session = engine.session(id);
      if (!session || session.state.value !== "ended") return false;
      live.delete(id);
      engine.drop(id);
      return true;
    },
    onSession: (listener) => engine.sessionChanged.add(listener),
    onEvent: (listener) => engine.eventAdded.add(listener),
    onLimits: (listener) => engine.limitsChanged.add(listener),
  };

  return { api, engine };
}
