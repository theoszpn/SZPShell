// The shells of this computer and how each says the same thing. The list is built when the tests are
// collected. PowerShell 5.1, cmd and Git Bash are required: they are always listed, so a missing one
// fails. PowerShell 7 and WSL are listed only when installed.
import { spawnSync } from "node:child_process";
import { existsSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const here = path.dirname(fileURLToPath(import.meta.url));
/** Forward slashes: every shell here accepts them for `node`. */
export const programs = path.resolve(here, "../../fixtures/programs").replaceAll("\\", "/");

export const AZERTY = "é è à ù ç â ê î ô û € @ # { } [ ] | \\ ~";

export interface Shell {
  id: string;
  name: string;
  family: "powershell" | "cmd" | "posix";
  /** Prints the text and nothing else. */
  print: (text: string) => string;
  ok: string;
  /** Exits with code 7. */
  exit7: string;
  cd: (folder: string) => string;
  /** Several lines that print "sum=42", or null when the shell reads one line. */
  multi: string | null;
  /** Prints the length of a literal of this many characters. */
  longLine: (length: number) => string;
  longOutput: (length: number) => RegExp;
  /** A command that waits about 30 seconds. */
  wait: string;
  /** What the terminal shows once that command is truly at work. */
  waiting: RegExp;
  /** Asks "name?" and then prints "got=<answer>". */
  ask: string[];
  /** Waits for one single key, no Enter. */
  oneKey: string;
  clear: string;
  ticks: (count: number, every: number) => string;
  flood: (megabytes: number) => string;
  /** Takes the alternate screen until "q". `file` is a text file of the current folder. */
  fullScreen: (file: string) => string;
}

const ticks = (count: number, every: number) => `node ${programs}/tick.mjs ${count} ${every}`;
const flood = (megabytes: number) => `node ${programs}/flood.mjs ${megabytes}`;

const powershell = (id: string, name: string): Shell => ({
  id,
  name,
  family: "powershell",
  print: (t) => `Write-Output '${t}'`,
  ok: "Write-Output fine",
  exit7: "cmd /c exit 7",
  cd: (folder) => `Set-Location -LiteralPath '.\\${folder}'`,
  multi: '$a = 20\n$b = 22\n"sum=$($a + $b)"',
  longLine: (n) => `'${"a".repeat(n)}'.Length`,
  longOutput: (n) => new RegExp(`^${n}$`, "m"),
  wait: "ping -n 30 127.0.0.1",
  waiting: /TTL=/,
  ask: ["$n = Read-Host 'name?'; \"got=$n\""],
  oneKey: "Write-Output ready-for-key; $null = [Console]::ReadKey($true)",
  clear: "Clear-Host",
  ticks,
  flood,
  fullScreen: () => `node ${programs}/alt-screen.mjs`,
});

const posix = (id: string, name: string, extra: Partial<Shell> = {}): Shell => ({
  id,
  name,
  family: "posix",
  print: (t) => `echo '${t}'`,
  ok: "true",
  exit7: "(exit 7)",
  cd: (folder) => `cd '${folder}'`,
  multi: "a=20\nb=22\necho sum=$((a+b))",
  longLine: (n) => `s='${"a".repeat(n)}'; echo \${#s}`,
  longOutput: (n) => new RegExp(`^${n}$`, "m"),
  wait: "echo at-work-now; sleep 30",
  waiting: /^at-work-now/m,
  ask: ["read -p 'name? ' n; echo \"got=$n\""],
  oneKey: "echo ready-for-key; read -n1 -s",
  clear: "clear",
  ticks,
  flood,
  // No history file for less, also in a WSL home that the tests cannot replace.
  fullScreen: (file) => `LESSHISTFILE=- less ${file}`,
  ...extra,
});

const cmd: Shell = {
  id: "cmd",
  name: "cmd",
  family: "cmd",
  // Quotes keep | from being a pipe; they are printed too.
  print: (t) => `echo "${t}"`,
  ok: "echo fine",
  exit7: "cmd /c exit 7",
  cd: (folder) => `cd "${folder}"`,
  multi: null,
  longLine: (n) => `echo ${"a".repeat(n)}END`,
  longOutput: (n) => new RegExp(`^a{${n}}END$`, "m"),
  wait: "ping -n 30 127.0.0.1",
  waiting: /TTL=/,
  ask: ["set /p N=name? ", "echo got=%N%"],
  oneKey: "echo ready-for-key & pause",
  clear: "cls",
  ticks,
  flood,
  fullScreen: () => `node ${programs}/alt-screen.mjs`,
};

const exists = (file: string | undefined) => !!file && existsSync(file);

function find(): Shell[] {
  const shells: Shell[] = [powershell("powershell", "Windows PowerShell 5.1"), cmd, posix("gitbash", "Git Bash")];
  if (exists(path.join(process.env["ProgramFiles"] ?? "C:\\Program Files", "PowerShell", "7", "pwsh.exe"))) shells.push(powershell("pwsh", "PowerShell 7"));
  const listed = spawnSync("wsl.exe", ["-l", "-q"], { encoding: "utf16le", timeout: 20_000, windowsHide: true });
  const distro =
    listed.status === 0
      ? listed.stdout.split(/\r?\n/).map((line) => line.replace(/[\0\uFEFF]/g, "").trim()).find((name) => name && !name.startsWith("docker-"))
      : undefined;
  if (distro) {
    // Node may not exist inside WSL: the same programs, written for bash.
    shells.push(
      posix(`wsl:${distro}`, `WSL (${distro})`, {
        ticks: (count, every) => `for i in $(seq 1 ${count}); do echo tick-$i-of-${count}; sleep ${every / 1000}; done; echo TICK DONE`,
        flood: (mb) => `yes 'flood ${"x".repeat(92)}' | head -c ${mb * 1_000_000}; echo; echo FLOOD DONE`,
      }),
    );
  }
  return shells;
}

export const SHELLS: Shell[] = find();
console.log(`shells under test: ${SHELLS.map((s) => s.name).join(", ")}`);
