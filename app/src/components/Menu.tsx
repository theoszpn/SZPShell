// A menu in a popover: one row per action, arrows to move, Escape to close.
import { useEffect, useRef, type KeyboardEvent, type ReactNode } from "react";
import { createPortal } from "react-dom";
import { cx } from "./cx";
import { Popover } from "./Popover";
import styles from "./Menu.module.css";

export function Menu(props: { open: boolean; onClose: () => void; anchor: HTMLElement | null; label: string; align?: "start" | "end"; children: ReactNode; testId?: string }) {
  const ref = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (!props.open) return;
    const before = document.activeElement as HTMLElement | null;
    // After the popover has placed itself.
    const frame = requestAnimationFrame(() => ref.current?.querySelector<HTMLElement>("[role=menuitem]")?.focus());
    return () => {
      cancelAnimationFrame(frame);
      // Focus goes back only if nothing else took it (a chosen action may have moved it).
      if (!document.activeElement || document.activeElement === document.body) before?.focus();
    };
  }, [props.open]);

  const onKeyDown = (event: KeyboardEvent) => {
    if (event.key === "Tab") {
      event.preventDefault();
      return props.onClose();
    }
    if (!["ArrowDown", "ArrowUp", "Home", "End"].includes(event.key)) return;
    event.preventDefault();
    const items = [...ref.current!.querySelectorAll<HTMLElement>("[role=menuitem]")];
    const at = items.indexOf(document.activeElement as HTMLElement);
    const next = event.key === "Home" ? 0 : event.key === "End" ? items.length - 1 : (at + (event.key === "ArrowDown" ? 1 : -1) + items.length) % items.length;
    items[next]?.focus();
  };

  // In the body, so that a menu opened from a terminal pane follows the app's theme, not the terminal's.
  return createPortal(
    <Popover open={props.open} onClose={props.onClose} anchor={props.anchor} label={props.label} align={props.align} className={styles.popover}>
      <div ref={ref} role="menu" aria-label={props.label} data-testid={props.testId} onKeyDown={onKeyDown}>
        {props.children}
      </div>
    </Popover>,
    document.body,
  );
}

export function MenuItem(props: { icon?: ReactNode; children: ReactNode; hint?: ReactNode; onSelect: () => void; testId?: string; label?: string }) {
  return (
    <button type="button" role="menuitem" className={styles.item} onClick={props.onSelect} data-testid={props.testId} aria-label={props.label} title={props.label}>
      {props.icon && <span className={styles.icon}>{props.icon}</span>}
      <span className={styles.text}>{props.children}</span>
      {props.hint && <span className={styles.hint}>{props.hint}</span>}
    </button>
  );
}

export function MenuTitle(props: { children: ReactNode }) {
  return <div className={styles.title}>{props.children}</div>;
}

export function MenuNote(props: { children: ReactNode; error?: boolean }) {
  return <p className={cx(styles.note, props.error && styles.error)}>{props.children}</p>;
}
