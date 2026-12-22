// Command line flags that hand over a secret: `--token X`, `--password=X`, `["--api-key", "X"]`.
import { isSecretName } from "./names";
import { HIDDEN } from "./url";

/** The flag, what separates it from its value, then a quoted or a bare value. */
const FLAG = /(?<![\w-])--([A-Za-z][\w-]{0,80})(=|\\?["'],\s*(?=\\?["'])|[ \t]+)(?:(\\?["'])(.*?)(\3|$)|([^\s"'`,;|&<>()\]\\]+))/g;
/** `$X`, `${X}`, `${{ secrets.X }}`, `$(cmd)`: names of values, not values. */
const REFERENCE = /^(?:\$[\w{(]|\{\{?[\w ]|%\w+%|•••)/;

export function maskFlags(text: string): string {
  return text.replace(FLAG, (all, name: string, gap: string, quote: string | undefined, quoted: string | undefined, close: string | undefined, bare: string | undefined) => {
    const value = quoted ?? bare ?? "";
    // "--no-auth run" and "--password-stdin file" take no secret.
    if (!isSecretName(name) || /^no-|-stdin$/i.test(name)) return all;
    if (value === "" || REFERENCE.test(value) || value.startsWith("-")) return all;
    return `--${name}${gap}${quote ?? ""}${HIDDEN}${close ?? ""}`;
  });
}

/** `-u user:password` and `--user`, also bundled ("-su"), attached, or as items of an array. */
const CURL_USER = /(?<![\w-])(--user(?![\w-])|-[A-Za-z]{0,6}u)(=|\\?["'],\s*(?=\\?["'])|[ \t]*)(?:(\\?["'])(.*?)(\3|$)|([^\s"'`,;|&<>()\]\\]+))/g;
/** Every side of the pair is the name of a value. */
const REFERENCES = /^(?:\$\w+|\$\{[^}]*\}|%\w+%|•••)(?::(?:\$\w+|\$\{[^}]*\}|%\w+%|•••)?)?$/;

/** Only after the word "curl": elsewhere "-u" means other things. */
export function maskCurlUser(text: string): string {
  const at = text.search(/(?<![\w-])curl(?![\w-])/);
  if (at < 0) return text;
  const rest = text.slice(at).replace(CURL_USER, (all, flag: string, gap: string, quote: string | undefined, quoted: string | undefined, close: string | undefined, bare: string | undefined) => {
    const value = quoted ?? bare ?? "";
    // Attached ("-uuser:pw") only counts as a pair, or any word ending in "u" would.
    if (value === "" || value.startsWith("-") || REFERENCES.test(value) || (gap === "" && !quote && !value.includes(":"))) return all;
    return `${flag}${gap}${quote ?? ""}${HIDDEN}${close ?? ""}`;
  });
  return text.slice(0, at) + rest;
}
