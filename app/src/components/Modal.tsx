// A dialog for a form or a list: titled, scrolling inside itself, with its actions at the bottom.
// An outside click does not close it, so that nothing typed is lost by accident; Escape does.
import { X } from "lucide-react";
import { useId, useRef, type ReactNode } from "react";
import { createPortal } from "react-dom";
import { t } from "../i18n";
import { IconButton } from "./Button";
import { cx } from "./cx";
import { useDismiss, useFocusTrap } from "./overlay";
import styles from "./Modal.module.css";

export function Modal(props: { title: ReactNode; onClose: () => void; children: ReactNode; footer?: ReactNode; wide?: boolean; testId?: string }) {
  const ref = useRef<HTMLDivElement>(null);
  const titleId = useId();
  useDismiss(true, props.onClose, ref, null, false);
  const keepFocus = useFocusTrap(true, ref);
  return createPortal(
    <div className={styles.scrim}>
      <div ref={ref} className={cx(styles.modal, props.wide && styles.wide)} role="dialog" aria-modal="true" aria-labelledby={titleId} data-testid={props.testId} onKeyDown={keepFocus}>
        <div className={styles.head}>
          <h2 id={titleId}>{props.title}</h2>
          <IconButton size="s" label={t("action.close")} onClick={props.onClose}>
            <X />
          </IconButton>
        </div>
        <div className={styles.body}>{props.children}</div>
        {props.footer && <div className={styles.foot}>{props.footer}</div>}
      </div>
    </div>,
    document.body,
  );
}
