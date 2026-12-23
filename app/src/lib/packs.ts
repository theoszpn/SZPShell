// Which pack commands make sense here. The shell family already hides what has no text for the shell;
// this hides what is written for that family but is about another computer.
import { PACKS } from "@szpshell/core/commands/index";
import type { Pack, SavedCommand, TerminalKind } from "@szpshell/core/types";
import { isMac } from "./os";

/** Bash texts made for Windows (WSL's Explorer, Git Bash's activation). */
const WINDOWS_ONLY = new Set(["files-folders.explorer", "python.venv-activate-gitbash"]);
const WINDOWS_PACK = "windows-fixes";
const MAC_PACK = "macos";

/** Written for a Mac: listed nowhere else. */
export const forAnotherComputer = (command: SavedCommand): boolean => !isMac() && command.source === `pack:${MAC_PACK}`;

export const visiblePacks = (): readonly Pack[] => PACKS.filter((pack) => pack.id !== (isMac() ? WINDOWS_PACK : MAC_PACK));

export function appliesHere(command: SavedCommand, kind: TerminalKind | undefined): boolean {
  if (!isMac()) return !forAnotherComputer(command);
  // Over SSH the other machine is rarely a Mac.
  if (kind === "ssh" && command.source === `pack:${MAC_PACK}`) return false;
  if (command.source === `pack:${WINDOWS_PACK}` || WINDOWS_ONLY.has(command.id)) return false;
  // The Raspberry Pi pack's Linux commands are for the Pi: only over SSH.
  return command.source !== "pack:raspberry-pi" || command.text.all !== undefined || kind === "ssh";
}
