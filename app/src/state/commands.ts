// Saved commands and the packs, as one list. What the user changes on a pack command (pin, use count)
// is stored under the same id; his own commands have the source "user".
import { PACKS } from "@szpshell/core/commands/index";
import { dangerLevel } from "@szpshell/core/commands/danger";
import type { SavedCommand, ShellFamily } from "@szpshell/core/types";
import { create } from "zustand";
import { t } from "../i18n";
import { platform } from "../platform";
import { useUi } from "./ui";

interface Commands {
  loaded: "loading" | "ready" | "failed";
  stored: SavedCommand[];
  load: () => Promise<void>;
  /** Adds or replaces one entry. */
  put: (command: SavedCommand) => Promise<void>;
  remove: (id: string) => Promise<void>;
  used: (command: SavedCommand) => void;
}

export const useCommands = create<Commands>((set, get) => {
  const write = async (stored: SavedCommand[]) => {
    set({ stored });
    await platform.state.saveCommands(stored).catch(() => useUi.getState().fail(t("error.save")));
  };
  return {
    loaded: "loading",
    stored: [],
    async load() {
      try {
        set({ stored: await platform.state.commands(), loaded: "ready" });
      } catch {
        set({ loaded: "failed" });
      }
    },
    async put(command) {
      const exists = get().stored.some((c) => c.id === command.id);
      await write(exists ? get().stored.map((c) => (c.id === command.id ? command : c)) : [...get().stored, command]);
    },
    remove: (id) => write(get().stored.filter((c) => c.id !== id)),
    used: (command) => void get().put({ ...command, useCount: command.useCount + 1, lastUsed: Date.now() }),
  };
});

/** The user's commands first, then every pack command with what he changed on it. */
export function allCommands(stored: SavedCommand[]): SavedCommand[] {
  const changed = new Map(stored.map((c) => [c.id, c]));
  const packs = PACKS.flatMap((pack) =>
    pack.commands.map((c) => {
      const mine = changed.get(c.id);
      return mine ? { ...c, pinned: mine.pinned, useCount: mine.useCount, lastUsed: mine.lastUsed } : c;
    }),
  );
  return [...stored.filter((c) => c.source === "user"), ...packs];
}

export function userCommand(title: string, explanation: string, text: string, family: ShellFamily, tags: string[]): SavedCommand {
  return {
    id: `user-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 6)}`,
    title: { fr: title, en: title },
    explanation: { fr: explanation, en: explanation },
    text: { [family]: text },
    tags,
    danger: dangerLevel(text),
    source: "user",
    pinned: false,
    useCount: 0,
    lastUsed: null,
  };
}
