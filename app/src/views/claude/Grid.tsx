// One to four real terminals, each with one line that says how it goes (SPEC 8.4.1).
import type { ClaudeSession } from "@szpshell/core/types";
import { Bot, TriangleAlert } from "lucide-react";
import { useEffect } from "react";
import { cx } from "../../components/cx";
import { t } from "../../i18n";
import { useNow } from "../../lib/useNow";
import { useClaude } from "../../state/claude";
import { useTerminals } from "../../state/terminals";
import { showTerminal } from "./actions";
import { MiniCard } from "./MiniCard";
import { ago } from "./model/age";
import { byAttention, gridSlots } from "./model/order";
import { headline, isStale, runningSubagents, sessionName } from "./model/words";
import { SessionTerminal } from "./SessionTerminal";
import { StateBadge } from "./StateBadge";
import styles from "./claude.module.css";

export function Grid({ sessions }: { sessions: ClaudeSession[] }) {
  const infos = useTerminals((s) => s.infos);
  const stored = useClaude((s) => s.slots);
  const setSlots = useClaude((s) => s.setSlots);
  const selected = useClaude((s) => s.selected);
  const select = useClaude((s) => s.select);
  const slots = gridSlots(sessions, stored, (s) => s.terminalId !== null && infos[s.terminalId] !== undefined);
  const key = slots.join(",");
  useEffect(() => {
    if (key !== stored.join(",")) setSlots(slots);
  }, [key]); // eslint-disable-line

  const shown = slots.flatMap((id) => sessions.find((s) => s.id === id) ?? []);
  const others = sessions.filter((s) => !slots.includes(s.id)).sort(byAttention);

  return (
    <div className={styles.gridView}>
      {shown.length > 0 && (
        <div className={styles.grid} data-count={shown.length} data-testid="claude-grid">
          {shown.map((session) => (
            <div
              key={session.id}
              className={cx(styles.cell, session.state.value === "needs-you" && styles.asking, selected === session.id && styles.chosen)}
              data-testid="grid-cell"
              data-session={session.id}
              onPointerDownCapture={() => select(session.id)}
              onFocusCapture={() => select(session.id)}
            >
              <SessionTerminal terminalId={session.terminalId!} name={sessionName(session)} />
              <Line session={session} />
            </div>
          ))}
        </div>
      )}
      {others.length > 0 && (
        <div className={cx(styles.side, shown.length === 0 && styles.sideOnly)}>
          {others.map((session) => (
            <MiniCard key={session.id} session={session} />
          ))}
        </div>
      )}
    </div>
  );
}

function Line({ session }: { session: ClaudeSession }) {
  const now = useNow(true);
  const stale = isStale(session, now);
  const agents = runningSubagents(session);
  const context = session.context ? Math.round(session.context.value) : null;
  return (
    <button type="button" className={styles.line} data-testid="grid-line" title={t("claude.grid.open", { name: sessionName(session) })} onClick={() => showTerminal(session.id)}>
      <StateBadge session={session} short />
      <strong className={styles.lineName}>{sessionName(session)}</strong>
      <span className={cx(styles.lineText, stale && styles.old)}>
        {headline(session)}
        {stale && <span className={styles.age}>{ago(session.now?.updatedAt ?? session.state.updatedAt, now)}</span>}
      </span>
      {agents > 0 && (
        <span className={styles.lineFact} title={t("claude.agents.running", { count: agents })}>
          <Bot aria-hidden />
          {agents}
        </span>
      )}
      <span className={cx(styles.lineFact, context !== null && context > 80 && styles.warn)} title={t("claude.context")}>
        {context !== null && context > 80 && <TriangleAlert aria-label={t("claude.context.high")} />}
        {context === null ? "–" : `${context}%`}
      </span>
      {session.model && <span className={cx(styles.lineFact, styles.lineModel)}>{session.model.value}</span>}
    </button>
  );
}
