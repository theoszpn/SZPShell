// The one dialog or sheet open in the Claude view.
import { useState } from "react";
import { Button } from "../../components/Button";
import { TextField } from "../../components/Field";
import { Modal } from "../../components/Modal";
import { SideSheet } from "../../components/SideSheet";
import { t } from "../../i18n";
import { platform } from "../../platform";
import { attempt } from "../../state/attempt";
import { useClaude } from "../../state/claude";
import { Composer } from "./Composer";
import { Details } from "./Details";
import { Library } from "./Library";
import { sessionName } from "./model/words";
import { NewSession } from "./NewSession";
import { Past } from "./Past";
import { Requests } from "./Request";
import { SessionActions } from "./SessionActions";
import { StateBadge } from "./StateBadge";
import { Summary } from "./Summary";
import styles from "./dialogs.module.css";

export function ClaudeDialogs() {
  const dialog = useClaude((s) => s.dialog);
  const sessions = useClaude((s) => s.sessions);
  const close = () => useClaude.getState().openDialog(null);
  if (!dialog) return null;
  switch (dialog.type) {
    case "new":
      return <NewSession key={`${dialog.night}|${dialog.folder ?? ""}|${dialog.prompt ?? ""}|${dialog.resume?.id ?? ""}|${dialog.resume?.fork ?? ""}`} request={dialog} onClose={close} />;
    case "past":
      return <Past onClose={close} />;
    case "library":
      return <Library onClose={close} />;
    case "composer":
      return <Composer sessionId={dialog.sessionId} onClose={close} />;
    case "summary":
      return <Summary sessionId={dialog.sessionId} onClose={close} />;
    case "rename":
      return <Rename sessionId={dialog.sessionId} onClose={close} />;
    case "details": {
      const session = sessions[dialog.sessionId];
      if (!session) return null;
      return (
        <SideSheet open onClose={close} title={sessionName(session)} closeLabel={t("action.close")}>
          <div className={styles.sheetHead}>
            <StateBadge session={session} />
            <SessionActions session={session} />
          </div>
          <Details key={session.id} session={session}>
            <Requests session={session} />
          </Details>
        </SideSheet>
      );
    }
  }
}

function Rename({ sessionId, onClose }: { sessionId: string; onClose: () => void }) {
  const session = useClaude.getState().sessions[sessionId];
  const [name, setName] = useState(session?.name ?? "");
  const save = () => void attempt(platform.claude.rename(sessionId, name)).then((done) => done !== null && onClose());
  return (
    <Modal
      title={t("claude.action.rename")}
      onClose={onClose}
      footer={
        <>
          <Button onClick={onClose}>{t("action.cancel")}</Button>
          <Button variant="primary" onClick={save}>
            {t("action.save")}
          </Button>
        </>
      }
    >
      <TextField value={name} onChange={setName} aria-label={t("claude.new.name")} data-autofocus onKeyDown={(e) => e.key === "Enter" && save()} />
    </Modal>
  );
}
