import { useEffect, useState } from "react";
import { Button } from "../components/Button";
import { Dialog } from "../components/Dialog";
import { t } from "../i18n";
import { platform } from "../platform";
import { useUi } from "../state/ui";

/** The one question on screen, and the desktop's "commands are still running" on close. */
export function Dialogs() {
  const question = useUi((s) => s.question);
  const answer = useUi((s) => s.answer);
  const [closing, setClosing] = useState<{ terminals: number; nightSessions: number } | null>(null);
  useEffect(() => platform.system.onCloseRequest(setClosing), []);

  const close = (choice: "stop" | "keep-in-tray" | "cancel") => {
    setClosing(null);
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
        open={closing !== null}
        onClose={() => close("cancel")}
        title={t("confirm.quit.title")}
        actions={
          <>
            <Button data-autofocus onClick={() => close("cancel")}>
              {t("action.cancel")}
            </Button>
            <Button onClick={() => close("keep-in-tray")}>{t("confirm.quit.tray")}</Button>
            <Button variant="danger" onClick={() => close("stop")}>
              {t("confirm.quit.stop")}
            </Button>
          </>
        }
      >
        {closing && t("confirm.quit.body", { count: closing.terminals })}
        {!!closing?.nightSessions && <p>{t("confirm.quit.night", { count: closing.nightSessions })}</p>}
      </Dialog>
    </>
  );
}
