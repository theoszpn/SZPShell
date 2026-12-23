import { describe, expect, it } from "vitest";
import { changeFolderCommand } from "../src/shell/cd";
import { pasteKeys, planSubmit, sanitizePaste } from "../src/shell/input";
import { cleanEnv, launchPlan, type LaunchRequest } from "../src/shell/launch";
import { toShellPath, toWindowsPath } from "../src/shell/paths";
import { looksSecret } from "../src/shell/secrets";
import type { TerminalKind } from "../src/types";

const base = (kind: TerminalKind, extra: Partial<LaunchRequest> = {}): LaunchRequest => ({
  profile: { id: kind, kind, label: kind, ...(kind === "wsl" ? { distro: "Ubuntu" } : {}) },
  executable: `C:\\bin\\${kind}.exe`,
  cwd: "C:\\work",
  integrationDir: "C:\\Program Files\\S\\integration",
  integration: true,
  nonce: "n0",
  pipeName: "szp-p",
  env: { Path: "C:\\x", ELECTRON_RUN_AS_NODE: "1", CLAUDECODE: "1", CLAUDE_CODE_CHILD_SESSION: "1", NODE_OPTIONS: "x", SZP_NONCE: "old", SZPSHELL_USER_DATA: "C:\\tmp" },
  ...extra,
});

describe("launch", () => {
  it("cleans the environment", () => {
    expect(cleanEnv(base("cmd").env)).toEqual({ Path: "C:\\x" });
  });
  it("starts PowerShell as proven", () => {
    const plan = launchPlan(base("powershell"));
    expect(plan.args).toEqual(["-NoLogo", "-NoExit", "-Command", ". ([scriptblock]::Create([IO.File]::ReadAllText($env:SZP_INTEGRATION)))"]);
    expect(plan.env).toEqual({ Path: "C:\\x", SZP_INTEGRATION: "C:\\Program Files\\S\\integration\\szp.ps1", SZP_NONCE: "n0", SZP_PIPE: "szp-p" });
    expect(launchPlan(base("pwsh", { integration: false })).args).toEqual(["-NoLogo"]);
  });
  it("does not hand PowerShell 7's module folders to Windows PowerShell", () => {
    const own = ["C:\\Users\\ada\\Documents\\WindowsPowerShell\\Modules", "C:\\Program Files\\WindowsPowerShell\\Modules", "C:\\outils\\mes modules"];
    const pwsh = [
      "C:\\Users\\ada\\Documents\\PowerShell\\Modules",
      "C:\\Program Files\\PowerShell\\Modules",
      "c:\\program files\\powershell\\7\\Modules\\",
      "C:\\Program Files\\PowerShell\\7-preview\\Modules",
      "C:\\Program Files\\WindowsApps\\Microsoft.PowerShell_7.4.0.0_x64__8wekyb3d8bbwe\\Modules",
    ];
    const env = { PSModulePath: [...pwsh, ...own].join(";") };
    expect(launchPlan(base("powershell", { env })).env.PSModulePath).toBe(own.join(";"));
    expect(launchPlan(base("powershell", { integration: false, env })).env.PSModulePath).toBe(own.join(";"));
    expect(launchPlan(base("pwsh", { env })).env.PSModulePath).toBe(env.PSModulePath);
    expect(launchPlan(base("powershell", { env: { PSModulePath: pwsh.join(";") } })).env).not.toHaveProperty("PSModulePath");
  });
  it("keeps test runs out of the PowerShell history", () => {
    expect(launchPlan(base("powershell", { env: { SZPSHELL_TEST: "1" } })).env.SZP_NO_HISTORY).toBe("1");
  });
  it("starts cmd through PROMPT, keeping the user's own", () => {
    const plan = launchPlan(base("cmd", { env: { Prompt: "mine$G" } }));
    expect(plan.args).toEqual([]);
    expect(plan.env).toEqual({ PROMPT: "$e]133;D;;szp=n0$e\\$e]7717;n0;W;$P$e\\$e]133;A;szp=n0$e\\mine$G$e]133;B;szp=n0$e\\" });
  });
  it("starts Git Bash with a forward-slash init file", () => {
    const plan = launchPlan(base("gitbash"));
    expect(plan.args).toEqual(["--init-file", "C:/Program Files/S/integration/szp.bash", "-i"]);
    expect(plan.env).toMatchObject({ CHERE_INVOKING: "1", SZP_NONCE: "n0" });
  });
  it("starts WSL with the nonce shared", () => {
    const plan = launchPlan(base("wsl"));
    expect(plan.args).toEqual(["-d", "Ubuntu", "--cd", "/mnt/c/work", "--", "bash", "--init-file", "/mnt/c/Program Files/S/integration/szp.bash", "-i"]);
    expect(plan.env).toMatchObject({ WSLENV: "SZP_NONCE/u", SZP_NONCE: "n0" });
    expect(() => launchPlan(base("wsl", { profile: { id: "w", kind: "wsl", label: "w", distro: "-e" } }))).toThrow();
  });
  it("refuses kinds it cannot start", () => {
    expect(() => launchPlan(base("serial"))).toThrow();
  });
});

describe("paths", () => {
  it("converts both ways", () => {
    expect(toWindowsPath("/c/Users/ada", { kind: "gitbash" })).toBe("C:\\Users\\ada");
    expect(toWindowsPath("/d", { kind: "gitbash" })).toBe("D:\\");
    expect(toWindowsPath("/mnt/c/a b", { kind: "wsl", distro: "Ubuntu" })).toBe("C:\\a b");
    expect(toWindowsPath("/home/ada", { kind: "wsl", distro: "Ubuntu" })).toBe("\\\\wsl.localhost\\Ubuntu\\home\\ada");
    expect(toWindowsPath("/usr/bin", { kind: "gitbash", gitRoot: "C:\\Program Files\\Git" })).toBe("C:\\Program Files\\Git\\usr\\bin");
    expect(toWindowsPath("/proc", { kind: "gitbash" })).toBeNull();
    expect(toShellPath("C:\\a b\\", { kind: "gitbash" })).toBe("/c/a b");
    expect(toShellPath("\\\\wsl.localhost\\Ubuntu\\home", { kind: "wsl", distro: "Ubuntu" })).toBe("/home");
    expect(toShellPath("\\\\wsl.localhost\\Other\\home", { kind: "wsl", distro: "Ubuntu" })).toBeNull();
  });
});

describe("change folder", () => {
  const nasty = "C:\\a b\\it's $(x) `y` é %PATH% & ;";
  it("quotes for each shell", () => {
    expect(changeFolderCommand(nasty, "powershell")).toBe("Set-Location -LiteralPath 'C:\\a b\\it''s $(x) `y` é %PATH% & ;'");
    expect(changeFolderCommand("C:\\o\u2019brien", "pwsh")).toBe("Set-Location -LiteralPath 'C:\\o\u2019\u2019brien'");
    expect(changeFolderCommand("D:\\x & y", "cmd")).toBe('cd /d "D:\\x & y"');
    expect(changeFolderCommand("C:\\%P%", "cmd")).toBe('cd /d "C:\\"^%"P"^%""');
    expect(changeFolderCommand(nasty, "gitbash")).toBe("cd '/c/a b/it'\\''s $(x) `y` é %PATH% & ;'");
    expect(changeFolderCommand("C:\\a", "wsl", "Ubuntu")).toBe("cd '/mnt/c/a'");
  });
  it("refuses what cannot be named", () => {
    expect(changeFolderCommand("C:\\a\nrm", "gitbash")).toBeNull();
    expect(changeFolderCommand('C:\\"', "cmd")).toBeNull();
    expect(changeFolderCommand("C:\\a", "serial")).toBeNull();
  });
});

describe("input", () => {
  it("sanitises pasted text", () => {
    expect(sanitizePaste("a\r\nb\rc\td\x1b[201~e\x00\x7f\x9b é")).toBe("a\nb\nc\td[201~e é");
  });
  const shell = { family: "bash" as const, box: false, bracketedPaste: true, dirty: false };
  it("plans a submit per shell", () => {
    expect(planSubmit("a\nb", { ...shell, family: "powershell", box: true })).toEqual({ method: "pipe", text: "a\nb", keys: "\x1b[24;6~" });
    expect(planSubmit("a", { ...shell, family: "powershell" })).toBeNull();
    expect(planSubmit("a\n", shell)).toEqual({ method: "paste", keys: "\x05\x15\x1b[200~a\x1b[201~\r" });
    expect(planSubmit("a", { ...shell, dirty: true })).toEqual({ method: "paste", keys: "\x05\x15\x1b[200~a\x1b[201~\r" });
    // The line is cleared even when nothing is known to be on it: a key pressed during a command
    // (Up) reaches the next prompt unseen.
    expect(planSubmit("a\nb", { ...shell, bracketedPaste: false })).toEqual({ method: "typed", before: "\x05\x15", lines: ["a\rb"] });
    expect(planSubmit("a\tb", { ...shell, bracketedPaste: false })).toBeNull();
    expect(planSubmit("a\nb\tc", { ...shell, family: "cmd" })).toEqual({ method: "typed", before: "\x1b", lines: ["a", "b c"] });
  });
  it("never runs a paste by itself at a prompt", () => {
    expect(pasteKeys("a\nb\n", { bracketedPaste: false, atPrompt: true })).toBe("a b");
    expect(pasteKeys("a\nb", { bracketedPaste: true, atPrompt: true })).toBe("\x1b[200~a\rb\x1b[201~");
    expect(pasteKeys("a\nb", { bracketedPaste: false, atPrompt: false })).toBe("a\rb");
  });
});

describe("secrets", () => {
  it("spots lines that carry one", () => {
    for (const line of ['$env:OPENAI_API_KEY = "abcdef123456"', "export TOKEN=abc123def", "git clone https://ada:hunter22@example.com/x", "tool --password hunter22", "curl -u ada:hunter22 http://x", "echo ghp_abcdefghij1234567890abcd"]) {
      expect(looksSecret(line), line).toBe(true);
    }
    for (const line of ["git status", "npm run dev", "export PATH=/usr/bin", "set KEYWORD_COUNT=3", "docker run -p 80:80 nginx", "$env:TOKEN = $other"]) {
      expect(looksSecret(line), line).toBe(false);
    }
  });
});
