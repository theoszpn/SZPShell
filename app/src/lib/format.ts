import { currentLanguage, t } from "../i18n";

/** `12 s`, `3 min 05`, `2 h 14`. */
export function duration(ms: number): string {
  const seconds = Math.max(0, Math.floor(ms / 1000));
  if (seconds < 60) return `${seconds}\u00a0s`;
  const minutes = Math.floor(seconds / 60);
  if (minutes < 60) return `${minutes}\u00a0min ${String(seconds % 60).padStart(2, "0")}`;
  return `${Math.floor(minutes / 60)}\u00a0h ${String(minutes % 60).padStart(2, "0")}`;
}

export function when(time: number, now = Date.now()): string {
  const locale = currentLanguage();
  const clock = new Intl.DateTimeFormat(locale, { hour: "2-digit", minute: "2-digit" }).format(time);
  const day = (value: number) => new Date(value).toDateString();
  if (day(time) === day(now)) return t("start.today", { time: clock });
  if (day(time) === day(now - 86_400_000)) return t("start.yesterday", { time: clock });
  return t("start.on", { date: new Intl.DateTimeFormat(locale, { day: "numeric", month: "long" }).format(time), time: clock });
}

export function bytes(value: number): string {
  const units = ["byte", "kilobyte", "megabyte", "gigabyte"] as const;
  const index = value < 1 ? 0 : Math.min(units.length - 1, Math.floor(Math.log(value) / Math.log(1024)));
  return new Intl.NumberFormat(currentLanguage(), { style: "unit", unit: units[index], unitDisplay: "short", maximumFractionDigits: 1 }).format(value / 1024 ** index);
}

/** Grouped as the interface language writes it ("10 000" in French), not as the system does. */
export const grouped = (value: number): string => value.toLocaleString(currentLanguage());
