// What is known of a project action that was started (SPEC 9), and where it may run. Pure.
import { currentOs } from "./os";
import { joinPath } from "./paths";
import { projectShell } from "@szpshell/core/os";
import type { ProjectAction, TerminalKind, TerminalState } from "@szpshell/core/types";

/** The folder an action runs in: the one its confirmation names. */
export function actionFolder(projectPath: string, cwd: string): string {
  return cwd ? joinPath(projectPath, cwd) : projectPath;
}

/** The shell project commands are written for: PowerShell on Windows, the user's zsh or bash on a Mac. */
export const actionShell = (chosenProfile?: string) => projectShell(currentOs(), chosenProfile);

/** Windows paths name the same folder whatever their case, slashes or trailing separator. */
const normal = (path: string) =>
  path
    .replace(/\//g, "\\")
    .replace(/\\\.(?=\\|$)/g, "")
    .replace(/(?<!^)\\+$/, "")
    .toLowerCase();

export const sameFolder = (a: string | null, b: string): boolean => a !== null && normal(a) === normal(b);

/**
 * What to do with the pane an action used before: run there, change its folder first, or leave it alone
 * and open another (it is busy, gone, or not the shell project commands are written for).
 */
export function paneChoice(terminal: { kind: TerminalKind; state: TerminalState; cwd: string | null } | undefined, folder: string, shell: TerminalKind = actionShell()): "reuse" | "move" | "new" {
  if (terminal?.kind !== shell || terminal.state !== "prompt") return "new";
  return sameFolder(terminal.cwd, folder) ? "reuse" : "move";
}

/**
 * An action whose command was typed in the editor. A detected one becomes the user's own, or core would
 * take the difference for a change in the project; either way it is shown again before it first runs.
 * Typing the saved command back restores it as it was.
 */
export function withCommand(saved: ProjectAction, command: string, detected: boolean): ProjectAction {
  if (command === saved.command) return saved;
  return { ...saved, command, source: "user", confirmed: !detected };
}
export interface ActionRun {
  terminalId: string;
  since: number;
  /** `stuck`: Ctrl+C was not enough, ending the process tree is offered. */
  phase: "running" | "stopping" | "stuck" | "ended";
  /** Address seen in the output; shown as a button once it answers. */
  url: string | null;
  answers: boolean;
  busyPort: number | null;
  failed: boolean;
}

export type RunEvent =
  | { type: "output"; url: string | null; busyPort: number | null }
  | { type: "answered" }
  | { type: "stop" }
  | { type: "stop-timeout" }
  | { type: "ended"; failed: boolean };

export const startRun = (terminalId: string, since: number): ActionRun => ({ terminalId, since, phase: "running", url: null, answers: false, busyPort: null, failed: false });

export function runNext(run: ActionRun, event: RunEvent): ActionRun {
  switch (event.type) {
    case "output": {
      const url = run.url ?? event.url;
      const busyPort = run.busyPort ?? event.busyPort;
      return url === run.url && busyPort === run.busyPort ? run : { ...run, url, busyPort };
    }
    case "answered":
      return run.phase === "ended" || run.answers ? run : { ...run, answers: true };
    case "stop":
      return run.phase === "running" ? { ...run, phase: "stopping" } : run;
    case "stop-timeout":
      return run.phase === "stopping" ? { ...run, phase: "stuck" } : run;
    case "ended":
      // Stopped by the user is not a failure.
      return run.phase === "ended" ? run : { ...run, phase: "ended", answers: false, failed: event.failed && run.phase === "running" };
  }
}

export const isLive = (run: ActionRun | undefined): boolean => run !== undefined && run.phase !== "ended";
