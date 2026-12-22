// Feedback and small display pieces: Skeleton, Progress, EmptyState, ErrorState, Kbd, StatTile.
import type { ReactNode } from "react";
import { cx } from "./cx";
import styles from "./Feedback.module.css";

export function Skeleton(props: { lines?: number; block?: boolean }) {
  if (props.block) return <div className={cx(styles.skeleton, styles.block)} aria-hidden />;
  return (
    <div className={styles.skeletonGroup} aria-hidden>
      {Array.from({ length: props.lines ?? 3 }, (_, i) => (
        <div key={i} className={styles.skeleton} style={{ width: `${[92, 78, 85, 60][i % 4]}%` }} />
      ))}
    </div>
  );
}

/** Indeterminate when `value` (0 to 1) is undefined. */
export function Progress(props: { value?: number; label: string }) {
  return (
    <div className={styles.progress} role="progressbar" aria-label={props.label} aria-valuenow={props.value} aria-valuemin={0} aria-valuemax={1}>
      <span
        className={cx(styles.bar, props.value === undefined && styles.indeterminate)}
        style={props.value === undefined ? undefined : { width: `${Math.round(props.value * 100)}%` }}
      />
    </div>
  );
}

export function EmptyState(props: { icon?: ReactNode; title: ReactNode; children?: ReactNode; action?: ReactNode }) {
  return (
    <div className={styles.state}>
      {props.icon && <div className={styles.stateIcon}>{props.icon}</div>}
      <p className={styles.stateTitle}>{props.title}</p>
      {props.children && <p className={styles.stateBody}>{props.children}</p>}
      {props.action}
    </div>
  );
}

export function ErrorState(props: { title: ReactNode; children?: ReactNode; action?: ReactNode }) {
  return (
    <div className={cx(styles.state, styles.error)} role="alert">
      <p className={styles.stateTitle}>{props.title}</p>
      {props.children && <p className={styles.stateBody}>{props.children}</p>}
      {props.action}
    </div>
  );
}

export function Kbd(props: { children: ReactNode }) {
  return <kbd className={styles.kbd}>{props.children}</kbd>;
}

/** A number with its label. */
export function StatTile(props: { label: ReactNode; value: ReactNode; hint?: ReactNode }) {
  return (
    <div className={styles.tile}>
      <span className={styles.tileLabel}>{props.label}</span>
      <span className={styles.tileValue}>{props.value}</span>
      {props.hint && <span className={styles.tileHint}>{props.hint}</span>}
    </div>
  );
}
