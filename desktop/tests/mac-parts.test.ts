// The desktop's own macOS decisions that need no Mac to be checked.
import { describe, expect, it } from "vitest";
import { macClaudePlaces } from "../src/claude/programs";
import { GUARDED } from "../src/folders/scan";
import { endGroup } from "../src/host/endGroup";
import { commandTargets, parseGroups } from "../src/projects/macProcesses";
import { isRunnable } from "../src/runnable";
import { mergePath, parseLoginPath, USUAL_FOLDERS } from "../src/system/loginPath";

describe("the login shell's PATH", () => {
  it("is read between the markers, whatever the startup files print around it", () => {
    expect(parseLoginPath("hello\n__SZP_PATH_BEGIN__/opt/homebrew/bin:/usr/bin__SZP_PATH_END__bye")).toBe("/opt/homebrew/bin:/usr/bin");
    expect(parseLoginPath("__SZP_PATH_BEGIN__/usr")).toBeNull();
    expect(mergePath("/opt/homebrew/bin:/usr/bin:.", "/usr/bin:/bin:")).toBe("/opt/homebrew/bin:/usr/bin:/bin");
    expect(mergePath(null, "/usr/bin")).toBe("/usr/bin");
  });
});

describe("ending what a terminal runs", () => {
  // shell 10 (group 10); a pipeline in group 20; a background child left in the shell's group; strangers.
  const rows = parseGroups("  10  1  10\n  20 10  20\n  21 10  20\n  22 20  20\n  30 10  10\n  40  1  40\n   1  0   1\n");

  it("signals whole groups of the shell's descendants, never the shell's group", () => {
    expect(commandTargets(rows, 10, 999).sort((a, b) => a - b)).toEqual([-20, 30]);
  });
  it("does nothing for a shell that is gone", () => {
    expect(commandTargets(rows, 77, 999)).toEqual([]);
  });
});

describe("opening on macOS", () => {
  it("also refuses apps, installers and scripts of macOS", () => {
    for (const name of ["a.app", "a.command", "a.pkg", "a.dmg", "a.scpt", "a.workflow", "a.terminal", "a.sh", "a.py"]) expect(isRunnable(`/x/${name}`, "macos"), name).toBe(true);
    expect(isRunnable("/x/a.txt", "macos")).toBe(false);
    expect(isRunnable("C:\\x\\a.app", "windows")).toBe(false);
  });
});

describe("closing a terminal", () => {
  const record = (alive: boolean) => {
    const sent: Array<[number, string | number]> = [];
    const kill = (pid: number, signal: NodeJS.Signals | 0) => {
      if (!alive && signal !== "SIGHUP") throw new Error("ESRCH");
      sent.push([pid, signal]);
    };
    return { sent, kill };
  };

  it("hangs up the group, then forces what is left of it", async () => {
    const { sent, kill } = record(true);
    await endGroup(500, kill, [42], 1);
    expect(sent).toEqual([[-500, "SIGHUP"], [-500, 0], [-500, "SIGKILL"]]);
  });
  it("forces nothing when the group is gone", async () => {
    const { sent, kill } = record(false);
    await endGroup(500, kill, [42], 1);
    expect(sent).toEqual([[-500, "SIGHUP"]]);
  });
  it("never signals 0, 1, a bad number or SZPShell's own group", async () => {
    const { sent, kill } = record(true);
    for (const pid of [0, 1, -5, 1.5, Number.NaN, 42]) await endGroup(pid, kill, [42], 1);
    expect(sent).toEqual([]);
  });
});

describe("what macOS guards", () => {
  it("is left out of the background index", () => {
    for (const name of ["Desktop", "Documents", "Downloads", "Library"]) expect(GUARDED).toContain(name);
  });
  it("still leaves claude findable when the login shell gave no PATH", () => {
    expect(macClaudePlaces("/Users/ada")).toEqual(["/Users/ada/.claude/local/claude", "/Users/ada/.local/bin/claude", "/opt/homebrew/bin/claude", "/usr/local/bin/claude"]);
    expect(mergePath(null, `/usr/bin:${USUAL_FOLDERS}`)).toBe("/usr/bin:/opt/homebrew/bin:/usr/local/bin");
  });
});
