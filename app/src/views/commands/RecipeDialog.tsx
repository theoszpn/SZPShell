// A recipe before it starts: every step is shown, and its <parts> are asked for.
import { textFor } from "@szpshell/core/commands/index";
import type { Recipe, ShellFamily } from "@szpshell/core/types";
import { Play } from "lucide-react";
import { useState } from "react";
import { Button } from "../../components/Button";
import { Field, TextField } from "../../components/Field";
import { Modal } from "../../components/Modal";
import { currentLanguage, t } from "../../i18n";
import { fillParts, recipeParts } from "../../lib/recipe";
import { activeTerminal, showTerminals, whenReady } from "../../state/active";
import { useRecipes } from "../../state/recipes";
import { useUi } from "../../state/ui";
import { useWorkspaces } from "../../state/workspaces";
import { closeAfterUse } from "../folders/FoldersPanel";
import { DangerMark } from "./DangerMark";
import styles from "./commands.module.css";

export function RecipeDialog({ recipe, family, onClose }: { recipe: Recipe; family: ShellFamily; onClose: () => void }) {
  const lang = currentLanguage();
  const steps = recipe.steps.map((step) => textFor(step, family)!);
  const parts = recipeParts(steps);
  const [values, setValues] = useState<Record<string, string>>({});
  const filled = steps.map((step) => fillParts(step, values));
  const ready = parts.every((part) => values[part]?.trim());

  const start = async () => {
    onClose();
    closeAfterUse();
    const active = activeTerminal();
    showTerminals(active);
    const paneId = active?.paneId ?? (await useWorkspaces.getState().open());
    const found = await whenReady(paneId);
    if (!found) return useUi.getState().fail(t("run.busy"));
    // Without marks there is no way to know how a step ended.
    if (found.info.integration === "none" || found.info.mode === "plain") return useUi.getState().fail(t("recipe.improvedOnly"));
    useRecipes.getState().run(paneId, found.info.id, recipe.title[lang], filled);
  };

  return (
    <Modal
      title={recipe.title[lang]}
      onClose={onClose}
      testId="recipe-dialog"
      footer={
        <>
          <Button onClick={onClose}>{t("action.cancel")}</Button>
          <Button variant="primary" icon={<Play />} disabled={!ready} data-autofocus={parts.length === 0 || undefined} data-testid="recipe-start" onClick={() => void start()}>
            {t("recipe.start", { count: steps.length })}
          </Button>
        </>
      }
    >
      <div className={styles.form}>
        <p>{recipe.explanation[lang]}</p>
        <DangerMark level={recipe.danger} />
        {parts.map((part, i) => (
          <Field key={part} label={part} htmlFor={`part-${i}`}>
            <TextField id={`part-${i}`} value={values[part] ?? ""} onChange={(v) => setValues({ ...values, [part]: v })} data-testid="recipe-part" data-autofocus={i === 0 || undefined} />
          </Field>
        ))}
        <ol className={styles.steps} data-testid="recipe-steps">
          {recipe.steps.map((step, i) => (
            <li key={i}>
              <span>{step.title[lang]}</span>
              <pre className={styles.text}>{filled[i]}</pre>
            </li>
          ))}
        </ol>
      </div>
    </Modal>
  );
}
