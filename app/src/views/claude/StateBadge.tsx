// SPEC 8.3: one vocabulary for the states, used everywhere. Each has its icon, its word and its colour.
import type { ClaudeSession, ClaudeState } from "@szpshell/core/types";
import { CircleCheck, CircleDashed, CircleHelp, CircleSlash, CircleX, Hand, Hourglass, LoaderCircle, type LucideIcon } from "lucide-react";
import { cx } from "../../components/cx";
import { t } from "../../i18n";
import { isSilent } from "./model/bridge";
import { clockTime } from "./model/words";
import styles from "./claude.module.css";

export const STATE_ICONS: Record<ClaudeState, LucideIcon> = {
  starting: CircleDashed,
  "needs-you": Hand,
  working: LoaderCircle,
  "waiting-limit": Hourglass,
  done: CircleCheck,
  error: CircleX,
  ended: CircleSlash,
};

export const STATES = Object.keys(STATE_ICONS) as ClaudeState[];

export function stateWord(state: ClaudeState): string {
  return t(`claude.state.${state}`);
}

/** `short` keeps the word only; otherwise a waiting session also says when its limit resets. */
export function StateBadge({ session, short, stale }: { session: ClaudeSession; short?: boolean; stale?: boolean }) {
  const state = session.state.value;
  const silent = isSilent(session);
  const Icon = silent ? CircleHelp : STATE_ICONS[state];
  const reason = state === "needs-you" && session.waitingReason && session.waitingReason !== "input" ? t(`claude.reason.${session.waitingReason}`) : null;
  return (
    <span className={cx(styles.badge, styles[`state-${state}`], stale && styles.old)} data-state={state}>
      <Icon aria-hidden />
      <span>{silent ? t("claude.state.noInfo") : stateWord(state)}</span>
      {!short && reason && <span className={styles.badgeMore}>{reason}</span>}
      {!short && state === "waiting-limit" && session.limitResetsAt && <span className={styles.badgeMore}>{clockTime(session.limitResetsAt)}</span>}
    </span>
  );
}
