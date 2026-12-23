// Parses the payload of the integration marks (docs/PROOFS.md (b)). Terminal output is hostile:
// a mark counts only when it carries this terminal's random value.
import type { Mark } from "../types";

export type ParsedMark = { kind: "mark"; mark: Mark } | { kind: "forged" } | { kind: "other" };

/** Longer payloads are not marks: the longest one is a command line. */
export const MAX_MARK_PAYLOAD = 1_000_000;

const OTHER: ParsedMark = { kind: "other" };
const FORGED: ParsedMark = { kind: "forged" };

/** Base64 of UTF-8 text, or null when it is not base64. */
function fromBase64(value: string): string | null {
  if (value.length % 4 !== 0 || !/^[A-Za-z0-9+/]*={0,2}$/.test(value)) return null;
  const binary = atob(value);
  const bytes = new Uint8Array(binary.length);
  for (let i = 0; i < binary.length; i++) bytes[i] = binary.charCodeAt(i);
  return new TextDecoder().decode(bytes);
}

/**
 * Text fields describe their own encoding: `b64:` (PowerShell), `esc:` (bash, with `\n` and `\\`),
 * anything else is raw (cmd's `$P`, bash folders).
 */
export function decodeText(value: string): string | null {
  if (value.startsWith("b64:")) return fromBase64(value.slice(4));
  if (value.startsWith("esc:")) return value.slice(4).replace(/\\([\\n])/g, (_all, c: string) => (c === "n" ? "\n" : "\\"));
  return value;
}

function exitCode(value: string): number | null {
  return /^-?\d{1,11}$/.test(value) ? Number(value) : null;
}

function parsePrompt(body: string, nonce: string): ParsedMark {
  const parts = body.split(";");
  const letter = parts[0];
  if (letter !== "A" && letter !== "B" && letter !== "C" && letter !== "D") return OTHER;
  // Other tools print OSC 133 too: theirs are not forgeries of ours unless they claim a value.
  if (parts.length < 2 || parts[parts.length - 1] !== `szp=${nonce}`) return FORGED;
  if (letter === "A") return { kind: "mark", mark: { type: "prompt-start" } };
  if (letter === "B") return { kind: "mark", mark: { type: "prompt-end" } };
  // "late": bash 3.2 tells of a command it could only see once it had run.
  if (letter === "C") return { kind: "mark", mark: parts[1] === "late" ? { type: "output-start", late: true } : { type: "output-start" } };
  return { kind: "mark", mark: { type: "command-end", exitCode: exitCode(parts.length > 2 ? (parts[1] ?? "") : "") } };
}

function parseOwn(body: string, nonce: string): ParsedMark {
  const first = body.indexOf(";");
  if (first < 0 || body.slice(0, first) !== nonce) return FORGED;
  const second = body.indexOf(";", first + 1);
  const letter = second < 0 ? body.slice(first + 1) : body.slice(first + 1, second);
  const data = second < 0 ? "" : body.slice(second + 1);
  if (letter === "F") return data ? { kind: "mark", mark: { type: "capability", name: data.slice(0, 40) } } : OTHER;
  const text = decodeText(data);
  if (text === null) return OTHER;
  if (letter === "W") return text ? { kind: "mark", mark: { type: "cwd", path: text } } : OTHER;
  if (letter === "E") return { kind: "mark", mark: { type: "command-text", text } };
  return OTHER;
}

/** `code` is the OSC number ("133" or "7717"), `body` what follows the first ";". */
export function parseOsc(code: string, body: string, nonce: string): ParsedMark {
  if (code !== "133" && code !== "7717") return OTHER;
  if (body.length > MAX_MARK_PAYLOAD) return OTHER;
  // Without a value of our own, nothing can be trusted.
  if (!nonce) return FORGED;
  return code === "133" ? parsePrompt(body, nonce) : parseOwn(body, nonce);
}

/** A whole OSC payload, `133;A;szp=…`. */
export function parseMark(payload: string, nonce: string): ParsedMark {
  const cut = payload.indexOf(";");
  return cut < 0 ? OTHER : parseOsc(payload.slice(0, cut), payload.slice(cut + 1), nonce);
}
