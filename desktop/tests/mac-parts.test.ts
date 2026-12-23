// The desktop's own macOS decisions that need no Mac to be checked.
import { describe, expect, it } from "vitest";
import { commandTargets, parseGroups } from "../src/projects/macProcesses";
import { isRunnable } from "../src/runnable";
import { mergePath, parseLoginPath } from "../src/system/loginPath";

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
