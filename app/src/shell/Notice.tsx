import { X } from "lucide-react";
import { useEffect } from "react";
import { IconButton } from "../components/Button";
import { Toast } from "../components/Toast";
import { t } from "../i18n";
import { useUi } from "../state/ui";
import styles from "./Notice.module.css";

const SHOWN_FOR = 4000;

export function Notice() {
  const notice = useUi((s) => s.notice);
  const ok = useUi((s) => s.noticeOk);
  useEffect(() => {
    // Good news leaves by itself; a failure waits to be read.
    if (!notice || !ok) return;
    const timer = setTimeout(() => useUi.getState().dismissNotice(), SHOWN_FOR);
    return () => clearTimeout(timer);
  }, [notice, ok]);
  if (!notice) return null;
  return (
    <div className={styles.notice}>
      <Toast
        tone={ok ? "success" : "danger"}
        action={
          <IconButton size="s" label={t("action.close")} onClick={() => useUi.getState().dismissNotice()}>
            <X />
          </IconButton>
        }
      >
        {notice}
      </Toast>
    </div>
  );
}
