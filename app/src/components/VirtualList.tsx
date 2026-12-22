// A long list of equal rows: only those near the screen exist. Arrow keys move between rows.
import { useLayoutEffect, useRef, useState, type KeyboardEvent, type ReactNode } from "react";
import { cx } from "./cx";
import styles from "./VirtualList.module.css";

const OVERSCAN = 8;

export function VirtualList<T>(props: { items: T[]; keyOf: (item: T) => string; render: (item: T) => ReactNode; label: string; className?: string; role?: "list" | "tree" | "listbox"; testId?: string; id?: string }) {
  const ref = useRef<HTMLDivElement>(null);
  const sample = useRef<HTMLDivElement>(null);
  const [view, setView] = useState({ top: 0, height: 0, row: 0 });
  useLayoutEffect(() => {
    const element = ref.current!;
    const measure = () => setView({ top: element.scrollTop, height: element.clientHeight, row: sample.current!.offsetHeight });
    measure();
    const sizes = new ResizeObserver(measure);
    sizes.observe(element);
    element.addEventListener("scroll", measure, { passive: true });
    return () => {
      sizes.disconnect();
      element.removeEventListener("scroll", measure);
    };
  }, []);

  const row = view.row || 1;
  const from = Math.max(0, Math.floor(view.top / row) - OVERSCAN);
  const to = Math.min(props.items.length, from + Math.ceil((view.height || 600) / row) + 2 * OVERSCAN);

  const onKeyDown = (event: KeyboardEvent) => {
    if (event.key !== "ArrowDown" && event.key !== "ArrowUp") return;
    const active = (event.target as HTMLElement).closest<HTMLElement>("[data-index]");
    if (!active) return;
    event.preventDefault();
    const next = Number(active.dataset["index"]) + (event.key === "ArrowDown" ? 1 : -1);
    ref.current!.querySelector<HTMLElement>(`[data-index="${next}"] button`)?.focus();
  };

  return (
    <div ref={ref} id={props.id} className={cx(styles.list, props.className)} role={props.role ?? "list"} aria-label={props.label} data-testid={props.testId} onKeyDown={onKeyDown}>
      <div ref={sample} className={styles.sample} aria-hidden />
      <div style={{ height: from * row }} role="presentation" />
      {props.items.slice(from, to).map((item, i) => (
        <div key={props.keyOf(item)} className={styles.row} data-index={from + i} role={props.role === "tree" ? "treeitem" : props.role === "listbox" ? "presentation" : "listitem"}>
          {props.render(item)}
        </div>
      ))}
      <div style={{ height: (props.items.length - to) * row }} role="presentation" />
    </div>
  );
}
