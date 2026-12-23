// The command packs and the few questions the app asks about them. Nothing here runs a command.
import type { Pack, SavedCommand, ShellFamily, TerminalKind } from "../types";
import { claudeCodePack } from "./packs/claude-code";
import { esp32ArduinoPack } from "./packs/esp32-arduino";
import { filesFoldersPack } from "./packs/files-folders";
import { gitPack } from "./packs/git";
import { macosPack } from "./packs/macos";
import { npmNodePack } from "./packs/npm-node";
import { pythonPack } from "./packs/python";
import { raspberryPiPack } from "./packs/raspberry-pi";
import { windowsFixesPack } from "./packs/windows-fixes";

export { findParts, nextPart, type Part } from "./parts";
export { searchCommands } from "./search";

export const PACKS: readonly Pack[] = [gitPack, pythonPack, claudeCodePack, raspberryPiPack, esp32ArduinoPack, npmNodePack, windowsFixesPack, filesFoldersPack, macosPack];

/** Every pack command, in pack order. */
export function allPackCommands(): SavedCommand[] {
  return PACKS.flatMap((pack) => pack.commands);
}

/** The line to use in a shell: its own text, else the common one, else null (not available there). */
export function textFor(command: { text: SavedCommand["text"] }, family: ShellFamily): string | null {
  return command.text[family] ?? command.text.all ?? null;
}

/**
 * Which syntax a kind of terminal speaks. A `claude` or `serial` terminal is not a shell: they get
 * `powershell`, the default shell of the computer, so that the panel still lists something sensible.
 * Whoever inserts into such a pane decides whether a shell command makes sense there.
 */
export function familyOf(kind: TerminalKind): ShellFamily {
  switch (kind) {
    case "cmd":
      return "cmd";
    case "gitbash":
    case "wsl":
    case "zsh":
    case "bash":
    case "ssh":
      return "bash";
    default:
      return "powershell";
  }
}
