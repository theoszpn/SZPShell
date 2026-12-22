// Light syntax colours for the input box. It only colours: the pieces joined together are always the
// text itself, so the colour layer can never disagree with what will run.
import type { ShellFamily } from "@szpshell/core/types";

export type SegmentKind = "plain" | "command" | "flag" | "string" | "variable" | "path" | "operator" | "comment" | "part";

export interface Segment {
  text: string;
  kind: SegmentKind;
}

/** A `<part>` left to fill in a command: no space next to the angle brackets. */
export const PART = /<[\p{L}\p{N}_](?:[\p{L}\p{N}_ .\-/|]{0,38}[\p{L}\p{N}_.])?>/u;
const PART_AT = new RegExp(PART.source, "uy");
const OPERATOR = /(?:&&|\|\||>>|2>&1|2>|[|;&<>])/y;
const PATHISH = /[\\/]|^~|^\.\.?$|\.[A-Za-z][A-Za-z0-9]{0,6}$/;

export function highlight(text: string, family: ShellFamily): Segment[] {
  const out: Segment[] = [];
  const push = (part: string, kind: SegmentKind) => {
    const last = out[out.length - 1];
    if (last && last.kind === kind) last.text += part;
    else if (part) out.push({ text: part, kind });
  };
  const variable = family === "cmd" ? /%[^%\s"]+%/y : /\$(?:\{[^}]*\}|env:\w+|\w+|[?$^_@#*])/y;
  const at = (re: RegExp, i: number) => {
    re.lastIndex = i;
    return re.exec(text)?.[0] ?? null;
  };
  let commandNext = true;
  let i = 0;
  while (i < text.length) {
    const c = text[i]!;
    if (c === " " || c === "\t") {
      push(c, "plain");
      i++;
      continue;
    }
    if (c === "\n") {
      push(c, "plain");
      commandNext = true;
      i++;
      continue;
    }
    if (c === "#" && family !== "cmd" && (i === 0 || /\s/.test(text[i - 1]!))) {
      const end = text.indexOf("\n", i);
      push(text.slice(i, end < 0 ? text.length : end), "comment");
      i = end < 0 ? text.length : end;
      continue;
    }
    const part = c === "<" ? at(PART_AT, i) : null;
    if (part) {
      push(part, "part");
      i += part.length;
      commandNext = false;
      continue;
    }
    const operator = at(OPERATOR, i);
    if (operator) {
      push(operator, "operator");
      i += operator.length;
      // A redirection is followed by a file, the others by another command.
      commandNext = !/[<>]/.test(operator);
      continue;
    }
    if (c === '"' || (c === "'" && family !== "cmd")) {
      i = quoted(text, i, c, family, push, variable);
      commandNext = false;
      continue;
    }
    const value = at(variable, i);
    if (value) {
      push(value, "variable");
      i += value.length;
      commandNext = false;
      continue;
    }
    let end = i + 1;
    while (end < text.length && !/[\s|;&<>"'$%]/.test(text[end]!)) end++;
    const word = text.slice(i, end);
    if (commandNext) push(word, "command");
    else if (/^-{1,2}[^-]?/.test(word) && word.startsWith("-")) push(word, "flag");
    else if (family === "cmd" && /^\/[A-Za-z?]{1,3}(:|$)/.test(word)) push(word, "flag");
    else if (PATHISH.test(word)) push(word, "path");
    else push(word, "plain");
    commandNext = false;
    i = end;
  }
  return out;
}

/** A quoted string, with the variables and parts it holds. Returns the index after it. */
function quoted(text: string, from: number, quote: string, family: ShellFamily, push: (part: string, kind: SegmentKind) => void, variable: RegExp): number {
  const escape = quote === '"' ? (family === "powershell" ? "`" : family === "bash" ? "\\" : "") : "";
  let run = from;
  let i = from + 1;
  const flush = (to: number) => push(text.slice(run, to), "string");
  while (i < text.length) {
    if (escape && text[i] === escape) {
      i += 2;
      continue;
    }
    if (text[i] === quote) {
      flush(i + 1);
      return i + 1;
    }
    variable.lastIndex = i;
    PART_AT.lastIndex = i;
    const inner = text[i] === "<" ? PART_AT.exec(text)?.[0] : quote === '"' ? variable.exec(text)?.[0] : undefined;
    if (inner) {
      flush(i);
      push(inner, text[i] === "<" ? "part" : "variable");
      i += inner.length;
      run = i;
      continue;
    }
    i++;
  }
  flush(text.length);
  return text.length;
}
