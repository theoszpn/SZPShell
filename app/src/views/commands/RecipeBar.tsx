// Where a running recipe stands, at the top of its terminal.
import { CircleCheck, CircleX, ListOrdered, Square, X } from "lucide-react";
import { Button, IconButton } from "../../components/Button";
import { t } from "../../i18n";
import { useRecipes } from "../../state/recipes";
import styles from "./commands.module.css";

export function RecipeBar({ terminalId }: { terminalId: string }) {
  const run = useRecipes((s) => s.runs[terminalId]);
  if (!run) return null;
  const { send, dismiss } = useRecipes.getState();
  const values = { step: run.step + 1, count: run.steps.length, name: run.title };
  const Icon = run.phase === "done" ? CircleCheck : run.phase === "failed" || run.phase === "stopped" ? CircleX : ListOrdered;
  const over = run.phase === "done" || run.phase === "failed" || run.phase === "stopped";
  return (
    <div className={styles.bar} data-testid="recipe-bar" data-phase={run.phase} role="status">
      <Icon aria-hidden />
      <span className={styles.barText} title={run.steps[run.step]}>
        {t(`recipe.${run.phase}`, values)}
      </span>
      {run.phase === "ask" && (
        <Button size="s" data-testid="recipe-continue" onClick={() => send(terminalId, { type: "continue" })}>
          {t("recipe.continue")}
        </Button>
      )}
      {!over && (
        <Button size="s" variant="ghost" icon={<Square />} data-testid="recipe-stop" onClick={() => send(terminalId, { type: "stop" })}>
          {t("box.stop")}
        </Button>
      )}
      {over && (
        <IconButton size="s" label={t("action.dismiss")} onClick={() => dismiss(terminalId)}>
          <X />
        </IconButton>
      )}
    </div>
  );
}
