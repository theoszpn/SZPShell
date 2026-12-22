// Secret values never reach the analysis output (SPEC section 4).
import { aboutSecret, isKeyOrPrompt, isTemplate, ordinary, passwordName, plainKey, REFERENCE, SCHEME_VALUE } from "./careful";
import { maskPasswordOption, maskSetters } from "./commands";
import { maskCurlUser, maskFlags } from "./flags";
import { maskForms } from "./forms";
import { afterClosing, isApostrophe, regexEnd, scanLine, stringEnd } from "./line-scan";
import { isSecretName } from "./names";
import { maskTokens } from "./tokens";
import { HIDDEN, maskUrlsIn } from "./url";

/** A name followed by "=", "==", ":" or ":="; the lookbehind keeps a hostile line linear. */
const ASSIGNMENT = /(?<![\w.-])([\w.-]+)["'`]?\]?\s*(?:[:!=]=|=(?!>)|:)\s*/g;
/** `.env`, YAML, shell and Dockerfile lines, where the value is written without quotes. */
const PLAIN_LINE = /^\s*(?:-\s+|export\s+|ENV\s+|ARG\s+|#\s*)?([\w.-]+)(?:=|:\s)/i;
/** A string or bare word that is a credential by its own shape, whatever it is called. */
const CREDENTIAL_STRING = /(["'`])(?:Bearer [^"'`]+|Basic [A-Za-z0-9+/=_.{}$-]{8,}|(?:ghp_|AKIA)[^"'`\s]{4,}|sk-(?=[A-Za-z_-]{0,200}\d)[\w-]{8,})\1/g;
const CREDENTIAL_WORD = /\b(?:Bearer\s+(?=[\w.~+/=-]*\d)[\w.~+/=-]{8,}|ghp_[A-Za-z0-9]{10,})/g;
/** A header value written as a string, whatever holds it. */
const SCHEME_STRING = /(["'`])((?:token|bearer|basic|apikey|api-key|bot)[ \t]+[A-Za-z0-9._~+/=-]{12,500})\1/gi;
/** The same written inside a longer text: `-H "Authorization: Token …"`. */
const SCHEME_HEADER = /(authorization["']?\s{0,20}[:=]\s{0,20}["']?(?:token|bearer|basic|apikey|api-key|bot)[ \t]+)[A-Za-z0-9._~+/=-]{12,}/gi;
/** Under no secret-looking name, only what cannot be two words of a sentence ("Basic authentication"). */
const GENERATED = /\d|[a-z][A-Z]/;
/** What only opens a value written on the next lines: hiding it would hide where the value is. */
const OPENER = /^(?:\\|[|>][+-]?\d*|[([{]+)$/;
const URL_PASSWORD = /(\b[a-z][a-z0-9+.-]*:\/\/[^\s/:@"'`]*:)[^\s/"'`]+@/gi;

/** The written-out stand-in for a variable: \`getenv("X", "…")\` and \`process.env.X || "…"\`. */
const ENV_DEFAULT =
  /((?:(?:getenv|environ\.get|environ\.setdefault)\(\s*["']([\w.-]{1,100})["']\s*,\s*(?:default\s*=\s*)?|process\.env\.(\w{1,100})\s*(?:\|\||\?\?)\s*))(["'`])(?:\\.|(?!\4)[^\\])+\4/g;

/** `os.getenv("X") or "…"` and `os.environ["X"] or "…"`. */
const ENV_OR =
  /((?:(?:getenv|environ\.get)\(\s*["']([\w.-]{1,100})["'](?:\s*,[^()]{0,200})?\)|environ\[\s*["']([\w.-]{1,100})["']\s*\])\s*or\s+[rRbBuUfF]{0,2})(["'`])(?:\\.|(?!\4)[^\\])+\4/g;

/** `cfg.api_key or "…"`: the same stand-in behind a name of the program. */
const NAME_OR = /((?<![\w.])(?:[A-Za-z_]\w{0,60}\.){0,6}([A-Za-z_]\w{0,80})[ \t]+or[ \t]+[rRbBuUfF]{0,2})(["'])(?:\\.|(?!\3)[^\\])+\3/g;

/** `labelKey: "nav.title"`: what is named a key and holds dotted words is an identifier. */
const identifierKey = (name: string, inner: string) => /key$/i.test(name) && /^[A-Za-z]+(?:\.[A-Za-z]+)+$/.test(inner);
/** Written like an expression or a type, not like a value of a settings file. */
const CODE_VALUE = /[(){}[\];]|,$|^(?:number|string|boolean|unknown|any)\b/i;
/** The same for a password, whose value may hold any character. */
const CODE_PASSWORD = /[([]|[;,]$|^(?:number|string|boolean|unknown|any)\b/i;
/** `ENV NAME value` and `ARG NAME value` of a Dockerfile, written without "=". */
const DOCKER_SPACED = /^(\s*(?:ENV|ARG)\s+([\w.-]+)[ \t]+)(?!=)(.+)$/;
/** What follows a value written without quotes and is not part of it. */
const TRAILING = /\s+(?:#|\/\/).*$/;

/** `type SortKey = "name" | "date"` declares a type, it holds nothing. */
const TYPE_DECLARATION = /^\s*(?:export\s+)?type\s+\w+(?:<[^>]*>)?\s*=/;
/** A function is code: the texts of its body are not what the name holds. */
const FUNCTION = /^(?:async\s+)?(?:function\b|lambda\b|(?:\([^()]*\)(?:\s*:\s*[\w<>[\] |.]+)?|\w+)\s*=>)/;
/** The next attribute of a tag or word of a command line: the value has ended. */
const NEXT_ATTRIBUTE = /^\s+[A-Za-z_][\w-]*=(?!=)/;

/** `item.kind === "class"`, `typeof x === "string"`: the text names a sort of thing, not a value. */
const SORT_COMPARED = /(?:\btypeof\s+[\w.]+|\.(?:kind|type|status|mode|role))\s*[!=]==?\s*$/;

/** A name of a property: `{"token": …` keeps "token". */
const isProperty = (text: string, before: string, after: number) => /[{,]\s*$/.test(before) && /^\s*:(?!:)/.test(text.slice(after));

/**
 * Masks the string literals of the value starting at `from`, save those `keep` lets through. What
 * follows the value on the line is kept.
 */
function maskValue(text: string, from: number, keep: (inner: string, before?: string) => boolean): string {
  let out = text.slice(0, from);
  let depth = 0;
  let i = from;
  for (; i < text.length; i++) {
    const c = text[i] as string;
    if ((c === '"' || c === "'" || c === "`") && !isApostrophe(text, i)) {
      const end = stringEnd(text, i);
      const inner = text.slice(i + 1, end);
      // The name of an environment variable being read is not a secret.
      const isEnvName = /(?:getenv|environ\.get|environ\[|env\()\s*\(?\s*$/.test(out);
      const shown = isEnvName || inner === "" || (depth > 0 && isProperty(text, out, end + 1)) || keep(inner, out);
      out += shown ? text.slice(i, end + 1) : `${c}${HIDDEN}${end < text.length ? c : ""}`;
      i = end;
      if (depth === 0 && NEXT_ATTRIBUTE.test(text.slice(end + 1))) {
        i++;
        break;
      }
      continue;
    }
    // A regex literal is code: its quotes and brackets say nothing about the value.
    const regex = c === "/" ? regexEnd(text, i) : -1;
    if (regex >= 0) {
      out += text.slice(i, regex + 1);
      i = regex;
      continue;
    }
    if (c === "(" || c === "[" || c === "{") depth++;
    else if (c === ")" || c === "]" || c === "}") depth--;
    if (depth < 0 || (depth === 0 && (c === "," || c === ";"))) break;
    out += c;
    if (depth === 0 && c === "}" && NEXT_ATTRIBUTE.test(text.slice(i + 1))) {
      i++;
      break;
    }
  }
  return out + text.slice(i);
}

/** An unquoted long or numeric token after "=" (keyword arguments, shell). */
function maskBare(text: string, from: number): string {
  const bare = /^(?=[\w+/=.-]*\d)[A-Za-z0-9_+/=-]{6,}(?![\w.([])/.exec(text.slice(from));
  return bare ? text.slice(0, from) + HIDDEN + text.slice(from + bare[0].length) : text;
}

/**
 * A name written inside a string (`input("token: ")`, `"password=abc123"`): the value ends where that
 * string ends. A label that a text is then added to hands the value over outside the string.
 */
function maskInString(text: string, from: number, end: number, keep: (inner: string) => boolean): string {
  const inner = text.slice(from, end);
  if (inner.trim() === "") {
    const joined = /^["'`]\s*[+,]\s*/.exec(text.slice(end));
    return joined ? maskValue(text, end + joined[0].length, keep) : text;
  }
  return maskBare(text.slice(0, end), from) + text.slice(end);
}

/**
 * `careful` is for whole files shown as code: the same rule, without hiding what is evidently
 * ordinary code.
 */
export function maskSecrets(snippet: string, options: { careful?: boolean } = {}): string {
  // A line of a CRLF file: the patterns that end a line must see its end.
  if (snippet.endsWith("\r")) return `${maskSecrets(snippet.slice(0, -1), options)}\r`;
  const careful = options.careful === true;
  // Bounded: a hostile one-line file must not make the patterns take forever.
  const line = snippet.slice(0, 2000);
  const closed = afterClosing(line);
  if (!closed) return maskCode(line, careful);
  // `""", api_key="…")`: the delimiter closes a text, and the rules pair quotes from the start of what
  // they are given, so the two sides are read apart. The side before it is the end of the text, masked
  // like any line: a script or a settings file written inside a text holds secrets too. Then the whole
  // line is read as well, so that nothing it alone would hide gets through.
  // Looked for once: a hostile line must not nest the call.
  const delimiter = closed - (line[closed - 1] === "`" ? 1 : 3);
  const apart = maskCode(line.slice(0, delimiter), careful) + line.slice(delimiter, closed) + maskCode(line.slice(closed), careful);
  return maskCode(apart, careful);
}

/** The rules on a piece of one line, read as if it started in code. */
function maskCode(line: string, careful: boolean): string {
  let text = maskPasswordOption(maskTokens(maskCurlUser(maskFlags(maskUrlsIn(line)))))
    .replace(URL_PASSWORD, `$1${HIDDEN}@`)
    .replace(CREDENTIAL_STRING, (all, quote: string) => (careful && isTemplate(all.slice(1, -1)) ? all : `${quote}${HIDDEN}${quote}`))
    .replace(SCHEME_STRING, (all, quote: string, value: string) => (GENERATED.test(value.split(/[ \t]+/)[1]!) ? `${quote}${HIDDEN}${quote}` : all))
    .replace(SCHEME_HEADER, `$1${HIDDEN}`)
    .replace(CREDENTIAL_WORD, HIDDEN)
    .replace(ENV_DEFAULT, (all, before: string, python: string | undefined, js: string | undefined, quote: string) =>
      isSecretName(python ?? js ?? "") ? `${before}${quote}${HIDDEN}${quote}` : all,
    )
    .replace(ENV_OR, (all, before: string, call: string | undefined, item: string | undefined, quote: string) =>
      isSecretName(call ?? item ?? "") ? `${before}${quote}${HIDDEN}${quote}` : all,
    )
    .replace(NAME_OR, (all, before: string, name: string, quote: string) =>
      isSecretName(name) && !(careful && aboutSecret(name)) ? `${before}${quote}${HIDDEN}${quote}` : all,
    );
  text = maskSetters(text, careful);
  // Forms that could hide ordinary code on screen: only where the text leaves its file.
  if (!careful) text = maskForms(text);
  const docker = DOCKER_SPACED.exec(text);
  if (docker && isSecretName(docker[2]!) && !/^["'`$]/.test(docker[3]!) && !OPENER.test(docker[3]!.trim()) && !(careful && aboutSecret(docker[2]!))) {
    return `${docker[1]}${HIDDEN}${TRAILING.exec(docker[3]!)?.[0] ?? ""}`;
  }
  const plain = PLAIN_LINE.exec(text);
  if (plain && isSecretName(plain[1]!)) {
    const written = text.slice(plain[0].length).trimStart();
    const comment = TRAILING.exec(written)?.[0] ?? "";
    const rest = written.slice(0, written.length - comment.length);
    // Unquoted and not an expression: the whole value is the secret.
    const code =
      careful &&
      ((passwordName(plain[1]!) ? CODE_PASSWORD : CODE_VALUE).test(rest) ||
        plainKey(plain[1]!) ||
        aboutSecret(plain[1]!) ||
        REFERENCE.test(rest.trim()));
    if (rest && !OPENER.test(rest.trim()) && !code && !/^["'`]/.test(rest) && !/^[\w.]+\s*[([]/.test(rest) && !/^(?:str|bytes|int|bool|Optional|None|null|true|false)\b/i.test(rest)) {
      return `${plain[0]}${HIDDEN}${comment}`;
    }
  }
  ASSIGNMENT.lastIndex = 0;
  for (let match = ASSIGNMENT.exec(text); match; match = ASSIGNMENT.exec(text)) {
    const name = match[1]!;
    if (!isSecretName(name)) continue;
    let from = match.index + match[0].length;
    // A query value of an address is already dealt with; going on would blank the rest of the line.
    if (/[?&#]/.test(text.charAt(match.index - 1)) && /^(?:•••|[{$])/.test(text.slice(from))) continue;
    if (careful && (TYPE_DECLARATION.test(text) || FUNCTION.test(text.slice(from)))) continue;
    const keep = (inner: string, before = "") =>
      careful &&
      !SCHEME_VALUE.test(inner) &&
      (ordinary(name, inner) || aboutSecret(name) || identifierKey(name, inner) || isKeyOrPrompt(before) || SORT_COMPARED.test(before.slice(-120)));
    const after = match.index + name.length;
    const around = scanLine(text).strings.find((s) => s.start < match.index && match.index <= s.end);
    // A name that is the whole string is a key ("password": …); inside a longer string it is a text. A
    // string with no end on this line may as well be closing one from above: it encloses nothing.
    if (around && around.end < text.length && !(around.end === after && around.start === match.index - 1)) {
      text = maskInString(text, Math.min(from, around.end), around.end, keep);
    } else {
      // `password: str = "x"`: the value is after the annotation.
      const annotation = match[0].trimEnd().endsWith(":") ? /^[\w.[\] |]+=(?!=)\s*/.exec(text.slice(from)) : null;
      if (annotation) from += annotation[0].length;
      text = maskBare(maskValue(text, from, keep), from);
    }
    ASSIGNMENT.lastIndex = from;
  }
  return text;
}

/** The evidence snippet for one source line: trimmed, masked, at most 200 characters. */
export function snippetOf(line: string): string {
  const text = maskSecrets(line.trim());
  return text.length > 200 ? `${text.slice(0, 199)}…` : text;
}
