// What the app opens on: nothing runs until asked (SPEC 7.2).
import { Plus, RotateCcw } from "lucide-react";
import { Button } from "../../components/Button";
import { Logo } from "../../components/Logo";
import { t } from "../../i18n";
import { when } from "../../lib/format";
import { panesOf } from "../../lib/tree";
import { useWorkspaces } from "../../state/workspaces";
import { useModals } from "../../state/modals";
import { useSettings } from "../../state/settings";
import styles from "./StartScreen.module.css";

export function StartScreen() {
  const previous = useWorkspaces((s) => s.previous);
  const tourSeen = useSettings((s) => s.settings.tourSeen);
  const resumable = previous?.workspaces.filter((w) => w.root) ?? [];
  const terminals = resumable.reduce((sum, w) => sum + panesOf(w.root).length, 0);
  return (
    <div className={styles.start} data-testid="start-screen">
      <Logo size={72} title={t("app.name")} />
      <div className={styles.actions}>
        <Button size="l" variant="primary" icon={<Plus />} data-testid="start-new" onClick={() => void useWorkspaces.getState().open()}>
          {t("start.new")}
        </Button>
        {previous && (
          <Button size="l" icon={<RotateCcw />} data-testid="start-resume" onClick={() => useWorkspaces.getState().resume()}>
            {t("start.resume")}
          </Button>
        )}
      </div>
      {!tourSeen && (
        <Button size="s" variant="ghost" data-testid="start-tour" onClick={() => useModals.getState().open({ type: "tour" })}>
          {t("help.tour")}
        </Button>
      )}
      {previous && (
        <p className={styles.summary} data-testid="resume-summary">
          {t("start.summary", { terminals: t("start.terminals", { count: terminals }), workspaces: t("start.workspaces", { count: resumable.length }), when: when(previous.savedAt) })}
        </p>
      )}
    </div>
  );
}
