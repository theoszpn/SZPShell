// The morning summary (SPEC 8.7): what SZPShell saw, without any judgement.
import type { NightSummary } from "@szpshell/core/types";
import { Copy } from "lucide-react";
import { useEffect, useState, type ReactNode } from "react";
import { Button } from "../../components/Button";
import { Skeleton } from "../../components/Feedback";
import { Modal } from "../../components/Modal";
import { t } from "../../i18n";
import { middlePath } from "../../lib/paths";
import { useNow } from "../../lib/useNow";
import { platform } from "../../platform";
import { useClaude } from "../../state/claude";
import { mustSucceed } from "../../state/attempt";
import { copyText } from "./actions";
import { summaryText } from "./model/events";
import { durationLines, pauseLine, summaryMarkdown, testLine } from "./model/markdown";
import { clockTime, sessionName } from "./model/words";
import styles from "./dialogs.module.css";

export function Summary({ sessionId, onClose }: { sessionId: string; onClose: () => void }) {
  const session = useClaude((s) => s.sessions[sessionId]);
  const [summary, setSummary] = useState<NightSummary | "failed" | null>(null);
  // The events give the summary's lines their words in the language on screen.
  const events = useClaude((s) => s.events[sessionId]) ?? [];
  const now = useNow(true);
  useEffect(() => void useClaude.getState().loadEvents(sessionId), [sessionId]);
  useEffect(() => {
    platform.claude.summary(sessionId).then(
      (found) => setSummary(found ?? "failed"),
      () => setSummary("failed"),
    );
  }, [sessionId]);
  if (!session) return null;

  const report = (path: string) =>
    mustSucceed(
      platform.files.openInEditor(path).then((done) => done || platform.files.open(path)),
      "claude.summary.noOpen",
    );
  const list = (title: string, items: ReactNode[], empty?: string) =>
    items.length === 0 && !empty ? null : (
      <section>
        <h3>{title}</h3>
        {items.length === 0 ? (
          <p className={styles.muted}>{empty}</p>
        ) : (
          <ul>
            {items.map((item, i) => (
              <li key={i}>{item}</li>
            ))}
          </ul>
        )}
      </section>
    );

  return (
    <Modal
      title={t("claude.summary.title", { name: sessionName(session) })}
      onClose={onClose}
      testId="night-summary"
      footer={
        typeof summary === "object" && summary ? (
          <>
            <Button onClick={onClose}>{t("action.close")}</Button>
            <Button variant="primary" icon={<Copy />} data-testid="copy-markdown" onClick={() => copyText(summaryMarkdown(summary, session, events, now), t("claude.copied"))}>
              {t("claude.summary.copy")}
            </Button>
          </>
        ) : undefined
      }
    >
      {summary === null && <Skeleton lines={8} />}
      {summary === "failed" && <p role="alert">{t("claude.summary.unavailable")}</p>}
      {typeof summary === "object" && summary && (
        <div className={styles.summary}>
          <p className={styles.muted}>{t("claude.summary.saw")}</p>
          <dl>
            <dt>{t("claude.summary.duration")}</dt>
            <dd>
              {durationLines(summary, now).main}
              {durationLines(summary, now).recorded && <span className={styles.muted}> · {durationLines(summary, now).recorded}</span>}
            </dd>
            <dt>{t("claude.summary.ending")}</dt>
            <dd>{t(`claude.summary.ending.${summary.ending}`)}</dd>
            <dt>{t("claude.summary.tests")}</dt>
            <dd>{testLine(summary.testRuns)}</dd>
            <dt>{t("claude.summary.subagents")}</dt>
            <dd>
              {summary.subagents.total} ({t("claude.summary.failedCount", { count: summary.subagents.failed })})
            </dd>
            <dt>{t("claude.summary.prompts")}</dt>
            <dd>{summary.prompts}</dd>
            <dt>{t("claude.summary.compactions")}</dt>
            <dd>{summary.compactions}</dd>
          </dl>
          {list(t("claude.summary.reports"), summary.reports.map((path) => (
            <Button size="s" onClick={() => report(path)} title={path} data-testid="open-report">
              {middlePath(path, 56)}
            </Button>
          )))}
          {list(t("claude.summary.questions"), summary.openQuestions.map((q) => `${clockTime(q.time)} ${summaryText("question", q, events)}`))}
          {list(t("claude.summary.errors"), summary.errors.map((q) => `${clockTime(q.time)} ${summaryText("error", q, events)}`))}
          {list(t("claude.summary.refused"), summary.refused.map((q) => `${clockTime(q.time)} ${summaryText("permission-denied", q, events)}`))}
          {list(t("claude.summary.pauses"), summary.pauses.map(pauseLine))}
          {list(t("claude.summary.commits"), summary.commits.map((c) => (
            <>
              <code>{c.hash}</code> {c.subject}
            </>
          )), t("claude.summary.noCommits"))}
          {list(t("claude.summary.files"), summary.files.map((f) => (
            <span title={f.path}>
              {middlePath(f.path, 52)} <span className={styles.muted}>+{f.added ?? "?"} −{f.removed ?? "?"}</span>
            </span>
          )), t("claude.summary.noFiles"))}
        </div>
      )}
    </Modal>
  );
}
