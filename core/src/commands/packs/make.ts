// Short builders for the packs, so that each pack file is only its content.
// A `<part>` is always written inside quotes: bare `<` and `>` are redirections to every shell (and to danger.ts).
import type { Bilingual, CommandOption, DangerLevel, Pack, Recipe, SavedCommand } from "../../types";

export type Text = SavedCommand["text"];

export const t = (fr: string, en: string): Bilingual => ({ fr, en });
export const all = (line: string): Text => ({ all: line });
export const bash = (line: string): Text => ({ bash: line });
export const opt = (flag: string, fr: string, en: string): CommandOption => ({ flag, about: t(fr, en) });

export interface Entry {
  slug: string;
  title: Bilingual;
  explanation: Bilingual;
  text: Text;
  url: string;
  tags: string[];
  options?: CommandOption[];
  danger?: DangerLevel;
}

export interface RecipeEntry {
  slug: string;
  title: Bilingual;
  explanation: Bilingual;
  steps: Recipe["steps"];
  tags: string[];
  danger?: DangerLevel;
}

export function definePack(id: string, title: Bilingual, about: Bilingual, commands: Entry[], recipes: RecipeEntry[] = []): Pack {
  const source = `pack:${id}`;
  return {
    id,
    title,
    about,
    commands: commands.map(({ slug, url, options, danger, ...rest }) => ({
      ...rest,
      id: `${id}.${slug}`,
      ...(options ? { options } : {}),
      danger: danger ?? "normal",
      source,
      sourceUrl: url,
      pinned: false,
      useCount: 0,
      lastUsed: null,
    })),
    recipes: recipes.map(({ slug, danger, ...rest }) => ({ ...rest, id: `${id}.${slug}`, danger: danger ?? "normal", source })),
  };
}
