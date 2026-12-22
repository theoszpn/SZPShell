// The account's plan limits, shown once for the whole view (SPEC 8.5), with the age of the figures.
import type { ClaudeLimit } from "@szpshell/core/types";
import { cx } from "../../components/cx";
import { currentLanguage, t } from "../../i18n";
import { useNow } from "../../lib/useNow";
import { useClaude } from "../../state/claude";
import { ago } from "./model/age";
import { clockTime } from "./model/words";
import styles from "./claude.module.css";

const STALE = 5 * 60_000;

function resetText(at: number, now: number): string {
  if (at - now < 20 * 3_600_000) return t("claude.limits.resets", { time: clockTime(at) });
  const day = new Intl.DateTimeFormat(currentLanguage(), { weekday: "short" }).format(at);
  return t("claude.limits.resetsDay", { day, time: clockTime(at) });
}

function Meter({ label, limit, now }: { label: string; limit: ClaudeLimit | null; now: number }) {
  if (!limit) {
    return (
      <span className={styles.meter}>
        <strong>{label}</strong>
        <span className={styles.quiet}>{t("claude.unavailable")}</span>
      </span>
    );
  }
  // A limit whose reset time has passed says nothing about now.
  const past = limit.resetsAt !== null && limit.resetsAt <= now;
  const used = Math.round(limit.usedPercent);
  const level = used >= 100 ? styles.full : used >= 80 ? styles.high : undefined;
  return (
    <span className={cx(styles.meter, past && styles.old)}>
      <strong>{label}</strong>
      <span className={styles.track} role="meter" aria-label={label} aria-valuenow={used} aria-valuemin={0} aria-valuemax={100}>
        <span className={cx(styles.fill, level)} style={{ width: `${used}%` }} />
      </span>
      <span className={styles.number}>{used}%</span>
      {limit.resetsAt !== null && <span className={styles.quiet}>{past ? t("claude.limits.passed") : resetText(limit.resetsAt, now)}</span>}
    </span>
  );
}

export function Limits() {
  const limits = useClaude((s) => s.limits);
  const now = useNow(true);
  if (!limits) {
    return (
      <div className={styles.limits} data-testid="claude-limits">
        <span className={styles.quiet}>{t("claude.limits.none")}</span>
      </div>
    );
  }
  const updated = t("claude.limits.updated", { age: ago(limits.updatedAt, now) ?? t("claude.ago.now") });
  const old = now - limits.updatedAt > STALE;
  return (
    <div className={styles.limits} data-testid="claude-limits" role="group" aria-label={t("claude.limits.label")} title={updated}>
      <Meter label={t("claude.limits.five")} limit={limits.value.fiveHour} now={now} />
      <Meter label={t("claude.limits.seven")} limit={limits.value.sevenDay} now={now} />
      {/* Said on screen only once the figures are old; always in the tooltip. */}
      {old && <span className={styles.quiet}>{updated}</span>}
    </div>
  );
}
