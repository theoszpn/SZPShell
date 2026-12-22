// Cards only (SPEC 8.4.3): those that need the user first, each readable without scrolling inside.
import type { ClaudeSession } from "@szpshell/core/types";
import { Bot, ListChecks, SquareTerminal, Timer } from "lucide-react";
import { Button } from "../../components/Button";
import { cx } from "../../components/cx";
import { t } from "../../i18n";
import { middlePath } from "../../lib/paths";
import { useNow } from "../../lib/useNow";
import { showTerminal } from "./actions";
import { ContextValue } from "./Details";
import { ago, elapsed, sessionDuration } from "./model/age";
import { byAttention } from "./model/order";
import { headline, isStale, runningSubagents, sessionName } from "./model/words";
import { Requests } from "./Request";
import { DetailsButton, SessionActions } from "./SessionActions";
import { StateBadge } from "./StateBadge";
import styles from "./claude.module.css";

export function Dashboard({ sessions }: { sessions: ClaudeSession[] }) {
  return (
    <div className={styles.scroll}>
      <ul className={styles.cards} data-testid="claude-dashboard">
        {[...sessions].sort(byAttention).map((session) => (
          <Card key={session.id} session={session} />
        ))}
      </ul>
    </div>
  );
}

function Card({ session }: { session: ClaudeSession }) {
  const now = useNow(true);
  const stale = isStale(session, now);
  const running = runningSubagents(session);
  const tasks = session.tasks?.value ?? [];
  const about = [session.model?.value, session.effort?.value, session.mode ? t(`claude.mode.${session.mode.value}`) : null].filter(Boolean).join(" · ");
  return (
    <li className={cx(styles.card, session.state.value === "needs-you" && styles.asking)} data-testid="session-card" data-session={session.id}>
      <header className={styles.cardHead}>
        <StateBadge session={session} />
        <h2 title={sessionName(session)}>{sessionName(session)}</h2>
      </header>
      <p className={styles.quiet} title={session.folder}>
        {middlePath(session.folder, 48)}
      </p>
      {session.pending.length === 0 && (
        <p className={cx(styles.current, stale && styles.old)}>
          {headline(session)}
          {stale && <span className={styles.age}>{ago(session.now?.updatedAt ?? session.state.updatedAt, now)}</span>}
        </p>
      )}
      <Requests session={session} />
      {session.state.value === "starting" ? (
        session.terminalId && (
          <div className={styles.answers}>
            <Button size="s" icon={<SquareTerminal />} data-testid="open-terminal" onClick={() => showTerminal(session.id)}>
              {t("claude.request.openTerminal")}
            </Button>
          </div>
        )
      ) : session.source === "limited" ? (
        <p className={styles.limited}>{t("claude.limited")}</p>
      ) : (
        <>
          <p className={styles.message} title={session.lastMessage?.value}>
            {session.lastMessage?.value ?? t("claude.message.none")}
          </p>
          <dl className={styles.stats}>
            <div>
              <dt>
                <Bot aria-hidden />
                {t("claude.details.subagents")}
              </dt>
              <dd>{session.subagents.length === 0 ? "0" : t("claude.agents.ratio", { running, total: session.subagents.length })}</dd>
            </div>
            <div>
              <dt>
                <ListChecks aria-hidden />
                {t("claude.tasks.label")}
              </dt>
              <dd>{tasks.length === 0 ? "–" : `${tasks.filter((task) => task.state === "completed").length}/${tasks.length}`}</dd>
            </div>
            <div>
              <dt>{t("claude.context")}</dt>
              <dd>
                <ContextValue session={session} now={now} compact />
              </dd>
            </div>
            <div>
              <dt>
                <Timer aria-hidden />
                {t(session.endedAt === null ? "claude.openFor" : "claude.duration")}
              </dt>
              <dd>{elapsed(sessionDuration(session, now))}</dd>
            </div>
            <div>
              <dt>{t("claude.lines")}</dt>
              <dd>
                {session.linesAdded && (session.linesAdded.value || session.linesRemoved?.value) ? (
                  <>
                    <span className={styles.added}>+{session.linesAdded.value}</span> <span className={styles.removed}>−{session.linesRemoved?.value ?? 0}</span>
                  </>
                ) : session.linesAdded ? (
                  "0"
                ) : (
                  "–"
                )}
              </dd>
            </div>
          </dl>
          <p className={styles.about}>{about || t("claude.unavailable")}</p>
        </>
      )}
      <footer className={styles.cardFoot}>
        {session.terminalId && session.state.value !== "starting" && (
          <Button size="s" variant="ghost" icon={<SquareTerminal />} data-testid="card-terminal" onClick={() => showTerminal(session.id)}>
            {t("claude.action.terminal")}
          </Button>
        )}
        <DetailsButton session={session} />
        <SessionActions session={session} />
      </footer>
    </li>
  );
}
