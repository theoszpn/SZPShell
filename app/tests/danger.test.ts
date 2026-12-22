import { findDangers } from "@szpshell/core/commands/danger";
import { beforeEach, describe, expect, it } from "vitest";
import { useUi } from "../src/state/ui";
import { inspectTargets } from "../src/terminal/box/dangerCheck";

const context = { kind: "powershell" as const, cwd: "C:\\p", home: "C:\\Users\\sam" };
const files = {
  stat: async (paths: string[]) => paths.map((path) => ({ path, exists: !path.endsWith("gone"), dir: !path.endsWith(".txt") })),
  list: async () => [{ name: "a", path: "a", dir: false }],
};

describe("what a destructive command would touch", () => {
  it("resolves each target and says what is there", async () => {
    const targets = await inspectTargets(findDangers("Remove-Item -Recurse .\\src, gone, a.txt"), context, files);
    expect(targets.map((t) => [t.path, t.state, t.entries])).toEqual([
      ["C:\\p\\src", "folder", 1],
      ["C:\\p\\gone", "missing", null],
      ["C:\\p\\a.txt", "file", null],
    ]);
  });

  it("is about the folder of a pattern, and admits what it cannot check", async () => {
    const [pattern, variable] = await inspectTargets(findDangers("rm -r build/*.log $env:TEMP"), context, files);
    expect(pattern).toMatchObject({ path: "C:\\p\\build", pattern: true });
    expect(variable).toMatchObject({ path: null, state: "unknown" });
  });
});

describe("the confirmation", () => {
  beforeEach(() => useUi.setState({ danger: null }));
  const question = { command: "rm -rf x", rules: ["delete-recursive"], targets: [] };

  it("runs only on an explicit yes", async () => {
    const no = useUi.getState().askDanger(question);
    useUi.getState().answerDanger(false);
    const yes = useUi.getState().askDanger(question);
    useUi.getState().answerDanger(true);
    expect([await no, await yes]).toEqual([false, true]);
  });

  it("refuses the first when a second is asked", async () => {
    const first = useUi.getState().askDanger(question);
    const second = useUi.getState().askDanger(question);
    expect(await first).toBe(false);
    useUi.getState().answerDanger(false);
    await second;
  });
});
