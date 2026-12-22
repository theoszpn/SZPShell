// The morning summary as text to keep: only what was recorded.
import type { ClaudeEvent, ClaudeSession, NightSummary } from "@szpshell/core/types";
import { t } from "../../../i18n";
import { elapsed, sessionDuration } from "./age";
import { summaryText } from "./events";
import { clockTime, sessionName } from "./words";

export function testLine(runs: NightSummary["testRuns"]): string {
  if (runs.total === 0) return t("claude.summary.noTests");
  const last = runs.lastPassed === null ? t("claude.unavailable") : t(runs.lastPassed ? "claude.summary.passed" : "claude.summary.failed");
  return t("claude.summary.testLine", { count: runs.total, last, time: runs.lastAt ? clockTime(runs.lastAt) : "" });
}

export function pauseLine(pause: NightSummary["pauses"][number]): string {
  return t(pause.reason === "limit" ? "claude.summary.pauseLimit" : "claude.summary.pauseIdle", {
    from: clockTime(pause.from),
    to: pause.to ? clockTime(pause.to) : t("claude.summary.notResumed"),
  });
}

/** Text from a session goes on one line, with what Markdown would read as markup escaped. */
const plain = (text: string) => text.replace(/\s+/g, " ").replace(/([\\`*_[\]<>#|])/g, "\\$1");

/** The session's duration, and the shorter figure up to the last thing recorded when it differs. */
export function durationLines(summary: NightSummary, now: number): { main: string; recorded: string | null } {
  const whole = sessionDuration(summary, now);
  const main = `${elapsed(whole)} (${clockTime(summary.startedAt)} → ${summary.endedAt ? clockTime(summary.endedAt) : t("claude.summary.open")})`;
  return { main, recorded: elapsed(summary.durationMs) === elapsed(whole) ? null : t("claude.summary.recorded", { time: elapsed(summary.durationMs) }) };
}

export function summaryMarkdown(summary: NightSummary, session: ClaudeSession, events: ClaudeEvent[] = [], now = Date.now()): string {
  const out: string[] = [];
  const code = (path: string) => `\`${path.replace(/[`\r\n]/g, "")}\``;
  const list = (title: string, items: string[], empty?: string) => {
    if (items.length === 0 && !empty) return;
    out.push("", `## ${title}`, "", ...(items.length ? items.map((i) => `- ${i}`) : [empty!]));
  };
  out.push(`# ${t("claude.summary.title", { name: plain(sessionName(session)) })}`, "", `${t("claude.summary.saw")}`, "");
  out.push(`- ${t("claude.summary.folder")}: ${code(session.folder)}`);
  const duration = durationLines(summary, now);
  out.push(`- ${t("claude.summary.duration")}: ${[duration.main, duration.recorded].filter(Boolean).join(", ")}`);
  out.push(`- ${t("claude.summary.ending")}: ${t(`claude.summary.ending.${summary.ending}`)}`);
  out.push(`- ${t("claude.summary.prompts")}: ${summary.prompts}`);
  out.push(`- ${t("claude.summary.subagents")}: ${summary.subagents.total} (${t("claude.summary.failedCount", { count: summary.subagents.failed })})`);
  out.push(`- ${t("claude.summary.tests")}: ${testLine(summary.testRuns)}`);
  out.push(`- ${t("claude.summary.compactions")}: ${summary.compactions}`);
  list(t("claude.summary.pauses"), summary.pauses.map(pauseLine));
  list(t("claude.summary.commits"), summary.commits.map((c) => `${c.hash} ${plain(c.subject)}`), t("claude.summary.noCommits"));
  list(t("claude.summary.files"), summary.files.map((f) => `${code(f.path)} (+${f.added ?? "?"} -${f.removed ?? "?"})`), t("claude.summary.noFiles"));
  list(t("claude.summary.refused"), summary.refused.map((r) => `${clockTime(r.time)} ${plain(summaryText("permission-denied", r, events))}`));
  list(t("claude.summary.questions"), summary.openQuestions.map((r) => `${clockTime(r.time)} ${plain(summaryText("question", r, events))}`));
  list(t("claude.summary.errors"), summary.errors.map((r) => `${clockTime(r.time)} ${plain(summaryText("error", r, events))}`));
  list(t("claude.summary.reports"), summary.reports.map(code));
  return `${out.join("\n")}\n`;
}
