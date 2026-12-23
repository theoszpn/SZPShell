// Every app shortcut, in one table. They use Ctrl+Shift (or an F key) and never Ctrl+Alt, which is
// AltGr on an AZERTY keyboard and types @ # { [ | \ ~ and others.
// Chords are stored as "Ctrl+Shift+T" on every computer. On a Mac "Ctrl" stands for Command, with or
// without Shift: the real Control key is never taken, it belongs to the shell.
import { t } from "./i18n";
import { isMac } from "./lib/os";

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

/** What only a Mac has a key for: Command+K and Command+comma are expected there. */
export const MAC_SHORTCUT_IDS = ["clear", "settings"] as const;

export type ShortcutId = (typeof SHORTCUT_IDS)[number] | (typeof MAC_SHORTCUT_IDS)[number];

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
  clear: "",
  settings: "",
};

/** Where a Mac does otherwise than Windows. "Ctrl" is Command. */
const MAC_CHORDS: Partial<Record<ShortcutId, string>> = {
  "new-terminal": "Ctrl+T",
  "new-workspace": "Ctrl+N",
  "close-pane": "Ctrl+W",
  "split-right": "Ctrl+D",
  "split-down": "Ctrl+Shift+D",
  "next-pane": "Ctrl+]",
  "previous-pane": "Ctrl+[",
  "next-workspace": "Ctrl+Shift+]",
  copy: "Ctrl+C",
  paste: "Ctrl+V",
  find: "Ctrl+F",
  "previous-block": "Ctrl+ArrowUp",
  "next-block": "Ctrl+ArrowDown",
  "toggle-sidebar": "Ctrl+B",
  clear: "Ctrl+K",
  settings: "Ctrl+,",
};

/** macOS or text fields keep these. */
const MAC_RESERVED = new Set(["Ctrl+Q", "Ctrl+Shift+Q", "Ctrl+H", "Ctrl+M", "Ctrl+A", "Ctrl+X", "Ctrl+Z", "Ctrl+Shift+Z", "Ctrl+Space", "Ctrl+Tab", "Ctrl+Shift+Tab", "Ctrl+Shift+3", "Ctrl+Shift+4", "Ctrl+Shift+5"]);

const defaults = (): Record<ShortcutId, string> => (isMac() ? { ...DEFAULT_CHORDS, ...MAC_CHORDS } : { ...DEFAULT_CHORDS });

export const SHORTCUTS: Shortcut[] = SHORTCUT_IDS.map((id) => ({ id, chord: DEFAULT_CHORDS[id], labelKey: `shortcut.${id}` }));

/** The shortcuts of this computer. */
export function shortcutList(): Shortcut[] {
  const ids: ShortcutId[] = isMac() ? [...SHORTCUT_IDS, ...MAC_SHORTCUT_IDS] : [...SHORTCUT_IDS];
  const chords = defaults();
  return ids.map((id) => ({ id, chord: chords[id], labelKey: `shortcut.${id}` }));
}

/** The chords in force: the user's choices over the defaults. */
export function chordsOf(overrides: Record<string, string>): Record<ShortcutId, string> {
  const chords = defaults();
  for (const { id } of shortcutList()) {
    const chosen = overrides[id];
    if (chosen && isValidChord(chosen)) chords[id] = chosen;
  }
  return chords;
}

const MAC_SYMBOLS: Record<string, string> = { Enter: "↩", PageUp: "⇞", PageDown: "⇟", ArrowUp: "↑", ArrowDown: "↓", ArrowLeft: "←", ArrowRight: "→", Tab: "⇥", Home: "↖", End: "↘" };

const keyName = (key: string): string => (/^([A-Z0-9]|F\d+|[,[\]])$/.test(key) ? key : t(`key.${key}`));

/** A chord as the keys are called in the interface's language ("Ctrl+Maj+Flèche haut"), or with the Mac's symbols ("⇧⌘↑"). Stored chords stay as they are. */
export function chordText(chord: string): string {
  const keys = chord.split("+");
  if (!isMac()) return keys.map(keyName).join("+");
  const key = keys[keys.length - 1]!;
  // Apple's order: Shift, then Command.
  return `${keys.includes("Shift") ? "⇧" : ""}${keys.includes("Ctrl") ? "⌘" : ""}${MAC_SYMBOLS[key] ?? keyName(key)}`;
}

const NAMED_KEYS = "[A-Z0-9]|F([1-9]|1[0-2])|Enter|PageUp|PageDown|Home|End|Arrow(Up|Down|Left|Right)|Space|Tab|Insert";
const WINDOWS_CHORD = new RegExp(`^Ctrl\\+Shift\\+(${NAMED_KEYS})$`);
const MAC_CHORD = new RegExp(`^Ctrl\\+(Shift\\+)?(${NAMED_KEYS}|[,[\\]])$`);

export function isValidChord(chord: string): boolean {
  if (/^F([1-9]|1[0-2])$/.test(chord)) return true;
  return isMac() ? MAC_CHORD.test(chord) && !MAC_RESERVED.has(chord) : WINDOWS_CHORD.test(chord);
}

export interface KeyLike {
  key: string;
  /** The physical key, which a Mac needs for brackets and digits on layouts such as AZERTY. */
  code?: string;
  ctrlKey: boolean;
  shiftKey: boolean;
  altKey: boolean;
  metaKey: boolean;
}

function macKey(event: KeyLike, key: string): string {
  if (/^[A-Z0-9,]$/.test(key)) return key;
  if (event.code === "BracketLeft") return "[";
  if (event.code === "BracketRight") return "]";
  return /^Digit\d$/.test(event.code ?? "") ? event.code!.slice(5) : key;
}

/** The chord a key press makes, or null when it cannot be an app shortcut. */
export function chordOf(event: KeyLike): string | null {
  const mac = isMac();
  if (event.altKey || (mac ? event.ctrlKey : event.metaKey)) return null;
  let key = event.key === " " ? "Space" : event.key;
  if (key.length === 1) key = key.toUpperCase();
  const primary = mac ? event.metaKey : event.ctrlKey;
  let chord: string | null;
  if (mac && primary) chord = `Ctrl+${event.shiftKey ? "Shift+" : ""}${macKey(event, key)}`;
  else chord = primary && event.shiftKey ? `Ctrl+Shift+${key}` : primary || event.shiftKey ? null : key;
  return chord && isValidChord(chord) ? chord : null;
}

export function shortcutFor(event: KeyLike, overrides: Record<string, string>): ShortcutId | null {
  const chord = chordOf(event);
  if (!chord) return null;
  const chords = chordsOf(overrides);
  const ids = shortcutList().map((s) => s.id);
  // A chosen chord wins over the default of another action.
  return ids.find((id) => overrides[id] === chord && chords[id] === chord) ?? ids.find((id) => chords[id] === chord) ?? null;
}
