// An app opened from Finder or the Dock gets launchd's short PATH: without the user's own, `claude`,
// `node` and everything from Homebrew are "not found". It is asked from the login shell, once.
import { spawn } from "node:child_process";

const BEGIN = "__SZP_PATH_BEGIN__";
const END = "__SZP_PATH_END__";
const TIMEOUT_MS = 5000;
const MAX_OUTPUT = 1_000_000;

/** The value between the two markers: whatever the user's startup files print around it is ignored. */
export function parseLoginPath(output: string): string | null {
  const start = output.lastIndexOf(BEGIN);
  const end = output.indexOf(END, start + BEGIN.length);
  return start < 0 || end < 0 ? null : output.slice(start + BEGIN.length, end);
}

/** Where Homebrew and most installers put programs: added last, so that they are there even without an answer. */
export const USUAL_FOLDERS = "/opt/homebrew/bin:/usr/local/bin";

/** The login shell's folders first, then those this process had and the shell does not name. */
export function mergePath(login: string | null, own: string): string {
  const folders = [...(login ?? "").split(":"), ...own.split(":")].filter((folder) => folder.startsWith("/"));
  return [...new Set(folders)].join(":");
}

/** Null when the shell cannot say in time: the app then keeps the PATH it has. */
export function loginPath(shell: string | undefined, env: NodeJS.ProcessEnv = process.env): Promise<string | null> {
  // Only shells whose `$PATH` is one colon-separated word (fish's is a list).
  const file = shell && /\/(zsh|bash|sh|ksh)$/.test(shell) ? shell : "/bin/zsh";
  return new Promise((resolve) => {
    let output = "";
    let done = false;
    const finish = (value: string | null) => {
      if (done) return;
      done = true;
      clearTimeout(timer);
      resolve(value);
    };
    let child: ReturnType<typeof spawn>;
    try {
      // Its own session: an interactive shell must not reach for a terminal the app was started from.
      child = spawn(file, ["-i", "-l", "-c", `printf '${BEGIN}%s${END}' "$PATH"`], { env, detached: true, stdio: ["ignore", "pipe", "ignore"] });
    } catch {
      return resolve(null);
    }
    const timer = setTimeout(() => {
      // The group this call started, and only it.
      if (child.pid !== undefined) {
        try {
          process.kill(-child.pid, "SIGKILL");
        } catch {
          /* already gone */
        }
      }
      finish(parseLoginPath(output));
    }, TIMEOUT_MS);
    child.stdout?.on("data", (data: Buffer) => {
      if (output.length < MAX_OUTPUT) output += data.toString("utf8");
      // A startup file may leave something running that holds the pipe: the answer is enough.
      const found = parseLoginPath(output);
      if (found !== null) finish(found);
    });
    child.on("error", () => finish(null));
    child.on("close", () => finish(parseLoginPath(output)));
  });
}
