// Small choice controls: Segmented, Switch, Checkbox.
import type { ReactNode } from "react";
import { cx } from "./cx";
import styles from "./Choice.module.css";

export interface Option<T extends string> {
  value: T;
  label: ReactNode;
  disabled?: boolean;
}

/** Arrow keys move the choice, as in a native radio group. */
function moveWithArrows<T extends string>(event: React.KeyboardEvent<HTMLButtonElement>, options: Option<T>[], value: T, onChange: (value: T) => void) {
  const step = event.key === "ArrowRight" || event.key === "ArrowDown" ? 1 : event.key === "ArrowLeft" || event.key === "ArrowUp" ? -1 : 0;
  if (!step) return;
  event.preventDefault();
  const enabled = options.filter((o) => !o.disabled);
  const at = enabled.findIndex((o) => o.value === value);
  const next = enabled[(at + step + enabled.length) % enabled.length];
  if (!next) return;
  onChange(next.value);
  event.currentTarget.parentElement?.querySelectorAll<HTMLButtonElement>("[role=radio]")[options.indexOf(next)]?.focus();
}

export function Segmented<T extends string>(props: { options: Option<T>[]; value: T; onChange: (value: T) => void; label: string; size?: "s" | "m" }) {
  const index = Math.max(0, props.options.findIndex((o) => o.value === props.value));
  return (
    <div
      className={cx(styles.segmented, props.size === "s" && styles.small)}
      role="radiogroup"
      aria-label={props.label}
      style={{ "--count": props.options.length, "--index": index } as React.CSSProperties}
    >
      <span className={styles.thumb} aria-hidden />
      {props.options.map((option) => (
        <button
          key={option.value}
          type="button"
          role="radio"
          tabIndex={option.value === props.value ? 0 : -1}
          onKeyDown={(event) => moveWithArrows(event, props.options, props.value, props.onChange)}
          aria-checked={option.value === props.value}
          disabled={option.disabled}
          className={styles.segment}
          onClick={() => props.onChange(option.value)}
        >
          {option.label}
        </button>
      ))}
    </div>
  );
}

export function Switch(props: { checked: boolean; onChange: (checked: boolean) => void; label: ReactNode; disabled?: boolean }) {
  return (
    <label className={styles.row}>
      <button
        type="button"
        role="switch"
        aria-checked={props.checked}
        disabled={props.disabled}
        className={styles.switch}
        onClick={() => props.onChange(!props.checked)}
      >
        <span className={styles.knob} />
      </button>
      <span>{props.label}</span>
    </label>
  );
}

export function Checkbox(props: { checked: boolean; onChange: (checked: boolean) => void; label: ReactNode; disabled?: boolean }) {
  return (
    <label className={styles.row}>
      <input
        type="checkbox"
        className={styles.checkbox}
        checked={props.checked}
        disabled={props.disabled}
        onChange={(event) => props.onChange(event.target.checked)}
      />
      <span>{props.label}</span>
    </label>
  );
}
