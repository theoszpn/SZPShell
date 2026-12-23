// Default settings, shared by the interface and the desktop side.
import type { Settings } from "./types";

export const DEFAULT_SETTINGS: Settings = {
  schema: 1,
  theme: "system",
  language: "system",
  terminalFont: "Cascadia Mono",
  terminalFontSize: 13,
  terminalFollowsTheme: false,
  defaultProfileId: "powershell",
  startFolder: null,
  defaultMode: "improved",
  scrollback: 10_000,
  notifications: true,
  dangerWarnings: true,
  shortcuts: {},
  quickTerminal: { enabled: true, chord: "Ctrl+Shift+Space" },
  indexedRoots: [],
  pinnedFolders: [],
  claudeBridge: { enabled: true, wrapTypedClaude: true, keepDays: 90 },
  resumeHistory: true,
  sidebarHidden: false,
  claudeDefaults: {},
  tourSeen: false,
  welcomeSeen: false,
};
