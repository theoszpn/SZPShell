// Secrets handed to a call or a command without "=": `set("password", …)` and the "-p" of a few
// programs. No Node imports.
import { aboutSecret, isTemplate, ordinary, plainKey, REFERENCE } from "./careful";
import { isSecretName } from "./names";
import { HIDDEN } from "./url";

const SETTER = /\b((?:set|setItem|setdefault)\(\s*(["'])([\w.-]{1,100})\2\s*,\s*)(["'`])((?:\\.|(?!\4)[^\\])+)\4/g;

export function maskSetters(text: string, careful: boolean): string {
  return text.replace(SETTER, (all, before: string, _q: string, name: string, quote: string, value: string) => {
    if (!isSecretName(name) || value === HIDDEN) return all;
    if (careful && (aboutSecret(name) || REFERENCE.test(value) || isTemplate(value) || (plainKey(name) && ordinary(name, value)))) return all;
    return `${before}${quote}${HIDDEN}${quote}`;
  });
}

const COMMAND = /(?<![\w-])(mysql(?:dump|admin|import)?|mariadb(?:-dump)?|sshpass|docker(?:["'],\s*["']|[ \t]+)login)(?![\w-])/;
const OPTION = /(?<![\w-])(-p)(\\?["'],\s*(?=\\?["'])|[ \t]*)(?:(\\?["'])(.*?)(\3|$)|([^\s"'`,;|&<>()\]\\]+))/;

export function maskPasswordOption(text: string): string {
  const command = COMMAND.exec(text);
  if (!command) return text;
  const at = command.index + command[0].length;
  // Only mysql and its kin take "-p" alone to mean "ask me": their password is attached.
  const attached = /^m/.test(command[1]!);
  const rest = text.slice(at).replace(OPTION, (all, flag: string, gap: string, quote: string | undefined, quoted: string | undefined, close: string | undefined, bare: string | undefined, offset: number, after: string) => {
    const value = quoted ?? bare ?? "";
    // A "-p" of the next command of the line is another program's.
    if (/[|;]|&&/.test(after.slice(0, offset))) return all;
    if (value === "" || value.startsWith("-") || REFERENCE.test(value) || value === HIDDEN) return all;
    if (attached && (gap !== "" || /^[,\s)\]]/.test(value))) return all;
    return `${flag}${gap}${quote ?? ""}${HIDDEN}${close ?? ""}`;
  });
  return text.slice(0, at) + rest;
}
