// What a dangerous command would touch, for the confirmation: real folders, and how much is in them.
import type { FilesApi } from "@szpshell/core/api";
import type { DangerFinding } from "@szpshell/core/types";
import { resolvePath, type ResolveContext } from "../pathResolve";

export interface Target {
  written: string;
  /** Null when it cannot be known without running the command. */
  path: string | null;
  state: "folder" | "file" | "missing" | "unknown";
  /** Direct entries of a folder. */
  entries: number | null;
  /** True for `*` patterns: the facts are about the folder they are in. */
  pattern: boolean;
}

const MAX_TARGETS = 6;

export async function inspectTargets(findings: DangerFinding[], context: ResolveContext, files: Pick<FilesApi, "stat" | "list">): Promise<Target[]> {
  const written = [...new Set(findings.filter((f) => f.level === "destructive").flatMap((f) => f.targets).flatMap(listed))].slice(0, MAX_TARGETS);
  return Promise.all(written.map((target) => inspect(target, context, files)));
}

/** PowerShell takes several paths separated by commas: each is a target. */
const listed = (written: string) => (/^['"]/.test(written) ? [written] : written.split(",").filter(Boolean));

async function inspect(written: string, context: ResolveContext, files: Pick<FilesApi, "stat" | "list">): Promise<Target> {
  const pattern = /[*?]/.test(written);
  // "*.log" is about its folder; "build\*" about "build".
  const plain = pattern ? written.replace(/(^|[\\/])[^\\/]*[*?].*$/, "$1") || "." : written;
  const unknown: Target = { written, path: null, state: "unknown", entries: null, pattern };
  if (/^(https?:|hk(lm|cu|cr|u|cc)[:\\])/i.test(written)) return unknown;
  const path = resolvePath(plain, context);
  if (!path) return unknown;
  try {
    const [found] = await files.stat([path]);
    if (!found?.exists) return { ...unknown, path, state: "missing" };
    if (!found.dir) return { ...unknown, path, state: "file" };
    const inside = await files.list(path);
    return { written, path, state: "folder", entries: inside?.length ?? null, pattern };
  } catch {
    return { ...unknown, path };
  }
}
