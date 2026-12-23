// Fetches the candidates of a context. Folders, branches and scripts are kept a few seconds, so that
// typing never waits for the disk.
import { forAnotherComputer } from "../../lib/packs";
import { isMac } from "../../lib/os";
import { textFor } from "@szpshell/core/commands/index";
import type { ShellFamily } from "@szpshell/core/types";
import { currentLanguage } from "../../i18n";
import { pathValue, rank, splitPath, TOOL_OPTIONS, type Context, type Suggestion } from "../../lib/suggest";
import { platform } from "../../platform";
import { allCommands, useCommands } from "../../state/commands";
import { quoteArg, scan } from "../../lib/quote";
import { resolvePath } from "../pathResolve";
import { useSettings } from "../../state/settings";

const KEPT_FOR = 4000;
const cache = new Map<string, { at: number; value: Promise<unknown> }>();

function kept<T>(key: string, fetch: () => Promise<T>): Promise<T> {
  const found = cache.get(key);
  if (found && Date.now() - found.at < KEPT_FOR) return found.value as Promise<T>;
  const value = fetch();
  cache.set(key, { at: Date.now(), value });
  if (cache.size > 100) cache.delete(cache.keys().next().value!);
  // A failure is not remembered.
  value.catch(() => cache.delete(key));
  return value;
}

/** Saved and pack commands whose title or tags hold every word. */
function commandsFor(query: string, family: ShellFamily): Suggestion[] {
  const { stored, loaded } = useCommands.getState();
  if (loaded === "loading") void useCommands.getState().load();
  const lang = currentLanguage();
  const words = query.toLowerCase().split(/\s+/).filter(Boolean);
  const found: Suggestion[] = [];
  for (const command of allCommands(stored)) {
    if (forAnotherComputer(command)) continue;
    const text = textFor(command, family);
    const title = command.title[lang];
    if (text === null || !words.every((w) => `${title} ${command.tags.join(" ")}`.toLowerCase().includes(w))) continue;
    found.push({ value: text, label: title, kind: "command", hint: text });
    if (found.length === 6) break;
  }
  return found;
}

/** Names from a repository or a file are written as one literal argument, or not proposed at all. */
function proposals<T>(items: T[], value: (item: T) => string | null, label: (item: T) => string, kind: Suggestion["kind"]): Suggestion[] {
  return items.flatMap((item) => {
    const written = value(item);
    return written === null ? [] : [{ value: written, label: label(item), kind }];
  });
}

export async function suggestionsFor(context: Context, cwd: string | null, family: ShellFamily, colon: boolean): Promise<Suggestion[]> {
  const { word } = context;
  switch (context.kind) {
    case "command": {
      // Without ":" the words must match a title from its beginning, so that typing a command stays quiet.
      const all = commandsFor(word, family);
      return colon ? all : all.filter((s) => s.label.toLowerCase().startsWith(word.toLowerCase())).slice(0, 4);
    }
    case "option":
      return rank(TOOL_OPTIONS[context.tool!] ?? [], word, (o) => o).map((o) => ({ value: o, label: o, kind: "option" }));
    case "host": {
      const hosts = await kept("hosts", () => platform.state.sshHosts());
      return proposals(rank(hosts.map((h) => `${h.user}@${h.host}`), scan(word, family).literal, (v) => v), (v) => quoteArg(v, family), (v) => v, "host");
    }
    case "branch": {
      if (!cwd) return [];
      const branches = await kept(`branch:${cwd}`, () => platform.files.gitBranches(cwd));
      return proposals(rank(branches, scan(word, family).literal, (b) => b), (b) => quoteArg(b, family), (b) => b, "branch");
    }
    case "script": {
      if (!cwd) return [];
      const scripts = await kept(`script:${cwd}`, () => platform.files.npmScripts(cwd));
      return proposals(rank(scripts, scan(word, family).literal, (s) => s), (s) => quoteArg(s, family), (s) => s, "script");
    }
    case "path":
    case "folder": {
      const { folder, name } = splitPath(word, family);
      const home = useSettings.getState().info?.home ?? "";
      const base = folder ? resolvePath(folder, { kind: isMac() ? "zsh" : family === "bash" ? "gitbash" : "powershell", cwd, home }) : cwd;
      if (!base) return [];
      const entries = await kept(`list:${base}`, () => platform.files.list(base));
      const wanted = (entries ?? []).filter((e) => (context.kind !== "folder" || e.dir) && (name.startsWith(".") || !e.name.startsWith(".")));
      return proposals(rank(wanted, name, (e) => e.name), (e) => pathValue(word, e.name, e.dir, family), (e) => (e.dir ? `${e.name}${isMac() ? "/" : "\\"}` : e.name), context.kind);
    }
  }
}
