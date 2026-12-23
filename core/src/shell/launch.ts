// How to start each shell: executable, argument array and environment, exactly as proven in
// docs/PROOFS.md. Never a single command string.
import type { ShellProfile } from "../types";
import { familyOf, toShellPath } from "./paths";

export interface LaunchRequest {
  profile: ShellProfile;
  executable: string;
  /** Windows folder to start in, or null. */
  cwd: string | null;
  /** Folder holding szp.ps1, szp.bash and zsh/. */
  integrationDir: string;
  /** False: start the shell plain, without any mark. */
  integration: boolean;
  nonce: string;
  /** Name of the private pipe (PowerShell). */
  pipeName: string;
  env: Readonly<Record<string, string | undefined>>;
  /** The app speaks French: the language of a macOS shell that was given none. */
  french?: boolean;
}

export interface LaunchPlan {
  file: string;
  args: string[];
  env: Record<string, string>;
  /** Windows working folder for the process, or null for the caller's default. */
  cwd: string | null;
  integration: boolean;
}

/** What belongs to Electron, to SZPShell, or to a Claude Code session that started SZPShell. */
const REMOVED = /^(ELECTRON_|CLAUDE_CODE_|CLAUDECODE$|SZP_|SZPSHELL_|NODE_OPTIONS$|ORIGINAL_XDG_|CHROME_)/i;

export function cleanEnv(env: Readonly<Record<string, string | undefined>>): Record<string, string> {
  const out: Record<string, string> = {};
  for (const [key, value] of Object.entries(env)) if (value !== undefined && !REMOVED.test(key)) out[key] = value;
  return out;
}

export const PS_BOOT = ". ([scriptblock]::Create([IO.File]::ReadAllText($env:SZP_INTEGRATION)))";

/** cmd has no hook: PROMPT itself carries the marks. `$e` is ESC, `$e\` ends the string. */
export function cmdPrompt(nonce: string, own: string): string {
  return `$e]133;D;;szp=${nonce}$e\\$e]7717;${nonce};W;$P$e\\$e]133;A;szp=${nonce}$e\\${own}$e]133;B;szp=${nonce}$e\\`;
}

/** PowerShell 7's module folders: its own, the shared one, the user's, and the Store package's. */
const PWSH_MODULES = /\\(powershell(\\\d+(-preview)?)?|windowsapps\\microsoft\.powershell[^\\]*)\\modules\\?$/i;

/**
 * Started from PowerShell 7, SZPShell inherits its module folders, and Windows PowerShell would take
 * PowerShell 7's PSReadLine first: the default Restricted policy refuses it, and the box is lost.
 * PowerShell 7 removes them itself when it starts powershell.exe, but not through a program between.
 */
function dropPwshModules(env: Record<string, string>): void {
  for (const key of Object.keys(env)) {
    if (key.toUpperCase() !== "PSMODULEPATH") continue;
    const kept = env[key]!.split(";").filter((folder) => folder && !PWSH_MODULES.test(folder));
    // Without the variable, Windows PowerShell builds its standard one.
    if (kept.length > 0) env[key] = kept.join(";");
    else delete env[key];
  }
}

function joinWindows(folder: string, name: string): string {
  return `${folder.replace(/[\\/]+$/, "")}\\${name}`;
}

function lookup(env: Record<string, string>, name: string): string | undefined {
  const key = Object.keys(env).find((k) => k.toUpperCase() === name);
  return key === undefined ? undefined : env[key];
}

/** What Terminal.app and friends say of themselves: macOS's shell setup would act on it. */
const OF_ANOTHER_TERMINAL = ["TERM_PROGRAM", "TERM_PROGRAM_VERSION", "TERM_SESSION_ID", "SHELL_SESSION_DIR", "ITERM_SESSION_ID"];

/** macOS's own zsh and bash. Both start as login shells, as in Terminal.app. */
function macPlan(request: LaunchRequest, plan: LaunchPlan): LaunchPlan {
  const { profile, nonce, integrationDir } = request;
  const { env } = plan;
  for (const name of OF_ANOTHER_TERMINAL) delete env[name];
  env.TERM_PROGRAM = "SZPShell";
  // An app opened from the Dock has no language at all, and the shell would take "é" for two keys.
  if (!env.LANG && !env.LC_ALL && !env.LC_CTYPE) env.LANG = request.french ? "fr_FR.UTF-8" : "en_US.UTF-8";
  const folder = integrationDir.replace(/\/+$/, "");
  const test = request.env.SZPSHELL_TEST === "1";
  plan.args = ["-l", "-i"];
  if (!plan.integration) return plan;
  env.SZP_NONCE = nonce;
  if (test) env.SZP_NO_HISTORY = "1";
  if (profile.kind === "zsh") {
    // zsh reads its startup files from ZDOTDIR: ours, which read the user's and then put it back.
    if (env.ZDOTDIR) env.SZP_USER_ZDOTDIR = env.ZDOTDIR;
    env.ZDOTDIR = `${folder}/zsh`;
  } else {
    // --init-file is ignored by a login shell: szp.bash loads what a login shell loads.
    plan.args = ["--init-file", `${folder}/szp.bash`, "-i"];
  }
  return plan;
}

export function launchPlan(request: LaunchRequest): LaunchPlan {
  const { profile, nonce, integrationDir } = request;
  const env = cleanEnv(request.env);
  const plan: LaunchPlan = { file: request.executable, args: [], env, cwd: request.cwd, integration: request.integration };
  const family = familyOf(profile.kind);
  // Test runs must leave the user's command history alone.
  const test = request.env.SZPSHELL_TEST === "1";

  if (profile.kind === "zsh" || profile.kind === "bash") return macPlan(request, plan);

  if (family === "powershell") {
    if (profile.kind === "powershell") dropPwshModules(env);
    plan.args = ["-NoLogo"];
    if (plan.integration) {
      plan.args.push("-NoExit", "-Command", PS_BOOT);
      Object.assign(env, { SZP_INTEGRATION: joinWindows(integrationDir, "szp.ps1"), SZP_NONCE: nonce, SZP_PIPE: request.pipeName });
      if (test) env.SZP_NO_HISTORY = "1";
    }
  } else if (family === "cmd") {
    if (plan.integration) {
      const own = lookup(env, "PROMPT") || "$P$G";
      for (const key of Object.keys(env)) if (key.toUpperCase() === "PROMPT") delete env[key];
      env.PROMPT = cmdPrompt(nonce, own);
    }
  } else if (profile.kind === "gitbash") {
    env.CHERE_INVOKING = "1";
    plan.args = plan.integration ? ["--init-file", joinWindows(integrationDir, "szp.bash").replace(/\\/g, "/"), "-i"] : ["--login", "-i"];
    // The guard of /etc/bash.bashrc, lifted by szp.bash: see there.
    if (plan.integration) Object.assign(env, { SZP_NONCE: nonce, CYG_SYS_BASHRC: "1", SZP_SYSRC_SKIPPED: "1" });
    if (plan.integration && test) env.SZP_NO_HISTORY = "1";
  } else if (profile.kind === "wsl") {
    const distro = profile.distro ?? "";
    // A name starting with "-" would be read as an option.
    if (!distro || distro.startsWith("-")) throw new Error("invalid WSL distribution name");
    const context = { kind: profile.kind, distro };
    const init = toShellPath(joinWindows(integrationDir, "szp.bash"), context);
    plan.integration = plan.integration && init !== null;
    plan.args = ["-d", distro];
    const folder = request.cwd === null ? null : toShellPath(request.cwd, context);
    plan.args.push("--cd", folder ?? "~");
    // The process itself starts from a Windows folder; "--cd" places the shell.
    if (request.cwd?.startsWith("\\\\")) plan.cwd = null;
    if (plan.integration && init !== null) {
      plan.args.push("--", "bash", "--init-file", init, "-i");
      env.SZP_NONCE = nonce;
      const shared = lookup(env, "WSLENV");
      env.WSLENV = shared ? `${shared}:SZP_NONCE/u` : "SZP_NONCE/u";
      if (test) {
        env.SZP_NO_HISTORY = "1";
        env.WSLENV += ":SZP_NO_HISTORY/u";
      }
    }
  } else {
    throw new Error(`cannot launch a ${profile.kind} terminal`);
  }
  return plan;
}
