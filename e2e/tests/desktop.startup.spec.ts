// SPEC 6.9: SZPShell adds under 300 ms to the shell's own start time. Each shell is started through
// node-pty (the packaged copy) twice: bare, and with the packaged integration scripts exactly as
// core/shell/launch.ts passes them. Time to the first prompt, average of 5. Nothing is typed.
import { expect, test } from "@playwright/test";
import { createRequire } from "node:module";
import { existsSync, mkdirSync } from "node:fs";
import path from "node:path";
import { executable, newTestFolder } from "./support/desktop";
import { SHELLS, type Shell } from "./support/shells";

interface Pty {
  onData(listener: (data: string) => void): void;
  write(data: string): void;
  kill(): void;
}
type Spawn = (file: string, args: string[], options: object) => Pty;

const resources = path.join(path.dirname(executable), "resources");
const integration = path.join(resources, "integration");
const NONCE = "startup-measure";

const slash = (file: string) => file.replaceAll("\\", "/");
const inWsl = (file: string) => slash(file).replace(/^([A-Za-z]):/, (_, drive: string) => `/mnt/${drive.toLowerCase()}`);

function plan(shell: Shell, integrated: boolean): { file: string; args: string[]; env: Record<string, string>; ready: RegExp } {
  const mark = new RegExp(`\\]133;B;szp=${NONCE}`);
  const programFiles = process.env["ProgramFiles"] ?? "C:\\Program Files";
  if (shell.family === "powershell") {
    const file = shell.id === "pwsh" ? path.join(programFiles, "PowerShell", "7", "pwsh.exe") : path.join(process.env["SystemRoot"]!, "System32", "WindowsPowerShell", "v1.0", "powershell.exe");
    const boot = ". ([scriptblock]::Create([IO.File]::ReadAllText($env:SZP_INTEGRATION)))";
    return integrated
      ? { file, args: ["-NoLogo", "-NoExit", "-Command", boot], env: { SZP_INTEGRATION: path.join(integration, "szp.ps1"), SZP_NONCE: NONCE, SZP_PIPE: "szp-none", SZP_NO_HISTORY: "1" }, ready: mark }
      : { file, args: ["-NoLogo"], env: {}, ready: /PS [^\r\n]*>/ };
  }
  if (shell.family === "cmd") {
    const file = process.env["ComSpec"]!;
    const prompt = `$e]133;D;;szp=${NONCE}$e\\$e]133;A;szp=${NONCE}$e\\$P$G$e]133;B;szp=${NONCE}$e\\`;
    return integrated ? { file, args: [], env: { PROMPT: prompt }, ready: mark } : { file, args: [], env: { PROMPT: "$P$G" }, ready: />/ };
  }
  if (shell.id === "gitbash") {
    const file = path.join(programFiles, "Git", "bin", "bash.exe");
    return integrated
      ? { file, args: ["--init-file", slash(path.join(integration, "szp.bash")), "-i"], env: { CHERE_INVOKING: "1", SZP_NONCE: NONCE, SZP_NO_HISTORY: "1" }, ready: mark }
      : { file, args: ["--login", "-i"], env: { CHERE_INVOKING: "1" }, ready: /\$ / };
  }
  const distro = shell.id.slice(4);
  const file = path.join(process.env["SystemRoot"]!, "System32", "wsl.exe");
  return integrated
    ? {
        file,
        args: ["-d", distro, "--", "bash", "--init-file", inWsl(path.join(integration, "szp.bash")), "-i"],
        env: { SZP_NONCE: NONCE, SZP_NO_HISTORY: "1", WSLENV: "SZP_NONCE/u:SZP_NO_HISTORY/u" },
        ready: mark,
      }
    : { file, args: ["-d", distro, "--", "bash", "-i"], env: {}, ready: /[$#] / };
}

function once(spawn: Spawn, shell: Shell, integrated: boolean, folder: string): Promise<number> {
  const { file, args, env, ready } = plan(shell, integrated);
  const home = path.join(folder, "home");
  mkdirSync(home, { recursive: true });
  const clean: Record<string, string> = {};
  for (const [key, value] of Object.entries(process.env)) if (value !== undefined && !/^(CLAUDE_CODE_|CLAUDECODE$|ELECTRON_|SZP_|SZPSHELL_|NODE_OPTIONS$|PROMPT$)/i.test(key)) clean[key] = value;
  const started = performance.now();
  const pty = spawn(file, args, { name: "xterm-256color", cols: 120, rows: 30, cwd: folder, env: { ...clean, HOME: home, ...env }, useConptyDll: true });
  return new Promise((resolve, reject) => {
    let seen = "";
    const limit = setTimeout(() => {
      pty.kill();
      reject(new Error(`no prompt from ${shell.name} (${integrated ? "integrated" : "bare"}): ${JSON.stringify(seen.slice(-400))}`));
    }, 40_000);
    let done = false;
    pty.onData((data) => {
      // The questions a terminal is asked at start: unanswered, the console waits 3 seconds.
      if (data.includes("\x1b[c")) pty.write("\x1b[?1;2c");
      if (data.includes("\x1b[6n")) pty.write("\x1b[1;1R");
      seen += data;
      // Window titles carry paths that could look like a prompt.
      if (done || !ready.test(integrated ? seen : seen.replace(/\x1b\][^\x07\x1b]*(\x07|\x1b\\)/g, "").replace(/\x1b\[[0-9;?]*[A-Za-z]/g, ""))) return;
      done = true;
      clearTimeout(limit);
      const elapsed = performance.now() - started;
      pty.kill();
      resolve(elapsed);
    });
  });
}

for (const shell of SHELLS) {
  test(`${shell.name}: the integration adds under 300 ms to the start`, async () => {
    test.setTimeout(400_000);
    expect(existsSync(integration), 'packaged app missing: run "npm run pack" first').toBe(true);
    const { spawn } = createRequire(path.join(resources, "app.asar.unpacked", "index.js"))("node-pty") as { spawn: Spawn };
    const folder = newTestFolder("startup-");
    // One run of each first, so that neither pays for a cold disk.
    await once(spawn, shell, false, folder);
    await once(spawn, shell, true, folder);
    const bare: number[] = [];
    const integrated: number[] = [];
    // Nine alternating pairs and the median of each: one slow start of a shell (they vary by
    // ±150 ms from run to run on this laptop) must not decide the result. The target is unchanged.
    for (let i = 0; i < 9; i++) {
      bare.push(await once(spawn, shell, false, folder));
      integrated.push(await once(spawn, shell, true, folder));
    }
    const median = (values: number[]) => [...values].sort((x, y) => x - y)[Math.floor(values.length / 2)]!;
    const added = median(integrated) - median(bare);
    console.log(`${shell.name}: bare ${median(bare).toFixed(0)} ms, with SZPShell's integration ${median(integrated).toFixed(0)} ms, added ${added.toFixed(0)} ms (medians of 9)`);
    expect(added).toBeLessThan(300);
  });
}
