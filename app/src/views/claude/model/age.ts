// Old data must not look current: every value can say how long ago it was learnt.
import { t } from "../../../i18n";

/** A value of a working session that has had no news for this long is shown as old. */
export const STALE_AFTER = 60_000;

/** "5 min ago", or null under a minute. */
export function ago(updatedAt: number, now: number): string | null {
  const ms = now - updatedAt;
  if (ms < STALE_AFTER) return null;
  const minutes = Math.floor(ms / 60_000);
  if (minutes < 60) return t("claude.ago.minutes", { count: minutes });
  const hours = Math.floor(minutes / 60);
  if (hours < 24) return t("claude.ago.hours", { count: hours });
  return t("claude.ago.days", { count: Math.floor(hours / 24) });
}

/** `42 s`, `14 min`, `2 h 05`: for elapsed times, where seconds stop mattering. */
export function elapsed(ms: number): string {
  const seconds = Math.max(0, Math.floor(ms / 1000));
  if (seconds < 60) return `${seconds}\u00a0s`;
  const minutes = Math.floor(seconds / 60);
  if (minutes < 60) return `${minutes}\u00a0min`;
  return `${Math.floor(minutes / 60)}\u00a0h ${String(minutes % 60).padStart(2, "0")}`;
}

/** How long a session has run, the one figure every screen shows: to its end, or until now while open. */
export function sessionDuration(session: { startedAt: number; endedAt: number | null }, now: number): number {
  return Math.max(0, (session.endedAt ?? now) - session.startedAt);
}
