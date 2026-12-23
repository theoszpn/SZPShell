// Stop on a project action: the second Ctrl+C is only for cmd's batch question.
import type { Project } from "@szpshell/core/types";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const terminal = vi.hoisted(() => ({ interrupts: 0, output: "", block: "before", state: "running" }));

vi.mock("../src/platform", () => ({ platform: { files: { stat: async () => [{ exists: true, dir: true }] }, projects: {} } }));
vi.mock("../src/terminal/registry", () => ({
  existingController: () => ({
    interrupt: () => void terminal.interrupts++,
    blocks: { blocks: () => [{ id: terminal.block, state: "running" }], outputText: () => terminal.output },
  }),
}));
vi.mock("../src/terminal/goTo", () => ({ goTo: async () => "pane" }));
vi.mock("../src/state/active", () => ({
  insertText: async () => {},
  whenReady: async () => ({ info: { id: "t1", cwd: "C:\\p" } }),
  submitTo: async () => {
    terminal.block = "own";
    return true;
  },
}));
vi.mock("../src/state/terminals", () => ({ useTerminals: { getState: () => ({ infos: { t1: { state: terminal.state } } }) } }));
vi.mock("../src/state/ui", () => ({ useUi: { getState: () => ({ fail: () => {} }) } }));
vi.mock("../src/state/workspaces", () => {
  const state = { terminalOf: {}, workspaces: [], missing: {}, activeId: "w", newWorkspace: () => {}, open: async () => "pane", rename: () => {} };
  return { useWorkspaces: { getState: () => state } };
});

import { asksToEndBatch, runKey, useProjects } from "../src/state/projects";

const ENGLISH = "Terminate batch job (Y/N)?";
const FRENCH = "Terminer le programme de commandes (O/N) ?";

describe("cmd's batch question", () => {
  it("is found in any language, with or without a space before the question mark", () => {
    for (const line of [ENGLISH, FRENCH, "^CTerminate batch job (Y/N)? ", "Terminer (O / N)  ?"]) expect(asksToEndBatch(`up\n${line}\n\n`), line).toBe(true);
  });
  it("is nothing else", () => {
    for (const output of ["", "Gracefully stopping... (press Ctrl+C again to force)", "(yes/no)?", `${ENGLISH} y\ndone`, "Continue [Y/N]?"]) expect(asksToEndBatch(output), output).toBe(false);
  });
  it("does not count a question that was there before Stop", () => {
    expect(asksToEndBatch(FRENCH, FRENCH)).toBe(false);
    expect(asksToEndBatch(`${ENGLISH} n\n${ENGLISH}`, `${ENGLISH} n`)).toBe(true);
  });
});

describe("Stop", () => {
  const key = runKey("p", "a");
  beforeEach(async () => {
    vi.useFakeTimers();
    Object.assign(terminal, { interrupts: 0, output: "listening", block: "before", state: "running" });
    const project = { id: "p", name: "p", path: "C:\\p", detected: [], groups: [], chosen: [{ id: "a", label: "a", command: "serve", cwd: "", source: "user", confirmed: true }] };
    useProjects.setState({ list: [project as unknown as Project], runs: {} });
    expect(await useProjects.getState().start("p", "a")).toBe(true);
  });
  afterEach(() => {
    terminal.block = "before";
    terminal.state = "exited";
    vi.runOnlyPendingTimers();
    vi.useRealTimers();
  });

  it("sends one Ctrl+C when no question shows", () => {
    useProjects.getState().stop(key);
    terminal.output = "listening\n^C\nshutting down";
    vi.advanceTimersByTime(10_000);
    expect(terminal.interrupts).toBe(1);
  });

  it("answers the question with a second one, once, even when it shows late", () => {
    useProjects.getState().stop(key);
    vi.advanceTimersByTime(1500);
    expect(terminal.interrupts).toBe(1);
    terminal.output = `listening\n${FRENCH} `;
    vi.advanceTimersByTime(10_000);
    expect(terminal.interrupts).toBe(2);
  });
});
