// What the list above the box proposes (SPEC 6.6). Pure: the caller fetches the candidates.
import type { ShellFamily } from "@szpshell/core/types";

export type SuggestKind = "path" | "folder" | "branch" | "script" | "host" | "command" | "option";

export interface Context {
  kind: SuggestKind;
  /** The word being typed (may be empty). */
  word: string;
  /** Where it starts in the text. */
  start: number;
  /** For `option`: the tool. */
  tool?: string;
}

export interface Suggestion {
  /** What replaces the word. */
  value: string;
  label: string;
  kind: SuggestKind;
  hint?: string;
}

const FOLDER_COMMANDS = /^(cd|chdir|set-location|sl|pushd)$/i;
const PATH_COMMANDS = /^(ls|dir|cat|type|more|less|code|notepad|python|py|node|get-content|get-childitem|gci|gc|ii|invoke-item|rm|del|cp|copy|mv|move|mkdir)$/i;

/** Only well-known options, short on purpose. */
export const TOOL_OPTIONS: Record<string, string[]> = {
  git: ["status", "add", "commit", "push", "pull", "switch", "checkout", "branch", "merge", "log", "diff", "stash", "fetch", "restore", "clone", "--help"],
  npm: ["run", "install", "test", "start", "ci", "update", "outdated", "init", "--version"],
  python: ["-m", "-c", "--version", "--help"],
  pip: ["install", "uninstall", "list", "show", "freeze", "-r", "--upgrade"],
  claude: ["--resume", "--continue", "--model", "--permission-mode", "--help", "--version"],
  docker: ["ps", "images", "compose", "run", "stop", "logs", "build", "exec", "pull"],
  ssh: ["-p", "-i"],
};

const SEPARATORS = /[|&;]/;

/** The word under the caret and what kind of thing it wants to be; null when nothing should be proposed. */
export function contextOf(text: string, caret: number, family: ShellFamily): Context | null {
  if (caret !== text.length && !/^\s/.test(text.slice(caret))) return null;
  const before = text.slice(0, caret);
  if (before.includes("\n")) return null;
  if (before.startsWith(":")) return { kind: "command", word: before.slice(1).trimStart(), start: 0 };
  // Only the command being typed counts: what stands after the last separator.
  const segmentStart = before.split(SEPARATORS).slice(0, -1).join(" ").length + (SEPARATORS.test(before) ? 1 : 0);
  const segment = before.slice(segmentStart);
  const word = /(?:"[^"]*|'[^']*|[^\s"']*)$/.exec(segment)?.[0] ?? "";
  const start = caret - word.length;
  const words = segment.slice(0, segment.length - word.length).trim().split(/\s+/).filter(Boolean);
  const first = words[0] ?? "";

  if (words.length === 0) return word.length >= 3 && !/[\\/.]/.test(word) ? { kind: "command", word, start } : null;
  if (/^git$/i.test(first) && /^(checkout|switch|merge|branch|rebase)$/.test(words[1] ?? "") && !word.startsWith("-")) return { kind: "branch", word, start };
  if (/^npm$/i.test(first) && words[1] === "run" && words.length === 2) return { kind: "script", word, start };
  if (/^ssh$/i.test(first) && words.length === 1 && !word.startsWith("-")) return { kind: "host", word, start };
  if (FOLDER_COMMANDS.test(first) && !word.startsWith("-") && !(family === "cmd" && word.startsWith("/"))) return { kind: "folder", word, start };
  if (/[\\/]/.test(word) && !word.startsWith("-") && !/^[a-z]+:\/\//i.test(word) && !(family === "cmd" && /^\/.?$/.test(word))) return { kind: "path", word, start };
  if (PATH_COMMANDS.test(first) && !word.startsWith("-") && !(family === "cmd" && word.startsWith("/")) && (word.length > 0 || words.length === 1)) return { kind: "path", word, start };
  const tool = first.toLowerCase().replace(/^(python3|py)$/, "python").replace(/^pip3$/, "pip");
  if (words.length === 1 && Object.hasOwn(TOOL_OPTIONS, tool) && word.length > 0) return { kind: "option", word, start, tool };
  return null;
}

/** For a path word: the folder to list (as typed, may be empty) and the part to match in it. */
export function splitPath(word: string): { folder: string; name: string; quote: string } {
  const quote = /^["']/.test(word) ? word[0]! : "";
  const plain = word.slice(quote.length);
  const cut = Math.max(plain.lastIndexOf("/"), plain.lastIndexOf("\\"));
  return { folder: plain.slice(0, cut + 1), name: plain.slice(cut + 1), quote };
}

/** The text a path suggestion puts in place of the word, quoted when the name needs it. */
export function pathValue(word: string, name: string, dir: boolean, family: ShellFamily): string {
  const { folder, quote } = splitPath(word);
  const separator = folder.includes("/") || family === "bash" ? "/" : "\\";
  const value = `${folder}${name}${dir ? separator : ""}`;
  const needs = quote || /[\s&()';,$`]/.test(value);
  if (!needs) return value;
  if (family === "cmd") return `"${value}"`;
  const mark = quote || "'";
  if (mark === "'") return `'${value.replace(/'/g, family === "powershell" ? "''" : "'\\''")}'`;
  return `"${value}"`;
}

const fold = (s: string) => s.normalize("NFD").replace(/\p{M}/gu, "").toLowerCase();

/** Candidates that start with the word first, then those that contain it; never the word itself. */
export function rank<T>(candidates: T[], word: string, text: (c: T) => string, limit = 6): T[] {
  const wanted = fold(word.replace(/^["']/, ""));
  const starts: T[] = [];
  const holds: T[] = [];
  for (const candidate of candidates) {
    const value = fold(text(candidate));
    if (value === wanted) continue;
    if (value.startsWith(wanted)) starts.push(candidate);
    else if (wanted.length > 1 && value.includes(wanted)) holds.push(candidate);
    if (starts.length >= limit) break;
  }
  return [...starts, ...holds].slice(0, limit);
}
