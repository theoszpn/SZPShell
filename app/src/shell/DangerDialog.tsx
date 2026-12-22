// The second confirmation of a destructive command typed in the box: what it does, the exact text, what
// it would touch. Cancel has the focus: running takes a deliberate second click.
import { Button } from "../components/Button";
import { Dialog } from "../components/Dialog";
import { t } from "../i18n";
import { useUi } from "../state/ui";
import type { Target } from "../terminal/box/dangerCheck";
import styles from "./DangerDialog.module.css";

function fact(target: Target): string {
  if (target.state === "folder") return target.entries === null ? t("danger.target.folder") : t("danger.target.entries", { count: target.entries });
  return t(`danger.target.${target.state}`);
}

export function DangerDialog() {
  const danger = useUi((s) => s.danger);
  const answer = useUi((s) => s.answerDanger);
  return (
    <Dialog
      open={danger !== null}
      onClose={() => answer(false)}
      title={t("danger.title")}
      actions={
        <>
          <Button data-autofocus data-testid="dialog-cancel" onClick={() => answer(false)}>
            {t("action.cancel")}
          </Button>
          <Button variant="danger" data-testid="dialog-confirm" onClick={() => answer(true)}>
            {t("danger.run")}
          </Button>
        </>
      }
    >
      {danger && (
        <div className={styles.body} data-testid="danger-dialog">
          {danger.rules.map((rule) => (
            <p key={rule}>{t(`danger.rule.${rule}`)}</p>
          ))}
          <pre className={styles.command}>{danger.command}</pre>
          {danger.targets.length > 0 && (
            <>
              <p className={styles.label}>{t("danger.affects")}</p>
              <ul className={styles.targets}>
                {danger.targets.map((target) => (
                  <li key={target.written}>
                    <code title={target.path ?? target.written}>{target.path ?? target.written}</code>
                    <span>
                      {target.pattern && `${t("danger.target.pattern")} · `}
                      {fact(target)}
                    </span>
                  </li>
                ))}
              </ul>
            </>
          )}
        </div>
      )}
    </Dialog>
  );
}
