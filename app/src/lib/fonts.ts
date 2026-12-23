// The terminal's font list: the chosen one first, then what the computer is sure to have.
import { isMac } from "./os";

/** The stored default, made for Windows: on a Mac it gives way to the Mac's own fonts. */
const WINDOWS_DEFAULT = "Cascadia Mono";

export function fontStack(family: string): string {
  const chosen = family.replace(/["\\;]/g, "").trim();
  if (!isMac()) return `"${chosen}", "Cascadia Mono", Consolas, monospace`;
  const first = chosen && chosen !== WINDOWS_DEFAULT ? `"${chosen}", ` : "";
  return `${first}"SF Mono", Menlo, monospace`;
}
