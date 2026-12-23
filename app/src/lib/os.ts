// Which computer the interface runs on. Set once from AppInfo, before anything is drawn.
import type { AppInfo } from "@szpshell/core/api";
import { familyOf } from "@szpshell/core/shell/paths";
import type { ShellFamily, TerminalKind } from "@szpshell/core/types";

export type Os = AppInfo["os"];

let current: Os = "windows";

export function setOs(os: Os): void {
  current = os;
  // Styles read it: room for the Mac window buttons, the Mac fonts.
  if (typeof document !== "undefined") document.documentElement.dataset["os"] = os;
}

export const currentOs = (): Os => current;
export const isMac = (): boolean => current === "macos";

/** The modifier of the app's own keys: Command on a Mac, where Control belongs to the shell. */
export const primaryKey = (event: { ctrlKey: boolean; metaKey: boolean }): boolean => (current === "macos" ? event.metaKey : event.ctrlKey);

/** The syntax a terminal speaks, with the computer's own shell for what is not a shell: there is always something to list. */
export const commandFamily = (kind: TerminalKind | undefined): ShellFamily => (kind ? familyOf(kind) : null) ?? (current === "macos" ? "bash" : "powershell");
