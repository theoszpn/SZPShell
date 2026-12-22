import type { HTMLAttributes, ReactNode } from "react";
import { cx } from "./cx";
import styles from "./Surface.module.css";

export function Card({ className, padded = true, ...rest }: HTMLAttributes<HTMLDivElement> & { padded?: boolean }) {
  return <div className={cx(styles.card, padded && styles.padded, className)} {...rest} />;
}

/** Small label. */
export function Tag(props: { children: ReactNode; tone?: "neutral" | "accent" | "note" | "success" | "warning" | "danger" }) {
  return <span className={cx(styles.tag, styles[`tag-${props.tone ?? "neutral"}`])}>{props.children}</span>;
}

