// Which home folder the desktop side works with. Tests replace it, so that they never read or
// touch the user's own files, least of all ~/.claude.
import path from "node:path";

export interface Home {
  home: string;
  /** Claude Code's folder, or null when it must not be read (a test without its own home). */
  claude: string | null;
  /** The file Claude Code keeps its per-folder choices in, or null. */
  claudeJson: string | null;
  localAppData: string | null;
}

export function resolveHome(env: Readonly<Record<string, string | undefined>>, systemHome: string): Home {
  const override = env.SZPSHELL_HOME;
  if (override && path.isAbsolute(override)) {
    return {
      home: override,
      claude: path.join(override, ".claude"),
      claudeJson: path.join(override, ".claude.json"),
      localAppData: path.join(override, "AppData", "Local"),
    };
  }
  const test = env.SZPSHELL_TEST === "1";
  const moved = env.CLAUDE_CONFIG_DIR && path.isAbsolute(env.CLAUDE_CONFIG_DIR) ? env.CLAUDE_CONFIG_DIR : null;
  return {
    home: systemHome,
    claude: test ? null : (moved ?? path.join(systemHome, ".claude")),
    claudeJson: test ? null : path.join(moved ?? systemHome, ".claude.json"),
    localAppData: env.LOCALAPPDATA ?? null,
  };
}
