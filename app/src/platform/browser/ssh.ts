// What the pretend ssh says when a machine cannot be reached. The host name chooses the failure, so
// that each one can be seen: absent.local, refuse.local, cle.local.
import type { SshHost } from "@szpshell/core/types";

export function sshFailure(host: SshHost): string[] | null {
  if (host.host === "absent.local") return [`ssh: Could not resolve hostname ${host.host}: No such host is known.`];
  if (host.host === "refuse.local") return [`ssh: connect to host ${host.host} port ${host.port}: Connection refused`];
  if (host.host === "cle.local") {
    return ["@@@ WARNING: REMOTE HOST IDENTIFICATION HAS CHANGED! @@@", "IT IS POSSIBLE THAT SOMEONE IS DOING SOMETHING NASTY!", "Host key verification failed."];
  }
  return null;
}
