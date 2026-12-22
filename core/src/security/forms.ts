// Ways of writing a secret that only the strict rule looks for (snippets, copies, exports): each could
// hide ordinary code in the code view. Every rule looks at one line. No Node imports.
import { isSecretName } from "./names";
import { HIDDEN } from "./url";

/** `before`, then a written-out text or the beginning of one whose line ends first. */
const value = (before: string) => new RegExp(`(?<before>${before})(?<quote>["'\`])(?<inner>(?:\\\\.|(?!\\k<quote>)[^\\\\])+)`, "g");

/** PHP, Ruby and Perl: `'password' => 'x'`, `:password => 'x'`. A bare name before "=>" is an arrow function. */
const ROCKET = value(String.raw`(?:(?<q>["'])(?<name>[\w.-]{1,100})\k<q>|:(?<symbol>[A-Za-z_]\w{0,80}))\]?\s{0,20}=>\s{0,20}`);
/** A fallback or a constant as the second argument: `define('DB_PASSWORD', 'x')`, `.get("password", "x")`. */
const SECOND = value(String.raw`\b(?:define|get|getenv|pop|config|env)\(\s{0,20}(?<q>["'])(?<name>[\w.-]{1,100})\k<q>\s{0,20},\s{0,20}(?:default\s{0,5}=\s{0,5})?`);
/** Go: `var password string = "x"`. */
const GO_VAR = value(String.raw`\b(?:var|const)[ \t]{1,20}(?<name>[A-Za-z_]\w{0,80})[ \t]{1,20}[*\w.[\]]{1,60}[ \t]{0,20}=[ \t]{0,20}`);
/** TypeScript: `password?: string = "x"`. */
const OPTIONAL = value(String.raw`(?<![\w.-])(?<name>[A-Za-z_]\w{0,80})[?!][ \t]{0,20}:[ \t]{0,20}(?:[\w.[\] |<>]{1,80}=(?![=>])[ \t]{0,20})?`);
/** `getpass("…") or "x"`: what stands in for a password that is asked for. */
const ASKED = value(String.raw`\bgetpass\([^()]{0,200}\)\s{0,20}(?:or\b|\|\||\?\?)\s{0,20}`);
/** .NET and the like: `<add key="ApiKey" value="x"/>`, `name="password" … value="x"`. */
const PAIR = value(
  String.raw`\b(?:key|name)[ \t]{0,20}=[ \t]{0,20}(?<q>["'])(?<name>[\w.:-]{1,100})\k<q>(?:[ \t]{1,20}[\w.:-]{1,40}=(?:"[^"<>]{0,100}"|'[^'<>]{0,100}')){0,5}?[ \t]{1,20}value[ \t]{0,20}=[ \t]{0,20}`,
);
/** `<password>x</password>`; a `{…}` inside is filled in by the program. */
const ELEMENT = /<([A-Za-z_][\w.:-]{0,100})(\s[^<>]{0,200})?>([^<>{}]{1,500})<\/\1\s{0,10}>/g;

export function maskForms(text: string): string {
  let out = text;
  for (const pattern of [ROCKET, SECOND, GO_VAR, OPTIONAL, ASKED, PAIR]) {
    out = out.replace(pattern, (all, ...rest: unknown[]) => {
      const groups = rest.at(-1) as Record<string, string | undefined>;
      const name = groups["name"] ?? groups["symbol"];
      // Only `getpass` needs no name: it says itself what it reads.
      // `Jwt:Secret` names a setting by its path: the last part says what it holds.
      if (name !== undefined && !isSecretName(name.slice(name.lastIndexOf(":") + 1))) return all;
      return groups["inner"] === HIDDEN ? all : `${groups["before"]}${groups["quote"]}${HIDDEN}`;
    });
  }
  return out.replace(ELEMENT, (all, tag: string, attributes: string | undefined, content: string) =>
    isSecretName(tag.slice(tag.lastIndexOf(":") + 1)) && content.trim() && content !== HIDDEN
      ? `<${tag}${attributes ?? ""}>${HIDDEN}</${tag}>`
      : all,
  );
}
