import type { ReactNode } from "react";
import { cx } from "./cx";
import styles from "./Toast.module.css";

export function Toast(props: { children: ReactNode; tone?: "neutral" | "success" | "danger"; action?: ReactNode }) {
  return (
    <div className={cx(styles.toast, styles[`toast-${props.tone ?? "neutral"}`])} role="status">
      <span>{props.children}</span>
      {props.action}
    </div>
  );
}
