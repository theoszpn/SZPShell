// Commands (SPEC 10.1): the user's own and the packs, for the shell of the active terminal. Insert puts
// a command in the box; Run submits it with the same checks as Enter.
import { textFor } from "@szpshell/core/commands/index";
import { searchCommands } from "@szpshell/core/commands/search";
import type { Recipe, SavedCommand } from "@szpshell/core/types";
import { ListOrdered, Plus, Search } from "lucide-react";
import { useEffect, useState } from "react";
import { Button } from "../../components/Button";
import { TextField } from "../../components/Field";
import { Skeleton } from "../../components/Feedback";
import { Foldable } from "../../components/Text";
import { currentLanguage, t } from "../../i18n";
import { useActiveTerminal } from "../../state/active";
import { allCommands, useCommands } from "../../state/commands";
import { commandFamily } from "../../lib/os";
import { appliesHere, visiblePacks } from "../../lib/packs";
import { SidePanel } from "../../shell/SidePanel";
import { CommandEditor } from "./CommandEditor";
import { CommandRow } from "./CommandRow";
import { RecipeDialog } from "./RecipeDialog";
import styles from "./commands.module.css";

const RESULTS = 40;

export function CommandsPanel() {
  const loaded = useCommands((s) => s.loaded);
  const stored = useCommands((s) => s.stored);
  const active = useActiveTerminal();
  const family = commandFamily(active?.info.kind);
  const packs = visiblePacks();
  const [query, setQuery] = useState("");
  const [open, setOpen] = useState<string | null>(null);
  const [editing, setEditing] = useState<SavedCommand | "new" | null>(null);
  const [recipe, setRecipe] = useState<Recipe | null>(null);
  const lang = currentLanguage();
  useEffect(() => void useCommands.getState().load(), []);

  const all = allCommands(stored).filter((command) => appliesHere(command, active?.info.kind));
  const row = (command: SavedCommand) => <CommandRow key={command.id} command={command} family={family} open={open === command.id} onToggle={() => setOpen(open === command.id ? null : command.id)} onEdit={() => setEditing(command)} />;
  const rows = (commands: SavedCommand[]) => <ul className={styles.list}>{commands.map(row)}</ul>;
  const usable = (commands: SavedCommand[]) => searchCommands(commands, "", lang, family);

  const recipeRow = (r: Recipe) => (
    <li key={r.id} className={styles.item}>
      <button type="button" className={styles.head} data-testid="recipe-item" onClick={() => setRecipe(r)}>
        <span className={styles.title}>
          <ListOrdered aria-hidden />
          {r.title[lang]}
        </span>
        <span className={styles.about}>{r.explanation[lang]}</span>
      </button>
    </li>
  );
  const recipes = packs.flatMap((pack) => pack.recipes).filter((r) => r.steps.every((step) => textFor(step, family) !== null));

  let body;
  if (loaded === "loading") body = <div className={styles.note}><Skeleton lines={4} /></div>;
  else if (query.trim()) {
    const found = searchCommands(all, query, lang, family);
    const hidden = found.length - RESULTS;
    const words = query.toLowerCase().split(/\s+/).filter(Boolean);
    const matching = recipes.filter((r) => words.every((w) => `${r.title[lang]} ${r.explanation[lang]} ${r.tags.join(" ")}`.toLowerCase().includes(w)));
    body =
      found.length + matching.length === 0 ? (
        <p className={styles.note} role="status">
          {t("commands.none", { query })}
        </p>
      ) : (
        <>
          {rows(found.slice(0, RESULTS))}
          {hidden > 0 && <p className={styles.note}>{t("commands.more", { count: hidden })}</p>}
          <ul className={styles.list}>{matching.map(recipeRow)}</ul>
        </>
      );
  } else {
    const mine = usable(all.filter((c) => c.source === "user" && !c.pinned));
    const pinned = usable(all.filter((c) => c.pinned));
    body = (
      <>
        {pinned.length > 0 && (
          <>
            <h3 className={styles.heading}>{t("commands.pinned")}</h3>
            {rows(pinned)}
          </>
        )}
        <h3 className={styles.heading}>{t("commands.mine")}</h3>
        {mine.length === 0 ? <p className={styles.note}>{t("commands.noMine")}</p> : rows(mine)}
        <h3 className={styles.heading}>{t("commands.packs")}</h3>
        {packs.map((pack) => {
          const commands = usable(all.filter((c) => c.source === `pack:${pack.id}` && !c.pinned));
          const own = recipes.filter((r) => pack.recipes.includes(r));
          if (commands.length + own.length === 0) return null;
          return (
            <div key={pack.id} className={styles.pack} data-testid={`pack-${pack.id}`}>
              <Foldable summary={pack.title[lang]}>
                <p className={styles.note}>{pack.about[lang]}</p>
                {own.length > 0 && <ul className={styles.list}>{own.map(recipeRow)}</ul>}
                {rows(commands)}
              </Foldable>
            </div>
          );
        })}
      </>
    );
  }

  return (
    <SidePanel title={t("commands.title")} testId="panel-commands">
      <div className={styles.search}>
        <TextField value={query} onChange={setQuery} data-autofocus data-testid="command-search" aria-label={t("commands.search")} placeholder={t("commands.search")} prefix={<Search aria-hidden />} />
      </div>
      {loaded === "failed" && (
        <p className={styles.note} role="alert">
          {t("commands.failed")}{" "}
          <Button size="s" onClick={() => void useCommands.getState().load()}>
            {t("action.retry")}
          </Button>
        </p>
      )}
      {body}
      <div className={styles.foot}>
        <Button size="s" variant="ghost" icon={<Plus />} data-testid="new-command" onClick={() => setEditing("new")}>
          {t("commands.new")}
        </Button>
      </div>
      {editing && <CommandEditor command={editing === "new" ? null : editing} family={family} onClose={() => setEditing(null)} />}
      {recipe && <RecipeDialog recipe={recipe} family={family} onClose={() => setRecipe(null)} />}
    </SidePanel>
  );
}
