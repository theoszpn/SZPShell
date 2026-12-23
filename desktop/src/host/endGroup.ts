// Ends the process group a terminal's program leads (macOS). The program was started in a session
// of its own, so its group bears its process number.
const GRACE_MS = 500;

type Kill = (pid: number, signal: NodeJS.Signals | 0) => unknown;

/**
 * Hang-up first, then a forced end for what ignored it. Only ever a group: never 0, 1 or a group
 * of SZPShell's own. Resolves once nothing more will be sent.
 */
export function endGroup(pid: number, kill: Kill = process.kill.bind(process), own: readonly number[] = [process.pid, process.ppid], grace = GRACE_MS): Promise<void> {
  if (!Number.isInteger(pid) || pid <= 1 || own.includes(pid)) return Promise.resolve();
  const send = (signal: NodeJS.Signals | 0): boolean => {
    try {
      kill(-pid, signal);
      return true;
    } catch {
      return false;
    }
  };
  if (!send("SIGHUP")) return Promise.resolve();
  return new Promise((resolve) =>
    setTimeout(() => {
      if (send(0)) send("SIGKILL");
      resolve();
    }, grace),
  );
}
