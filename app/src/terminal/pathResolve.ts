// A path as written in a command or in output, made into a full path of this computer from the folder it was
// written in.
import { familyOf, toWindowsPath } from "@szpshell/core/shell/paths";
import { isMac } from "../lib/os";
import type { TerminalKind } from "@szpshell/core/types";

export interface ResolveContext {
  kind: TerminalKind;
  cwd: string | null;
  home: string;
  distro?: string;
}

/** Null when the path cannot be known without asking the shell (variables, unknown folder). */
export function resolvePath(written: string, context: ResolveContext): string | null {
  let target = written.replace(/^(['"])(.*)\1$/, "$2");
  if (!target || /[$%`]/.test(target)) return null;
  if (target === "~" || /^~[\\/]/.test(target)) target = context.home + target.slice(1);
  if (isMac()) return target.startsWith("/") ? posix(target.split("/")) : context.cwd ? posix([...context.cwd.split("/"), ...target.split("/")]) : null;
  const bash = familyOf(context.kind) === "bash";
  if (bash && target.startsWith("/")) {
    return toWindowsPath(target, context.distro === undefined ? { kind: context.kind } : { kind: context.kind, distro: context.distro });
  }
  if (target.startsWith("\\\\")) return target;
  const drive = /^([A-Za-z]:)([\\/].*)?$/.exec(target);
  if (drive) return join(drive[1]!, (drive[2] ?? "").split(/[\\/]/));
  const cwd = context.cwd;
  if (!cwd) return null;
  const parts = target.split(/[\\/]/);
  const root = /^(\\\\[^\\]+\\[^\\]+|[A-Za-z]:)(.*)$/.exec(cwd);
  if (!root) return null;
  // A leading separator means "from the root of the current drive".
  const from = /^[\\/]/.test(target) ? [] : root[2]!.split(/[\\/]/);
  return join(root[1]!, [...from, ...parts]);
}

function posix(parts: string[]): string {
  const out: string[] = [];
  for (const part of parts) {
    if (part === "..") out.pop();
    else if (part && part !== ".") out.push(part);
  }
  return `/${out.join("/")}`;
}

function join(root: string, parts: string[]): string {
  const out: string[] = [];
  for (const part of parts) {
    if (part === "..") out.pop();
    else if (part && part !== ".") out.push(part);
  }
  return out.length ? `${root}\\${out.join("\\")}` : `${root}\\`;
}
