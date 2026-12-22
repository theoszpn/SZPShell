import { X } from "lucide-react";
import { useRef, type ReactNode } from "react";
import { IconButton } from "./Button";
import { useDismiss, useFocusTrap } from "./overlay";
import { ScrollRegion } from "./ScrollRegion";
import styles from "./SideSheet.module.css";

/** A panel sliding in from the right edge of the content area. */
export function SideSheet(props: { open: boolean; onClose: () => void; title: ReactNode; closeLabel: string; children: ReactNode; wide?: boolean }) {
  const ref = useRef<HTMLDivElement>(null);
  useDismiss(props.open, props.onClose, ref, null);
  const keepFocus = useFocusTrap(props.open, ref);
  if (!props.open) return null;
  return (
    <aside ref={ref} onKeyDown={keepFocus} className={props.wide ? `${styles.sheet} ${styles.wide}` : styles.sheet} aria-label={typeof props.title === "string" ? props.title : undefined}>
      <header className={styles.sheetHeader}>
        <h2 className={styles.sheetTitle}>{props.title}</h2>
        <IconButton label={props.closeLabel} size="s" onClick={props.onClose}>
          <X />
        </IconButton>
      </header>
      <ScrollRegion className={styles.sheetBody} label={typeof props.title === "string" ? props.title : props.closeLabel}>
        {props.children}
      </ScrollRegion>
    </aside>
  );
}
