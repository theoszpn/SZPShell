// Every user-facing string is resolved here from a key. No French or English text lives in code.
// Every file of locales/{fr,en} is loaded: adding a view's strings never edits this file.
import type { Lang, Settings } from "@szpshell/core/types";
import { create } from "zustand";
import { isMac } from "../lib/os";

type Strings = Record<string, string>;
const merge = (files: Record<string, Strings>): Strings => Object.assign({}, ...Object.values(files));

const STRINGS: Record<Lang, Strings> = {
  fr: merge(import.meta.glob<Strings>("../../locales/fr/*.json", { eager: true, import: "default" })),
  en: merge(import.meta.glob<Strings>("../../locales/en/*.json", { eager: true, import: "default" })),
};

/** The language on screen. The shell subscribes to it, so a change re-renders everything. */
export const useLanguage = create<{ language: Lang }>(() => ({ language: "en" }));

/** French is the fallback when the system speaks neither language. */
export function resolveLanguage(setting: Settings["language"], system: string): Lang {
  if (setting !== "system") return setting;
  return system.toLowerCase().startsWith("en") ? "en" : "fr";
}

export function setLanguage(language: Lang): void {
  useLanguage.setState({ language });
  if (typeof document !== "undefined") document.documentElement.lang = language;
}

export function currentLanguage(): Lang {
  return useLanguage.getState().language;
}

export function t(key: string, params: Record<string, string | number> = {}): string {
  const strings = STRINGS[currentLanguage()];
  const count = params["count"];
  // French also uses the singular for zero.
  const isSingular = typeof count === "number" && (currentLanguage() === "fr" ? count < 2 : count === 1);
  // What is said otherwise on a Mac is kept beside it, as "key@macos".
  const find = (name: string) => (isMac() ? strings[`${name}@macos`] : undefined) ?? strings[name];
  const template = (isSingular ? find(`${key}.one`) : undefined) ?? find(key);
  if (template === undefined) return `⟦${key}⟧`;
  return template.replace(/\{\{(\w+)\}\}/g, (_, name: string) => {
    const value = params[name];
    return typeof value === "number" ? value.toLocaleString(currentLanguage()) : String(value ?? "");
  });
}
