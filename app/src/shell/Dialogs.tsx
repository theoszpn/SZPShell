import { useEffect, useState } from "react";
import { Button } from "../components/Button";
import { Dialog } from "../components/Dialog";
import { t } from "../i18n";
import { platform } from "../platform";
import { useClaude } from "../state/claude";
import { useUi } from "../state/ui";
import { headline, sessionName } from "../views/claude/model/words";

/** The one question on screen, and the desktop's "commands are still running" on close. */
export function Dialogs() {
  const question = useUi((s) => s.question);
  const answer = useUi((s) => s.answer);
  const [closing, setClosing] = useState<{ terminals: number; nightSessions: number } | null>(null);
  // Closing during a night asks twice, the second time naming what would stop.
  const [again, setAgain] = useState(false);
  useEffect(() => platform.system.onCloseRequest(setClosing), []);

  const close = (choice: "stop" | "keep-in-tray" | "cancel") => {
    setClosing(null);
    setAgain(false);
    platform.system.answerClose(choice);
  };

  return (
    <>
      <Dialog
        open={question !== null}
        onClose={() => answer(false)}
        title={question?.title}
        actions={
          <>
            <Button data-autofocus data-testid="dialog-cancel" onClick={() => answer(false)}>
              {t("action.cancel")}
            </Button>
            <Button variant={question?.danger ? "danger" : "primary"} data-testid="dialog-confirm" onClick={() => answer(true)}>
              {question?.action}
            </Button>
          </>
        }
      >
        {question?.body}
      </Dialog>
      <Dialog
        open={closing !== null && !again}
        onClose={() => close("cancel")}
        title={t("confirm.quit.title")}
        actions={
          <>
            <Button data-autofocus onClick={() => close("cancel")}>
              {t("action.cancel")}
            </Button>
            <Button onClick={() => close("keep-in-tray")}>{t("confirm.quit.tray")}</Button>
            <Button variant="danger" onClick={() => (closing?.nightSessions ? setAgain(true) : close("stop"))}>
              {t("confirm.quit.stop")}
            </Button>
          </>
        }
      >
        {closing && t("confirm.quit.body", { count: closing.terminals })}
        {!!closing?.nightSessions && <p>{t("confirm.quit.night", { count: closing.nightSessions })}</p>}
      </Dialog>
      <Dialog
        open={closing !== null && again}
        onClose={() => close("cancel")}
        title={t("confirm.quit.again")}
        actions={
          <>
            <Button data-autofocus onClick={() => close("cancel")}>
              {t("action.cancel")}
            </Button>
            <Button onClick={() => close("keep-in-tray")}>{t("confirm.quit.tray")}</Button>
            <Button variant="danger" data-testid="quit-night" onClick={(e) => e.detail <= 1 && close("stop")}>
              {t("confirm.quit.againStop")}
            </Button>
          </>
        }
      >
        {t("confirm.quit.againBody")}
        <ul>
          {Object.values(useClaude.getState().sessions)
            .filter((s) => s.night && s.state.value !== "ended")
            .map((s) => (
              <li key={s.id}>
                {sessionName(s)} · {headline(s)}
              </li>
            ))}
        </ul>
      </Dialog>
    </>
  );
}
