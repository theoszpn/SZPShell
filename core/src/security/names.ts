// Which names say that what they hold is a secret (SPEC section 4). One rule for snippets, URLs, flags and values.

/** Matched against whole parts of a name only: not "monkey", "keyword", "author" or "passenger". */
const WHOLE_PART = /^(?:key|keys|pass|passphrase|pwd|auth|authorization|private|bearer|signature|sig)$/i;
/**
 * Also the end of a part: "PGPASSWORD" and "AUTHTOKEN" are written without a separator. These words
 * are long enough that an ordinary word does not end in them ("tokenizer" ends in none).
 */
const PART_END = /(?:password|passwd|secrets?|tokens?|credentials?|webhooks?|(?:api|secret|access|private|auth|signing|ssh|app|master|encryption)keys?)\d*$/i;
export const NAME_PARTS = /[_.-]+|(?<=[a-z0-9])(?=[A-Z])|(?<=[A-Z])(?=[A-Z][a-z])/;
/** As the last part, says the name holds where or what something is called, not the secret itself. */
const ABOUT = /^(?:url|uri|endpoint|host|path|dir|file|name)$/i;
/** A webhook address is itself the credential. */
const ADDRESS = /^(?:url|uri|endpoint)$/i;

export function isSecretName(name: string): boolean {
  const parts = name.split(NAME_PARTS).filter(Boolean);
  const last = parts.at(-1) ?? "";
  if (ABOUT.test(last)) return ADDRESS.test(last) && parts.some((part) => /webhooks?$/i.test(part));
  return parts.some((part) => WHOLE_PART.test(part) || PART_END.test(part));
}
