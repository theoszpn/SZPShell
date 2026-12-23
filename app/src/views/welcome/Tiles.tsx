// A choice shown as tiles: a radio group, moved through with the arrows.
import type { KeyboardEvent, ReactNode } from "react";
import { cx } from "../../components/cx";
import styles from "./welcome.module.css";

export interface Tile<T extends string> {
  value: T;
  testId: string;
  content: ReactNode;
}

export function Tiles<T extends string>({ label, value, options, onChange, className }: { label: string; value: T; options: Tile<T>[]; onChange: (value: T) => void; className?: string | undefined }) {
  // Nothing chosen yet: the group is still reached by Tab.
  const chosen = options.some((o) => o.value === value) ? value : options[0]?.value;
  const onKey = (event: KeyboardEvent<HTMLDivElement>) => {
    const step = event.key === "ArrowRight" || event.key === "ArrowDown" ? 1 : event.key === "ArrowLeft" || event.key === "ArrowUp" ? -1 : 0;
    if (!step) return;
    event.preventDefault();
    const next = (options.findIndex((o) => o.value === chosen) + step + options.length) % options.length;
    onChange(options[next]!.value);
    event.currentTarget.querySelectorAll<HTMLElement>("[role=radio]")[next]?.focus();
  };
  return (
    <div className={cx(styles.tiles, className)} role="radiogroup" aria-label={label} onKeyDown={onKey}>
      {options.map((option) => (
        <button
          key={option.value}
          type="button"
          role="radio"
          aria-checked={option.value === value}
          tabIndex={option.value === chosen ? 0 : -1}
          data-autofocus={option.value === chosen || undefined}
          data-testid={option.testId}
          className={styles.tile}
          onClick={() => onChange(option.value)}
        >
          {option.content}
        </button>
      ))}
    </div>
  );
}
