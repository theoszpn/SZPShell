// Says whether a command line seems to carry a secret, so that it is not kept in the history.
// The rule is the shared masking (core/src/security); a line it would change carries one.
import { maskSecrets } from "../security/mask";

/** Ways of the Windows shells that rules made for source code do not know. */
const SHELL_FORMS: readonly RegExp[] = [/ConvertTo-SecureString\s+(?:-String\s+)?["'][^"'$]/i, /\bnet\s+use\b.*\/user:\S+|\bcmdkey\b.*\/pass/i];

export function looksSecret(line: string): boolean {
  const text = line.slice(0, 20_000);
  return SHELL_FORMS.some((rule) => rule.test(text)) || text.split("\n").some((part) => maskSecrets(part) !== part);
}
