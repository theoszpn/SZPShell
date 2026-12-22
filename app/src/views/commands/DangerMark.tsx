import type { DangerLevel } from "@szpshell/core/types";
import { OctagonAlert, TriangleAlert } from "lucide-react";
import { cx } from "../../components/cx";
import { t } from "../../i18n";
import styles from "./commands.module.css";

/** An icon and a word; nothing for a harmless command. */
export function DangerMark({ level }: { level: DangerLevel }) {
  if (level === "normal") return null;
  const Icon = level === "destructive" ? OctagonAlert : TriangleAlert;
  return (
    <span className={cx(styles.danger, level === "destructive" && styles.destructive)}>
      <Icon aria-hidden />
      {t(`commands.danger.${level}`)}
    </span>
  );
}
