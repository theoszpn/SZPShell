// Reusable text blocks (style guide 3.17): callout, section heading, foldable detail.
import { ChevronRight, Info, TriangleAlert } from "lucide-react";
import type { ReactNode } from "react";
import { cx } from "./cx";
import styles from "./Text.module.css";

export function Callout(props: { children: ReactNode; tone?: "neutral" | "warning" }) {
  const Icon = props.tone === "warning" ? TriangleAlert : Info;
  return (
    <div className={cx(styles.callout, props.tone === "warning" && styles.warning)}>
      <Icon aria-hidden />
      <div>{props.children}</div>
    </div>
  );
}

export function SectionHeading(props: { children: ReactNode; id?: string }) {
  return (
    <h2 id={props.id} className={styles.heading}>
      {props.children}
    </h2>
  );
}

export function Foldable(props: { summary: ReactNode; children: ReactNode; open?: boolean }) {
  return (
    <details className={styles.foldable} open={props.open}>
      <summary>
        <ChevronRight aria-hidden />
        {props.summary}
      </summary>
      <div className={styles.foldableBody}>{props.children}</div>
    </details>
  );
}
