// On a Mac, the app's Command keys are also the keys of text fields and pages: who gets one depends
// on where the keyboard is. Pure, so that it can be checked without a window.
import type { ShortcutId } from "../shortcuts";

export interface KeyTarget {
  /** A text field of the app, not the one xterm reads a terminal's keys from. */
  field: boolean;
  /** That field holds text. */
  filled: boolean;
  /** Text of the page is selected. */
  selection: boolean;
}

/** True when the key is better left to the field or the page than taken as an app shortcut. */
export function leftToBrowser(mac: boolean, id: ShortcutId, target: KeyTarget): boolean {
  if (!mac) return false;
  if (id === "copy") return target.field || target.selection;
  if (id === "paste") return target.field;
  // Command+Up and Down go to the start and the end of a text being written.
  return (id === "previous-block" || id === "next-block") && target.field && target.filled;
}

/** What a shortcut can do to a terminal that has no pane: a Claude session's own, on a Mac. */
export const ON_SESSION_TERMINAL: ReadonlySet<ShortcutId> = new Set<ShortcutId>(["copy", "paste", "find"]);
