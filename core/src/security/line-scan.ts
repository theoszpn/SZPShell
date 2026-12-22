// Where the strings, the comment and the regex literals of one line of code are. Line-local on purpose:
// nothing is remembered from one line to the next. Free of Node imports.

export interface Literal {
  /** Index of the opening quote. */
  start: number;
  /** Index of the closing quote; the length of the line when there is none. */
  end: number;
}

export interface Scan {
  strings: Literal[];
  /** The line without its trailing comment. */
  code: string;
  /** `code` with the content of strings and regex literals removed: its brackets are those of the code. */
  bare: string;
  /** A text that is opened here and not closed: it goes on over the following lines. */
  open: '"""' | "'''" | "`" | null;
}

/** A character before "/" after which it starts a regex literal and is no division. */
const BEFORE_REGEX = /(?:^|[=(,:[!&|?{};]|\breturn)\s*$/;

/** "don't": an apostrophe inside a word opens no string. String prefixes (r, b, f, u) do. */
export const isApostrophe = (text: string, at: number): boolean =>
  text[at] === "'" && /\p{L}/u.test(text[at - 1] ?? "") && !/(?:^|[^\p{L}\p{N}_])[rRbBuUfF]{1,2}$/u.test(text.slice(Math.max(0, at - 3), at));

/** Index of the quote that closes the one at `start`, or the length of the text. */
export function stringEnd(text: string, start: number): number {
  const quote = text[start] as string;
  // Inside `${…}` of a template, a backtick starts another template and does not end this one.
  let depth = 0;
  for (let i = start + 1; i < text.length; i++) {
    if (text[i] === "\\") i++;
    else if (quote === "`" && text.startsWith("${", i)) depth++;
    else if (depth > 0 && text[i] === "}") depth--;
    else if (depth === 0 && text[i] === quote) return i;
  }
  return text.length;
}

/** The end of the regex literal starting at `at`, or -1 when there is none. */
export function regexEnd(text: string, at: number): number {
  const next = text[at + 1];
  if (text[at] !== "/" || next === "/" || next === "*" || !BEFORE_REGEX.test(text.slice(Math.max(0, at - 12), at))) return -1;
  let inClass = false;
  for (let i = at + 1; i < text.length; i++) {
    const c = text[i];
    if (c === "\\") i++;
    else if (c === "[") inClass = true;
    else if (c === "]") inClass = false;
    else if (c === "/" && !inClass) return i;
  }
  return -1;
}

const startsComment = (text: string, at: number): boolean =>
  (at === 0 || /\s/.test(text[at - 1]!)) && (text[at] === "#" || text.startsWith("//", at));

export function scanLine(line: string): Scan {
  const strings: Literal[] = [];
  let bare = "";
  let open: Scan["open"] = null;
  let i = 0;
  for (; i < line.length; i++) {
    const c = line[i]!;
    if (startsComment(line, i)) break;
    if (c === '"' || c === "'" || c === "`") {
      if (isApostrophe(line, i)) continue;
      const triple = c !== "`" && line.startsWith(c.repeat(3), i);
      const close = triple ? line.indexOf(c.repeat(3), i + 3) : stringEnd(line, i);
      const end = close < 0 ? line.length : close;
      strings.push({ start: i, end });
      bare += '""';
      if (end >= line.length) {
        if (triple) open = c === '"' ? '"""' : "'''";
        else if (c === "`") open = "`";
        break;
      }
      i = triple ? end + 2 : end;
      continue;
    }
    if (line.startsWith("/*", i)) {
      const end = line.indexOf("*/", i + 2);
      i = end < 0 ? line.length : end + 1;
      continue;
    }
    const regex = c === "/" ? regexEnd(line, i) : -1;
    if (regex >= 0) {
      i = regex;
      continue;
    }
    bare += c;
  }
  return { strings, code: line.slice(0, i), bare, open };
}

/** What a text goes on with once it is closed: the next argument, the closing bracket, a method. */
const GOES_ON = /^\s*[,;)\]}.+%]/;
/** Before these a delimiter opens a text (`join(\`, \`)`), so it closes none. */
const OPENS_AFTER = /[([{=,:+|?&!<>\s]$/;

/**
 * Where the code starts again on a line that closes a text opened above, or 0. One line cannot say so
 * for sure: taken when the first quote of the line is a triple quote or a backtick, stands at the start
 * or right after the text, and is followed by what only follows a finished value.
 */
export function afterClosing(line: string): number {
  const at = line.search(/["'`]/);
  if (at < 0) return 0;
  const delimiter = line[at] === "`" ? "`" : line[at]!.repeat(3);
  if (!line.startsWith(delimiter, at)) return 0;
  const before = line.slice(0, at);
  const end = at + delimiter.length;
  return (before.trim() === "" || !OPENS_AFTER.test(before)) && GOES_ON.test(line.slice(end)) ? end : 0;
}

export const bracketDepth = (bare: string): number =>
  (bare.match(/[([{]/g)?.length ?? 0) - (bare.match(/[)\]}]/g)?.length ?? 0);
