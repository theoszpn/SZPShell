// Every app shortcut, in one table. They use Ctrl+Shift (or an F key) and never Ctrl+Alt, which is
// AltGr on an AZERTY keyboard and types @ # { [ | \ ~ and others.
import { t } from "./i18n";

export interface Shortcut {
  id: ShortcutId;
  chord: string;
  labelKey: string;
}

export const SHORTCUT_IDS = [
  "new-terminal",
  "new-workspace",
  "close-pane",
  "split-right",
  "split-down",
  "maximize",
  "toggle-mode",
  "next-pane",
  "previous-pane",
  "next-workspace",
  "copy",
  "paste",
  "find",
  "previous-block",
  "next-block",
  "block-actions",
  "toggle-sidebar",
  "view-terminals",
  "view-claude",
  "view-projects",
  "panel-commands",
  "panel-folders",
  "claude-strip",
  "claude-details",
  "palette",
  "help",
] as const;

export type ShortcutId = (typeof SHORTCUT_IDS)[number];

const DEFAULT_CHORDS: Record<ShortcutId, string> = {
  "new-terminal": "Ctrl+Shift+T",
  "new-workspace": "Ctrl+Shift+N",
  "close-pane": "Ctrl+Shift+W",
  "split-right": "Ctrl+Shift+D",
  "split-down": "Ctrl+Shift+E",
  maximize: "Ctrl+Shift+Enter",
  "toggle-mode": "Ctrl+Shift+M",
  // Ctrl+Shift+arrows select words in the input box, so panes move with the page keys.
  "next-pane": "Ctrl+Shift+PageDown",
  "previous-pane": "Ctrl+Shift+PageUp",
  "next-workspace": "Ctrl+Shift+L",
  copy: "Ctrl+Shift+C",
  paste: "Ctrl+Shift+V",
  find: "Ctrl+Shift+F",
  "previous-block": "Ctrl+Shift+ArrowUp",
  "next-block": "Ctrl+Shift+ArrowDown",
  "block-actions": "Ctrl+Shift+U",
  "toggle-sidebar": "Ctrl+Shift+B",
  "view-terminals": "Ctrl+Shift+H",
  "view-claude": "Ctrl+Shift+A",
  "view-projects": "Ctrl+Shift+J",
  "panel-commands": "Ctrl+Shift+K",
  "panel-folders": "Ctrl+Shift+O",
  // Not Ctrl+Shift+I, which opens the developer tools.
  "claude-strip": "Ctrl+Shift+S",
  "claude-details": "Ctrl+Shift+G",
  palette: "Ctrl+Shift+P",
  help: "F1",
};

export const SHORTCUTS: Shortcut[] = SHORTCUT_IDS.map((id) => ({ id, chord: DEFAULT_CHORDS[id], labelKey: `shortcut.${id}` }));

/** The chords in force: the user's choices over the defaults. */
export function chordsOf(overrides: Record<string, string>): Record<ShortcutId, string> {
  const chords = { ...DEFAULT_CHORDS };
  for (const id of SHORTCUT_IDS) {
    const chosen = overrides[id];
    if (chosen && isValidChord(chosen)) chords[id] = chosen;
  }
  return chords;
}

/** A chord as the keys are called in the interface's language ("Ctrl+Maj+Flèche haut"). Stored chords stay as they are. */
export function chordText(chord: string): string {
  return chord
    .split("+")
    .map((key) => (/^([A-Z0-9]|F\d+)$/.test(key) ? key : t(`key.${key}`)))
    .join("+");
}

export function isValidChord(chord: string): boolean {
  if (/^F([1-9]|1[0-2])$/.test(chord)) return true;
  return /^Ctrl\+Shift\+([A-Z0-9]|F([1-9]|1[0-2])|Enter|PageUp|PageDown|Home|End|Arrow(Up|Down|Left|Right)|Space|Tab|Insert)$/.test(chord);
}

export interface KeyLike {
  key: string;
  ctrlKey: boolean;
  shiftKey: boolean;
  altKey: boolean;
  metaKey: boolean;
}

/** The chord a key press makes, or null when it cannot be an app shortcut. */
export function chordOf(event: KeyLike): string | null {
  if (event.altKey || event.metaKey) return null;
  let key = event.key === " " ? "Space" : event.key;
  if (key.length === 1) key = key.toUpperCase();
  const chord = event.ctrlKey && event.shiftKey ? `Ctrl+Shift+${key}` : event.ctrlKey || event.shiftKey ? null : key;
  return chord && isValidChord(chord) ? chord : null;
}

export function shortcutFor(event: KeyLike, overrides: Record<string, string>): ShortcutId | null {
  const chord = chordOf(event);
  if (!chord) return null;
  const chords = chordsOf(overrides);
  return SHORTCUT_IDS.find((id) => chords[id] === chord) ?? null;
}
