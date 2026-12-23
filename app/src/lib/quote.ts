// The one place where a name that came from the disk or a repository is written as shell text. A file
// may be called `$(calc).txt`: whatever is inserted must reach the program as one literal argument.
// The quoting matches core/shell/cd.ts.
import type { ShellFamily } from "@szpshell/core/types";

/** PowerShell reads the typographic quotes as single quotes too. */
const PS_QUOTE = "'\u2018\u2019\u201a\u201b";
const PS_QUOTES = new RegExp(`[${PS_QUOTE}]`, "g");
/** A newline is a legal Linux file name, and would press Enter. */
const CONTROL = /[\u0000-\u001f\u007f-\u009f\u2028\u2029]/;
/** Names no shell reads anything into. A leading "-" would be an option, "@" or "~" special. */
const PLAIN = { powershell: /^[\p{L}\p{M}\p{N}_.:\\/][\p{L}\p{M}\p{N}_.:\\/@-]*$/u, cmd: /^[\p{L}\p{M}\p{N}_.:\\/][\p{L}\p{M}\p{N}_.:\\/@-]*$/u, bash: /^[\p{L}\p{M}\p{N}_.:/][\p{L}\p{M}\p{N}_.:/@-]*$/u };

/** Null when this shell has no safe way to write the value: nothing is inserted then. */
export function quoteArg(value: string, family: ShellFamily): string | null {
  if (!value || CONTROL.test(value)) return null;
  if (PLAIN[family].test(value)) return value;
  // cmd expands "%name%" even between quotes, and has no way to hold a quote.
  if (family === "cmd") return /["%]/.test(value) ? null : `"${value}"`;
  if (family === "powershell") return `'${value.replace(PS_QUOTES, "$&$&")}'`;
  return `'${value.replace(/'/g, "'\\''")}'`;
}

export interface Scan {
  /** Where the command being typed starts: after the last unquoted `|`, `&` or `;`. */
  segment: number;
  /** Where the word under the end of the text starts. */
  word: number;
  /** The text read as the shell would: quotes and escapes removed. */
  literal: string;
}

/** Reads a line far enough to know where words end, whatever quotes they hold. */
export function scan(text: string, family: ShellFamily): Scan {
  const escape = family === "powershell" ? "`" : family === "bash" ? "\\" : "";
  const single = family === "powershell" ? PS_QUOTE : family === "bash" ? "'" : "";
  let quote: "'" | '"' | null = null;
  let segment = 0;
  let word = 0;
  let literal = "";
  for (let i = 0; i < text.length; i++) {
    const c = text[i]!;
    if (quote === "'") {
      if (!single.includes(c)) literal += c;
      else if (family === "powershell" && i + 1 < text.length && single.includes(text[i + 1]!)) literal += text[++i];
      else quote = null;
    } else if (quote === '"') {
      if (c === '"') quote = null;
      // A backslash before a letter is part of a Windows path, even in bash.
      else if (c === escape && i + 1 < text.length && (family !== "bash" || '"\\$`'.includes(text[i + 1]!))) literal += text[++i];
      else literal += c;
    } else if (c === '"') quote = '"';
    else if (single.includes(c)) quote = "'";
    else if (c === escape && i + 1 < text.length && (family !== "bash" || /[\s'"\\$`&|;()<>]/.test(text[i + 1]!))) literal += text[++i];
    else {
      literal += c;
      if ("|&;".includes(c)) segment = word = i + 1;
      else if (/\s/.test(c)) word = i + 1;
    }
  }
  return { segment, word, literal };
}
