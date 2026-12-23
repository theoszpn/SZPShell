// The first run of a detected command: the command itself, where it runs and why it was found.
import { Play } from "lucide-react";
import { Button } from "../../components/Button";
import { Modal } from "../../components/Modal";
import { t } from "../../i18n";
import { actionFolder } from "../../lib/projectRun";
import { useProjects } from "../../state/projects";
import { reasonText } from "./ProjectCard";
import styles from "./projects.module.css";

export function ConfirmCommands() {
  const asking = useProjects((s) => s.asking);
  if (!asking) return null;
  const answer = (yes: boolean) => useProjects.getState().answer(yes);
  return (
    <Modal
      title={t("projects.confirm.title")}
      onClose={() => answer(false)}
      testId="confirm-command"
      footer={
        <>
          <Button data-testid="confirm-cancel" data-autofocus onClick={() => answer(false)}>
            {t("action.cancel")}
          </Button>
          <Button variant="primary" icon={<Play />} data-testid="confirm-run" onClick={() => answer(true)}>
            {t("projects.confirm.run", { count: asking.actions.length })}
          </Button>
        </>
      }
    >
      <div className={styles.form}>
        {asking.actions.map((action) => (
          <div key={action.id}>
            <p>
              <strong>{action.label}</strong>
            </p>
            <pre className={styles.command}>{action.command}</pre>
            <p className={styles.quiet}>{t("projects.confirm.where", { folder: actionFolder(asking.project.path, action.cwd) })}</p>
            <p className={styles.quiet}>{reasonText(action)}</p>
          </div>
        ))}
      </div>
    </Modal>
  );
}
