// Which `ssh` is started for a saved machine. Windows' own program, with an argument array; tests
// use a fake one, and in test mode nothing else.
import { existsSync } from "node:fs";
import path from "node:path";
import { cleanEnv } from "@szpshell/core/shell/launch";
import { sshArgs } from "@szpshell/core/shell/ssh";
import type { SshHost } from "@szpshell/core/types";
import type { CreateExtra } from "../hostProtocol";
import { MAC, OS } from "../os";

function program(env: NodeJS.ProcessEnv): { file: string; before: string[] } | null {
  if (env.SZPSHELL_TEST === "1") {
    const fake = env.SZPSHELL_SSH_BIN;
    if (!fake || !path.isAbsolute(fake)) return null;
    if (!/\.[cm]?js$/.test(fake)) return { file: fake, before: [] };
    const node = (env.PATH ?? env.Path ?? "")
      .split(path.delimiter)
      .filter((folder) => path.isAbsolute(folder))
      .map((folder) => path.join(folder, MAC ? "node" : "node.exe"))
      .find((file) => existsSync(file));
    return node ? { file: node, before: [fake] } : null;
  }
  const file = MAC ? "/usr/bin/ssh" : path.join(env.SystemRoot || "C:\\Windows", "System32", "OpenSSH", "ssh.exe");
  return existsSync(file) ? { file, before: [] } : null;
}

/** Throws with a short reason when the machine or the program is not usable. */
export function sshLaunch(host: SshHost, env: NodeJS.ProcessEnv = process.env): NonNullable<CreateExtra["ssh"]> {
  const args = sshArgs(host, OS);
  if (!args) throw new Error("invalid-ssh-host");
  const ssh = program(env);
  if (!ssh) throw new Error("ssh-missing");
  // "-t": a terminal is wanted although a command is given (the integration).
  return { file: ssh.file, args: [...ssh.before, ...(host.integration ? ["-t"] : []), ...args], env: { ...cleanEnv(env), TERM: "xterm-256color" }, integration: host.integration };
}
