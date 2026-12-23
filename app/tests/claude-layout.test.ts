// What the Claude view remembers, and the life of the shell opened beside a session.
import { beforeEach, describe, expect, it, vi } from "vitest";
import { newSession } from "@szpshell/core/claude/session";
import type { CreateTerminalOptions } from "@szpshell/core/api";
import type { ClaudeSession, TerminalInfo } from "@szpshell/core/types";

const made: CreateTerminalOptions[] = [];
const closed: Array<[string, boolean]> = [];
let busy = false;

vi.mock("../src/platform", () => ({
  platform: {
    terminals: {
      create: async (options: CreateTerminalOptions) => {
        made.push(options);
        return { id: `b${made.length}`, state: "prompt", cwd: options.cwd, paneId: options.paneId } as TerminalInfo;
      },
      close: async (id: string, force: boolean) => {
        if (busy && !force) return false;
        closed.push([id, force]);
        return true;
      },
    },
    claude: {},
    system: {},
  },
}));

const store = new Map<string, string>();
vi.stubGlobal("localStorage", {
  getItem: (key: string) => store.get(key) ?? null,
  setItem: (key: string, value: string) => void store.set(key, value),
});

const { parseKept, useClaude } = await import("../src/state/claude");
const { besidePane, closeBeside, connectCompanions, openBeside, sessionOfPane } = await import("../src/state/companion");
const { useTerminals } = await import("../src/state/terminals");
const { useUi } = await import("../src/state/ui");
const { removeSession } = await import("../src/views/claude/actions");
const { useWorkspaces } = await import("../src/state/workspaces");

describe("what the view remembers", () => {
  it("turns the two former views into Sessions", () => {
    expect(parseKept('{"mode":"grid"}').mode).toBe("sessions");
    expect(parseKept('{"mode":"focus"}').mode).toBe("sessions");
    expect(parseKept('{"mode":"timeline","drafts":{"a":"x"}}')).toMatchObject({ mode: "timeline", drafts: { a: "x" } });
    expect(parseKept(null)).toMatchObject({ mode: "sessions", strip: true, details: true, autoHide: true });
    expect(parseKept("not json").mode).toBe("sessions");
  });

  it("keeps the toggles with the view", () => {
    useClaude.getState().toggle("strip");
    useClaude.getState().toggle("autoHide");
    useClaude.getState().setMode("dashboard");
    expect(parseKept(store.get("szpshell.claude-view")!)).toMatchObject({ mode: "dashboard", strip: false, details: true, autoHide: false });
  });
});

describe("the shell beside a session", () => {
  const session: ClaudeSession = { ...newSession("s1", "C:\\Projets\\meteo", 0).session, terminalId: "own" };
  const info = (id: string) => ({ id, state: "prompt" }) as TerminalInfo;
  let off: (() => void) | undefined;

  beforeEach(() => {
    off?.();
    made.length = closed.length = 0;
    busy = false;
    useClaude.setState({ sessions: { s1: session }, beside: {} });
    useTerminals.setState({ infos: { own: info("own") } });
    off = connectCompanions();
  });

  it("opens once, in the session's folder, without a workspace pane", async () => {
    await Promise.all([openBeside(session), openBeside(session)]);
    await openBeside(session);
    expect(made).toHaveLength(1);
    expect(made[0]).toMatchObject({ cwd: "C:\\Projets\\meteo", paneId: besidePane("s1") });
    expect(sessionOfPane(made[0]!.paneId)).toBe("s1");
    expect(useClaude.getState().beside["s1"]?.terminalId).toBe("b1");
  });

  it("asks before closing one that runs something", async () => {
    await openBeside(session);
    busy = true;
    const closing = closeBeside("s1");
    await vi.waitFor(() => expect(useUi.getState().question).not.toBeNull());
    useUi.getState().answer(false);
    expect(await closing).toBe(false);
    expect(useClaude.getState().beside["s1"]).toBeDefined();
  });

  it("ends when the session is removed", async () => {
    await openBeside(session);
    useClaude.setState({ sessions: {} });
    await vi.waitFor(() => expect(useClaude.getState().beside).toEqual({}));
    expect(closed).toEqual([["b1", true]]);
  });

  it("ends when the session's own terminal is gone", async () => {
    await openBeside(session);
    useTerminals.getState().drop("own");
    await vi.waitFor(() => expect(useClaude.getState().beside).toEqual({}));
    expect(closed).toEqual([["b1", true]]);
  });
});

describe("a command running in the shell beside", () => {
  const session: ClaudeSession = { ...newSession("s1", "C:\\Projets\\meteo", 0).session, terminalId: "own" };
  const info = (id: string, state = "prompt") => ({ id, state }) as TerminalInfo;
  const question = () => useUi.getState().question;
  let off: (() => void) | undefined;

  beforeEach(async () => {
    off?.();
    made.length = closed.length = 0;
    busy = false;
    useUi.setState({ question: null });
    useClaude.setState({ sessions: { s1: session }, beside: {}, slots: ["s1"], selected: "s1", owners: {} });
    useTerminals.setState({ infos: { own: info("own") } });
    off = connectCompanions();
    await openBeside(session);
    useTerminals.getState().put(info("b1", "running"));
  });

  const pane = () => {
    useWorkspaces.setState({ terminalOf: { p1: "own" }, activeId: "w", workspaces: [{ id: "w", name: "w", activePaneId: "p1", maximizedPaneId: null, root: { type: "pane", pane: { id: "p1", profileId: "powershell", kind: "powershell", cwd: null, title: null, claudeSessionId: null, lastCommand: null, mode: null } } }] });
  };

  for (const [what, close] of [["its pane", () => useWorkspaces.getState().closePane("p1")], ["its workspace", () => useWorkspaces.getState().closeWorkspace("w")]] as const) {
    it(`is asked about before ${what} closes`, async () => {
      pane();
      const refused = close();
      await vi.waitFor(() => expect(question()).not.toBeNull());
      expect(question()!.body).toContain("beside");
      useUi.getState().answer(false);
      await refused;
      expect(closed).toEqual([]);
      const agreed = close();
      await vi.waitFor(() => expect(question()).not.toBeNull());
      useUi.getState().answer(true);
      await agreed;
      expect(closed).toContainEqual(["own", true]);
      expect(closed).toContainEqual(["b1", true]);
      expect(useClaude.getState().beside).toEqual({});
    });
  }

  it("is named when the ended session is removed, and stopped only after a yes", async () => {
    useClaude.setState({ remove: async () => (useClaude.setState({ sessions: {} }), true) });
    const removing = removeSession(session);
    await vi.waitFor(() => expect(question()).not.toBeNull());
    expect(question()!.body).toContain("beside");
    expect(closed).toEqual([]);
    useUi.getState().answer(true);
    await removing;
    expect(closed).toEqual([["b1", true]]);
  });

  it("is never stopped without a question when the session's terminal goes", () => {
    useTerminals.getState().drop("own");
    expect(closed).toEqual([]);
    expect(useClaude.getState().beside["s1"]).toBeDefined();
  });

  it("cannot be pinned once the session has no terminal", () => {
    useClaude.setState({ sessions: { s1: session, s2: { ...session, id: "s2", terminalId: null } } });
    useClaude.getState().pin("s2");
    expect(useClaude.getState().slots).toEqual(["s1"]);
  });
});
