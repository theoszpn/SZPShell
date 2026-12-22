// Five short steps, shown when asked for.
import { useState } from "react";
import { Button } from "../../components/Button";
import { Modal } from "../../components/Modal";
import { t } from "../../i18n";
import { useSettings } from "../../state/settings";

const STEPS = ["open", "box", "split", "path", "claude"];

export function Tour({ onClose }: { onClose: () => void }) {
  const [at, setAt] = useState(0);
  const done = () => {
    useSettings.getState().update({ tourSeen: true });
    onClose();
  };
  const last = at === STEPS.length - 1;
  return (
    <Modal
      title={t("tour.title", { step: at + 1, count: STEPS.length })}
      onClose={done}
      testId="tour"
      footer={
        <>
          {at > 0 && <Button onClick={() => setAt(at - 1)}>{t("tour.back")}</Button>}
          <Button variant="primary" data-autofocus data-testid="tour-next" onClick={() => (last ? done() : setAt(at + 1))}>
            {t(last ? "tour.done" : "tour.next")}
          </Button>
        </>
      }
    >
      <p aria-live="polite">{t(`help.tour.${STEPS[at]}`)}</p>
    </Modal>
  );
}
