import type { Lang, SavedCommand, ShellFamily } from "../types";

/** Lower-case, without accents or typographic apostrophes, so that "eteindre" finds "Éteindre". */
const fold = (s: string) =>
  s
    .normalize("NFD")
    .replace(/\p{M}/gu, "")
    .toLowerCase()
    .replace(/œ/g, "oe")
    .replace(/’/g, "'");

/**
 * Commands usable in `family` whose title, explanation, tags or text contain every word of the query.
 * Pinned first, then the most used, then the order they were given in (pack order).
 */
export function searchCommands(commands: readonly SavedCommand[], query: string, lang: Lang, family: ShellFamily): SavedCommand[] {
  const words = fold(query).split(/\s+/).filter(Boolean);
  return commands
    .filter((command) => {
      const line = command.text[family] ?? command.text.all;
      if (line === undefined) return false;
      const haystack = fold([command.title[lang], command.explanation[lang], ...command.tags, line].join("\n"));
      return words.every((word) => haystack.includes(word));
    })
    .sort((a, b) => Number(b.pinned) - Number(a.pinned) || b.useCount - a.useCount);
}
