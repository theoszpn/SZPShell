import { useId, useRef, type ReactNode } from "react";
import { createPortal } from "react-dom";
import { useDismiss, useFocusTrap } from "./overlay";
import styles from "./Dialog.module.css";

export function Dialog(props: { open: boolean; onClose: () => void; title: ReactNode; children?: ReactNode; actions: ReactNode }) {
  const ref = useRef<HTMLDivElement>(null);
  const titleId = useId();
  useDismiss(props.open, props.onClose, ref, null);
  // A modal dialog keeps Tab inside itself.
  const keepFocus = useFocusTrap(props.open, ref);
  if (!props.open) return null;
  // In the body, after whatever is open: a question asked from a modal must stand above it.
  return createPortal(
    <div className={styles.scrim}>
      <div ref={ref} className={styles.dialog} role="alertdialog" aria-modal="true" aria-labelledby={titleId} onKeyDown={keepFocus}>
        <h2 id={titleId} className={styles.dialogTitle}>{props.title}</h2>
        {props.children && <div className={styles.dialogBody}>{props.children}</div>}
        <div className={styles.dialogActions}>{props.actions}</div>
      </div>
    </div>,
    document.body,
  );
}
