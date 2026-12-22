// Credentials known by their own shape, whatever holds them. Each pattern follows the real format
// (prefix, length, characters), so that hashes, ids and ordinary words stay. No Node imports.
import { HIDDEN } from "./url";

/** Their prefix holds "_", "-" or ".", which plain base64 cannot: they may follow "/" or "+". */
const MARKED = [
  "github_pat_[A-Za-z0-9_]{22,}",
  "gh[pousr]_[A-Za-z0-9]{20,}",
  "xox[abposr]-(?=[A-Za-z0-9-]*\\d)[A-Za-z0-9-]{10,}",
  "hf_[A-Za-z0-9]{30,}",
  // A digit and a long unbroken run: "sk-learn-based-classifier" has neither.
  "sk-(?=[A-Za-z_-]{0,200}\\d)(?=(?:[A-Za-z0-9]{0,200}[_-]){0,20}?[A-Za-z0-9]{12})[A-Za-z0-9_-]{16,}",
  "glpat-[A-Za-z0-9_-]{20,}",
  "[sr]k_live_[A-Za-z0-9]{24,}",
  "npm_[A-Za-z0-9]{36}(?![A-Za-z0-9])",
  "SG\\.[A-Za-z0-9_-]{22}\\.[A-Za-z0-9_-]{43}(?![A-Za-z0-9_-])",
  "eyJ[A-Za-z0-9_-]{8,}\\.[A-Za-z0-9_-]{8,}\\.[A-Za-z0-9_-]{8,}",
];
/** Letters and digits only: after "/" or "+" they may be a piece of a base64 blob. */
const PLAIN = ["AIza[A-Za-z0-9_-]{35}(?![A-Za-z0-9_-])", "(?:AKIA|ASIA)[0-9A-Z]{16}(?![0-9A-Za-z])"];

/** Not in the middle of a longer word; a plain shape after "/" or "+" must not go on like base64. */
const SHAPES = new RegExp(
  `(?<![A-Za-z0-9_-])(?:${MARKED.join("|")})` +
    `|(?<![A-Za-z0-9_+/-])(?:${PLAIN.join("|")})` +
    `|(?<=[+/])(?:${PLAIN.join("|")})(?![+/=])`,
  "g",
);

/** A key written inside one line: from its header to its footer, or to the end of its string. */
const INLINE_KEY =
  /(-----BEGIN [A-Z ]{0,30}PRIVATE KEY(?: BLOCK)?-----)(?=(?:\\[rn]|\s)*[A-Za-z0-9+/=]{16})(?:(?!-----END)[^"'`])*/g;

export const maskTokens = (text: string): string => text.replace(INLINE_KEY, `$1${HIDDEN}`).replace(SHAPES, HIDDEN);
