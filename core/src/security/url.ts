// URLs carry secrets in their user-info, query and path. Node ids and labels are shown everywhere
// (graph, search, exports), so what is secret in an address is removed before it becomes one.
import { isSecretName } from "./names";

export const HIDDEN = "•••";

const SCHEME = /^[a-z][a-z0-9+.-]*:\/\//i;
const PARTS = /^((?:[a-z][a-z0-9+.-]*:)?\/\/)([^/?#]*)([^?#]*)(.*)$/i;
/**
 * With a password, everything up to its "@" (a badly escaped password may hold "/", "?", "#" or "@");
 * a port is told apart by being digits only. Without one, up to the last "@" of the host part.
 */
const USERINFO = /^((?:[a-z][a-z0-9+.-]*:)?\/\/)(?:[^/?#@:]*:(?!\d*(?:[/?#]|$))[^@]*@(?:[^/]*@)?|[^/?#]*@)/i;
/** A name standing for a value (`{TOKEN}`, `${X}`, `$X`) is not the value. */
const REFERENCE = /^(?:\$\w+|\$?\{[^:]*\}?\}?|•••)$/;
const KNOWN_PREFIX = /^(?:(?:ghp_|gho_|github_pat_).|(?:sk-|xox[abp]-|AKIA)[\w-]{8})/;
const LONG_RUN = /^[A-Za-z0-9+=_-]{32,}$/;
/** A readable slug: short words and short numbers, which no generated token looks like. */
const SLUG_WORD = /^(?:[a-z]{0,15}|[A-Z][a-z]{0,14}|[A-Z]{1,15}|\d{1,4})$/;

export const stripUserinfo = (url: string): string => url.replace(USERINFO, "$1");

function looksLikeCredential(segment: string): boolean {
  if (KNOWN_PREFIX.test(segment)) return true;
  if (!LONG_RUN.test(segment)) return false;
  return !(/[-_]/.test(segment) && segment.split(/[-_]/).every((word) => SLUG_WORD.test(word)));
}

/** Everything after `marker` is the secret of a webhook address. */
function cutAfter(segments: string[], markers: readonly string[]): string[] {
  const at = segments.findIndex((s) => markers.includes(s));
  if (at < 0) return segments;
  const rest = segments.slice(at + 1).filter(Boolean);
  return rest.every((s) => REFERENCE.test(s)) ? segments : [...segments.slice(0, at + 1), HIDDEN];
}

function maskPath(host: string, path: string): string {
  const name = host.replace(/^.*@/, "").replace(/:\d*$/, "").toLowerCase();
  let segments = path.split("/");
  if (name === "api.telegram.org") {
    segments = segments.map((s) => (s.startsWith("bot") && s.length > 3 && !REFERENCE.test(s.slice(3)) ? `bot${HIDDEN}` : s));
  }
  if (name === "hooks.slack.com") segments = cutAfter(segments, ["services", "workflows", "triggers"]);
  if (/(^|\.)discord(app)?\.com$/.test(name)) segments = cutAfter(segments, ["webhooks"]);
  return segments.map((s) => (looksLikeCredential(s) ? HIDDEN : s)).join("/");
}

/** Masks the credential-shaped parts of the path of an address; anything else is returned as it is. */
export function maskUrl(url: string): string {
  const match = PARTS.exec(url);
  if (!match) return url;
  const [, start = "", host = "", path = "", tail = ""] = match;
  return `${start}${host}${maskPath(host, path)}${tail}`;
}

/** A whole address held by a secret-looking name keeps only where it goes. */
function hideWhole(url: string): string {
  const bare = stripUserinfo(url).replace(/[?#].*$/, "");
  const masked = maskUrl(bare);
  if (masked !== bare) return masked;
  const [, start = "", host = "", path = ""] = PARTS.exec(bare) ?? [];
  return path.length > 1 ? `${start}${host}/${HIDDEN}` : bare;
}

/** Replaces in an address the texts that came from secret-looking names. */
export function hideSecrets(url: string, secrets: readonly string[] = []): string {
  let out = url;
  for (const raw of [...secrets].sort((a, b) => b.length - a.length)) {
    const secret = raw.replace(/^\/+|\/+$/g, "");
    if (!secret) continue;
    if (SCHEME.test(secret)) {
      out = out.split(secret).join(hideWhole(secret));
      continue;
    }
    const scheme = SCHEME.exec(out)?.[0] ?? "";
    const rest = out.slice(scheme.length);
    // A very short text is only replaced as a whole part, or it would eat letters of the host.
    out = scheme + (secret.length >= 4 ? rest.split(secret).join(HIDDEN) : rest.split("/").map((p) => (p === secret ? HIDDEN : p)).join("/"));
  }
  return out;
}

const URL_IN_TEXT = /(?:\b[a-z][a-z0-9+.-]{0,30}:)?\/\/(?=[\w{$[])[^\s"'`<>\\]+/gi;
const QUERY_VALUE = /([?&#])([\w.-]{1,100})=([^&#\s"'`<>\\]+)/g;
/** A long user name without a password is how tokens are written into clone addresses. */
const BARE_USERINFO = /(\/\/)(?![{$])[^/?#@:]{12,}@/;

/** The same rules for addresses written inside a line of source. */
export function maskUrlsIn(text: string): string {
  return text
    .replace(URL_IN_TEXT, (found) => {
      const end = /[),.;\]]*$/.exec(found)?.[0] ?? "";
      return maskUrl(found.slice(0, found.length - end.length).replace(BARE_USERINFO, `$1${HIDDEN}@`)) + end;
    })
    .replace(QUERY_VALUE, (all, mark: string, name: string, value: string) =>
      isSecretName(name) && !/^[{$]/.test(value) ? `${mark}${name}=${HIDDEN}` : all,
    );
}
