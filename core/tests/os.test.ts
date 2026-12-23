import { describe, expect, it } from "vitest";
import { familyOf as commandFamily } from "../src/commands/index";
import { buildClaudeSettings } from "../src/claude/settings";
import { capabilities, defaultSettings, isLocalPath, loginShellKind, osFromPlatform, projectShell, samePath, shortenHome, shQuote } from "../src/os";
import { detectProject, type FolderView } from "../src/projects/detect";
import { isMacSystemProcess, parseLsofPids, parsePsFacts } from "../src/projects/ports";
import { DEFAULT_SETTINGS } from "../src/settings";
import { changeFolderCommand } from "../src/shell/cd";
import { planSubmit, ZSH_PASTE_START } from "../src/shell/input";
import { parseMark } from "../src/shell/marks";
import { launchPlan, type LaunchRequest } from "../src/shell/launch";
import { familyOf, toShellPath, toWindowsPath } from "../src/shell/paths";
import { sshArgs } from "../src/shell/ssh";
import { BlockTracker } from "../src/shell/tracker";

describe("the system seam", () => {
  it("knows the two systems", () => {
    expect([osFromPlatform("darwin"), osFromPlatform("win32")]).toEqual(["macos", "windows"]);
    expect(capabilities("windows")).toEqual({ serial: true, quickTerminal: true });
    expect(capabilities("macos")).toEqual({ serial: false, quickTerminal: false });
  });

  it("leaves the Windows defaults as they were, and starts macOS with the login shell", () => {
    expect(defaultSettings("windows", "/bin/bash")).toBe(DEFAULT_SETTINGS);
    expect(defaultSettings("macos")).toMatchObject({ defaultProfileId: "zsh", terminalFont: "Menlo", quickTerminal: { enabled: false } });
    expect(defaultSettings("macos", "/opt/homebrew/bin/bash").defaultProfileId).toBe("bash");
    expect(loginShellKind("/usr/local/bin/fish")).toBe("zsh");
    expect([projectShell("windows", "/bin/bash"), projectShell("macos", "/bin/zsh"), projectShell("macos", "/bin/bash")]).toEqual(["powershell", "zsh", "bash"]);
  });

  it("knows a local path, and refuses a network one", () => {
    expect(["/Users/sam", "/", "//host/share", "/net/host", "C:\\x", "relative"].map((p) => isLocalPath("macos", p))).toEqual([true, true, false, false, false, false]);
    expect(["C:\\x", "/Users/sam", "\\\\server\\share"].map((p) => isLocalPath("windows", p))).toEqual([true, false, false]);
  });

  it("compares and shortens paths", () => {
    expect(samePath("macos", "/Users/Sam/Code/", "/users/sam/code")).toBe(true);
    expect(samePath("windows", "C:\\A\\b", "c:/a/B")).toBe(true);
    expect(shortenHome("macos", "/Users/sam/code", "/Users/sam")).toBe("~/code");
    expect(shortenHome("macos", "/Users/samantha", "/Users/sam")).toBe("/Users/samantha");
    expect(shortenHome("windows", "C:\\Users\\sam", "C:\\Users\\sam")).toBe("C:\\Users\\sam");
  });

  it("quotes one argument for a POSIX shell", () => {
    expect(shQuote("it's $(x) \\ y")).toBe("'it'\\''s $(x) \\ y'");
  });
});

describe("zsh and bash", () => {
  it("speak the bash family and name folders as macOS does", () => {
    for (const kind of ["zsh", "bash"] as const) {
      expect([familyOf(kind), commandFamily(kind)]).toEqual(["bash", "bash"]);
      expect(toWindowsPath("/Users/sam/été", { kind })).toBe("/Users/sam/été");
      expect(toShellPath("/Users/sam", { kind })).toBe("/Users/sam");
      expect(toShellPath("C:\\x", { kind })).toBeNull();
      expect(changeFolderCommand("/Users/sam/it's here", kind)).toBe("cd '/Users/sam/it'\\''s here'");
    }
  });

  const request = (kind: "zsh" | "bash", more: Partial<LaunchRequest> = {}): LaunchRequest => ({
    profile: { id: kind, kind, label: kind },
    executable: `/bin/${kind}`,
    cwd: "/Users/sam",
    integrationDir: "/Applications/SZPShell.app/Contents/Resources/integration",
    integration: true,
    nonce: "abc",
    pipeName: "unused",
    env: { HOME: "/Users/sam", PATH: "/usr/bin", TERM_PROGRAM: "Apple_Terminal", TERM_SESSION_ID: "1", CLAUDECODE: "1" },
    ...more,
  });

  it("starts zsh as a login shell reading SZPShell's startup folder", () => {
    const plan = launchPlan(request("zsh"));
    expect([plan.file, plan.args]).toEqual(["/bin/zsh", ["-l", "-i"]]);
    expect(plan.env).toMatchObject({ ZDOTDIR: "/Applications/SZPShell.app/Contents/Resources/integration/zsh", SZP_NONCE: "abc", LANG: "en_US.UTF-8", TERM_PROGRAM: "SZPShell" });
    expect(plan.env).not.toHaveProperty("TERM_SESSION_ID");
    expect(plan.env).not.toHaveProperty("CLAUDECODE");
    expect(plan.env).not.toHaveProperty("SZP_NO_HISTORY");
    expect(plan.env).not.toHaveProperty("SZP_USER_ZDOTDIR");
    const own = launchPlan(request("zsh", { env: { ZDOTDIR: "/Users/sam/.config/zsh", LANG: "de_DE.UTF-8", SZPSHELL_TEST: "1" }, french: true }));
    expect(own.env).toMatchObject({ SZP_USER_ZDOTDIR: "/Users/sam/.config/zsh", LANG: "de_DE.UTF-8", SZP_NO_HISTORY: "1" });
    expect(launchPlan(request("zsh", { french: true })).env.LANG).toBe("fr_FR.UTF-8");
  });

  it("starts bash with the integration file, or plain as a login shell", () => {
    expect(launchPlan(request("bash")).args).toEqual(["--init-file", "/Applications/SZPShell.app/Contents/Resources/integration/szp.bash", "-i"]);
    const plain = launchPlan(request("bash", { integration: false }));
    expect(plain.args).toEqual(["-l", "-i"]);
    expect(plain.env).not.toHaveProperty("SZP_NONCE");
  });

  it("zsh gives exact input only once it has said so; bash always", () => {
    const zsh = new BlockTracker({ terminalId: "t", kind: "zsh" });
    zsh.apply({ type: "prompt-end" }, 0, 0);
    expect(zsh.exactInput).toBe(false);
    zsh.apply({ type: "capability", name: "box" }, 0, 0);
    expect(zsh.exactInput).toBe(true);
    const bash = new BlockTracker({ terminalId: "t", kind: "bash" });
    bash.apply({ type: "prompt-end" }, 0, 0);
    expect(bash.exactInput).toBe(true);
  });

  const shell = { family: "bash" as const, box: true, dirty: false };

  it("zsh gets the box text through its own paste sequence", () => {
    expect(planSubmit("echo é", { ...shell, bracketedPaste: true, pasteStart: ZSH_PASTE_START })).toEqual({ method: "paste", keys: "\x05\x15\x1b[299~echo é\x1b[201~\r" });
  });

  it("bash without bracketed paste gets newlines and tabs as plain characters", () => {
    expect(planSubmit("a=1\n\techo $a", { ...shell, bracketedPaste: false, quotedInsert: true })).toEqual({ method: "typed", before: "\x05\x15", lines: ["a=1\x16\n\x16\techo $a"] });
    // Unchanged elsewhere: a tab cannot be typed, newlines are Enter.
    expect(planSubmit("a\tb", { ...shell, bracketedPaste: false })).toBeNull();
    expect(planSubmit("a\nb", { ...shell, bracketedPaste: false })).toEqual({ method: "typed", before: "\x05\x15", lines: ["a\rb"] });
  });
});

describe("a command bash 3.2 announces once it has run", () => {
  it("makes its block with the output under the command line, not after it", () => {
    expect(parseMark("133;C;late;szp=abc", "abc")).toEqual({ kind: "mark", mark: { type: "output-start", late: true } });
    const tracker = new BlockTracker({ terminalId: "t", kind: "bash" });
    tracker.apply({ type: "prompt-end" }, 4, 0);
    tracker.submitted("(exit 7)", 1);
    tracker.apply({ type: "command-text", text: "(exit 7)" }, 9, 2);
    tracker.apply({ type: "output-start", late: true }, 9, 2);
    expect([tracker.lateOutput, tracker.openBlock?.outputLine]).toEqual([true, 5]);
    tracker.apply({ type: "command-end", exitCode: 7 }, 9, 3);
    expect(tracker.blocks.map((b) => [b.command, b.state, b.exitCode, b.outputLine, b.endLine])).toEqual([["(exit 7)", "failed", 7, 5, 9]]);
  });
});

describe("other rules of macOS", () => {
  const view = (files: Record<string, string>, extra: string[] = []): FolderView => ({
    entries: Object.keys(files).map((name) => ({ name, dir: false })),
    read: (relative) => files[relative] ?? null,
    exists: (relative) => relative in files || extra.includes(relative),
  });
  const commands = (folder: FolderView) => detectProject(folder, "macos").detected.map((a) => a.command);

  it("plain npm, python3 and shell scripts", () => {
    expect(commands(view({ "package.json": '{"scripts":{"dev":"vite","test":"vitest"}}' }))).toEqual(["npm run dev", "npm test", "npm install"]);
    expect(commands(view({ "main.py": "print(1)" }))).toEqual(["python3 main.py"]);
    expect(commands(view({ "main.py": "" }, [".venv/bin/python"]))).toEqual([".venv/bin/python main.py"]);
    expect(commands(view({ "start.sh": "", "my tool.command": "", "build.bat": "" }))).toEqual(["bash ./start.sh", 'bash "./my tool.command"']);
  });

  it("curl without .exe in the hooks", () => {
    const made = buildClaudeSettings({ port: 1, headerFile: "/Users/sam/Library/Application Support/SZPShell/bridge/hdr.txt", shell: "bash", curl: "/usr/bin/curl" });
    expect(made.statusLine.command).toMatch(/^\/usr\/bin\/curl -s .*'@\/Users\/sam\/Library\/Application Support\/SZPShell\/bridge\/hdr\.txt'.*\|\| true$/);
  });

  it("ssh key files are paths of the system", () => {
    const host = { host: "pi.local", user: "sam", port: 22, keyFile: "/Users/sam/.ssh/id" };
    expect(sshArgs(host, "macos")).toEqual(["-p", "22", "-i", "/Users/sam/.ssh/id", "sam@pi.local"]);
    expect(sshArgs(host)).toBeNull();
  });

  it("reads lsof and ps, and never calls another account's program the user's", () => {
    expect(parseLsofPids("p123\nf4\np123\np9\n")).toEqual([123, 9]);
    const facts = parsePsFacts("  501 1-02:03:04 /opt/homebrew/bin/node\n", 100_000_000);
    expect(facts).toMatchObject({ name: "node", path: "/opt/homebrew/bin/node", uid: 501, startedAt: 100_000_000 - 93_784_000 });
    expect(isMacSystemProcess(123, facts, 501)).toBe(false);
    expect(isMacSystemProcess(123, facts, 502)).toBe(true);
    expect(isMacSystemProcess(123, parsePsFacts("  501 00:01 /usr/libexec/rapportd", 0), 501)).toBe(true);
    expect(isMacSystemProcess(123, parsePsFacts("", 0), 501)).toBe(true);
  });
});
