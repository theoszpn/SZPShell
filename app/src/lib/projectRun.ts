// What is known of a project action that was started (SPEC 9). Pure.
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
