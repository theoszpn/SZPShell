import { isLocalPath, type Os } from "../os";

// How `ssh` is started (SPEC 10.2): an argument array in which nothing typed by anyone can become
// an option, and, when asked, the bash integration sent for that one connection.

export interface SshTarget {
  host: string;
  user: string;
  port: number;
  keyFile: string | null;
}

/** A name or an address. Never starts with "-", never holds "@", spaces or shell characters. */
export function validSshHost(host: string): boolean {
  if (host.length > 253) return false;
  return /^[A-Za-z0-9_]([A-Za-z0-9_.-]*[A-Za-z0-9_])?\.?$/.test(host) || (host.includes(":") && /^[0-9A-Fa-f:]{2,45}(%[A-Za-z0-9]{1,20})?$/.test(host));
}

export function validSshUser(user: string): boolean {
  return /^[A-Za-z_][A-Za-z0-9_.-]{0,63}\$?$/.test(user);
}

/** The arguments before the command, or null when a part of the machine is not acceptable. */
export function sshArgs(target: SshTarget, os: Os = "windows"): string[] | null {
  const { host, user, port, keyFile } = target;
  if (!validSshHost(host) || !validSshUser(user) || !Number.isInteger(port) || port < 1 || port > 65535) return null;
  if (keyFile !== null && !isLocalPath(os, keyFile)) return null;
  return ["-p", String(port), ...(keyFile === null ? [] : ["-i", keyFile]), `${user}@${host}`];
}

/** Base64 of UTF-8 text. */
function base64(text: string): string {
  let binary = "";
  for (const byte of new TextEncoder().encode(text)) binary += String.fromCharCode(byte);
  return btoa(binary);
}

/**
 * The command run on the machine: bash reads the integration from a pipe, so no file is written
 * there. It needs `bash` and `base64`, which Raspberry Pi OS has. `script` is szp.bash.
 */
export function sshIntegrationCommand(script: string, nonce: string): string {
  if (!/^[0-9a-f]{16,64}$/.test(nonce)) throw new Error("invalid nonce");
  const lines = script.split(/\r?\n/).filter((line) => !/^\s*(#|$)/.test(line));
  const encoded = base64(`SZP_NONCE=${nonce}\n${lines.join("\n")}\n`);
  return `bash -c 'exec bash --init-file <(echo ${encoded} | base64 -d) -i'`;
}
