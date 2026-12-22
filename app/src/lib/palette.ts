// Searching the command palette: every word must be found; earlier and tighter matches come first.
export interface PaletteItem {
  id: string;
  group: "action" | "command" | "folder" | "project" | "session";
  title: string;
  /** Second line or right-hand text; searched too. */
  detail?: string;
  /** Extra words that find the item without being shown. */
  words?: string;
  shortcut?: string;
}

const fold = (s: string) =>
  s
    .normalize("NFD")
    .replace(/\p{M}/gu, "")
    .toLowerCase()
    .replace(/’/g, "'");

const ORDER: PaletteItem["group"][] = ["action", "session", "project", "command", "folder"];

export function searchPalette(items: PaletteItem[], query: string, limit = 50): PaletteItem[] {
  const words = fold(query).split(/\s+/).filter(Boolean);
  if (words.length === 0) return [...items].sort((a, b) => ORDER.indexOf(a.group) - ORDER.indexOf(b.group)).slice(0, limit);
  const found: Array<{ item: PaletteItem; score: number; at: number }> = [];
  items.forEach((item, at) => {
    const title = fold(item.title);
    const all = `${title} ${fold(item.detail ?? "")} ${fold(item.words ?? "")}`;
    let score = 0;
    for (const word of words) {
      if (!all.includes(word)) return;
      if (title.startsWith(word)) score += 3;
      else if (title.includes(` ${word}`)) score += 2;
      else if (title.includes(word)) score += 1;
    }
    found.push({ item, score, at });
  });
  return found
    .sort((a, b) => b.score - a.score || ORDER.indexOf(a.item.group) - ORDER.indexOf(b.item.group) || a.at - b.at)
    .slice(0, limit)
    .map((f) => f.item);
}
