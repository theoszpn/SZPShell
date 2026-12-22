// What the careful rule (the code view) leaves readable under a secret-looking name, because it is
// evidently no secret. Nothing here is used by snippets or copies. No Node imports.
import { NAME_PARTS } from "./names";

/** A value that is a scheme and an opaque credential: a header value, whatever holds it. */
export const SCHEME_VALUE = /^(?:token|bearer|basic|apikey|api-key|bot)[ \t]+[A-Za-z0-9._~+/=-]{12,}$/i;

/** The name of a variable, filled in where the text is used. A default inside one is not a name. */
export const REFERENCE =
  /^(?:\$[A-Za-z_]\w*|\$\{[A-Za-z_]\w*\}|\$?\{\{\s*[\w.-]+\s*\}\}|%\w+%|!(?:secret|vault|env_var)[ \t]+[\w./-]+)$/i;

/** What a text is turned into bytes with: `.encode("utf-8")`. */
const ENCODING = /^(?:utf-?(?:8|16|32)(?:-sig)?|ascii|latin-?1|base64|hex)$/i;
const INTERPOLATION = /\$?\{[^{}]*\}/g;
const FIXED_WORDS = /^(?:(?:token|bearer|basic|apikey|api-key|bot|key)(?![A-Za-z])|[\s:=_/.,@-])*$/i;
/** `f"Bearer {token}"`: nothing is written out but the words around what is filled in. */
export const isTemplate = (inner: string): boolean => {
  const fixed = inner.replace(INTERPOLATION, "");
  return fixed !== inner && FIXED_WORDS.test(fixed);
};

/** The name ends in a word for a password: what it is given is one, however it looks. */
export const passwordName = (name: string) => /(?:password|passwd|passphrase|pwd)\d*$/i.test(name);
export const plainKey = (name: string) => /(?:^|\.)keys?$/i.test(name);

/** As the last part of a name: it says something about a secret. */
const ABOUT_SUFFIX = /^(?:env|var|name|header|type|ttl|method|backend|columns?|field|param|prefix|file|path|url|count)$/;
/** Settings and vocabulary entries whose "key" or "token" is no credential. */
const SETTINGS = new Set(
  "primary_key foreign_key sort_key partition_key s3_key cache_key storage_key eos_token pad_token bos_token unk_token sep_token cls_token mask_token max_tokens".split(" "),
);

export function aboutSecret(name: string): boolean {
  const parts = name.split(NAME_PARTS).filter(Boolean).map((part) => part.toLowerCase());
  // A webhook address is itself the credential.
  if (parts.some((part) => /^webhooks?$/.test(part))) return false;
  return (parts.length > 1 && ABOUT_SUFFIX.test(parts.at(-1)!)) || SETTINGS.has(parts.slice(-2).join("_"));
}

/** What stands before a string that says which entry is meant, or what is asked of the user. */
const SUBSCRIPT = /[\w)\]]\[\s*$/;
const KEY_ARGUMENT = /\.(?:get|getItem|removeItem|pop|setdefault|has)\(\s*$/;
const PROMPT = /(?:^|[^\w])(?:getpass|input|prompt)\(\s*$/;

export const isKeyOrPrompt = (before: string): boolean => {
  const near = before.slice(-60);
  return SUBSCRIPT.test(near) || KEY_ARGUMENT.test(near) || PROMPT.test(near);
};

/**
 * A written-out text that is evidently not a credential: a sentence, a template that is filled in, a
 * reference, a very short word, or what a plain "key" (of a mapping, of a sort) holds unless it looks
 * generated.
 */
export const ordinary = (name: string, inner: string): boolean =>
  !SCHEME_VALUE.test(inner) &&
  (inner.length < 4 ||
    REFERENCE.test(inner) ||
    ENCODING.test(inner) ||
    isTemplate(inner) ||
    // A password may be a phrase or hold braces; other secret-looking names mostly hold such a text as a message.
    (!passwordName(name) && /\s|\{[^{}]*\}/.test(inner)) ||
    /^(?:\{[^{}]*\}|\$\{[^{}]*\})+$/.test(inner) ||
    (plainKey(name) && !(inner.length >= 8 && /\d/.test(inner) && /[A-Za-z]/.test(inner))));
