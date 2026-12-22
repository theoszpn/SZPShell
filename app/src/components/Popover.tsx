import { useLayoutEffect, useRef, useState, type CSSProperties, type ReactNode } from "react";
import { cx } from "./cx";
import { useDismiss } from "./overlay";
import styles from "./Popover.module.css";

export interface PopoverProps {
  open: boolean;
  onClose: () => void;
  anchor: HTMLElement | null;
  children: ReactNode;
  align?: "start" | "end";
  label: string;
  className?: string;
}

/** A floating panel attached below its anchor. Closes on Escape and on outside click. */
export function Popover({ open, onClose, anchor, children, align = "start", label, className }: PopoverProps) {
  const ref = useRef<HTMLDivElement>(null);
  const [style, setStyle] = useState<CSSProperties>({});
  useDismiss(open, onClose, ref, anchor);
  useLayoutEffect(() => {
    if (!open || !anchor) return;
    const rect = anchor.getBoundingClientRect();
    // Opens below its anchor, or above when there is more room there; never taller than the room it has.
    const height = ref.current?.offsetHeight ?? 0;
    const below = window.innerHeight - rect.bottom;
    const above = height > below && rect.top > below;
    const vertical: CSSProperties = above ? { bottom: window.innerHeight - rect.top, maxHeight: rect.top } : { top: rect.bottom, maxHeight: below };
    // Aligned on the anchor, then pushed back inside the window: a popover is never clipped.
    // Measured from the left edge, where nothing squeezes it.
    if (ref.current) Object.assign(ref.current.style, { left: "0", right: "auto" });
    const width = ref.current?.offsetWidth ?? 0;
    const wanted = align === "end" ? rect.right - width : rect.left;
    const horizontal: CSSProperties = { left: Math.max(0, Math.min(wanted, window.innerWidth - width)) };
    setStyle({ ...vertical, ...horizontal, overflowY: "auto" });
  }, [open, anchor, align]);
  if (!open) return null;
  return (
    <div ref={ref} className={cx(styles.popover, className)} style={style} role="dialog" aria-label={label}>
      {children}
    </div>
  );
}
