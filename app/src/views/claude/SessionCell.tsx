// One session of the Sessions view: a line that says who and how, then its terminal, and the shell
// opened beside it when there is one.
import type { ClaudeSession } from "@szpshell/core/types";
import { Bot, PinOff, SquareTerminal, TriangleAlert } from "lucide-react";
import { useState } from "react";
import { Button, IconButton } from "../../components/Button";
import { cx } from "../../components/cx";
import { SplitPane } from "../../components/SplitPane";
import { t } from "../../i18n";
import { useNow } from "../../lib/useNow";
import { useElementWidth } from "../../lib/useElementWidth";
import { useClaude } from "../../state/claude";
import { openBeside, setBesideRatio } from "../../state/companion";
import { useTerminals } from "../../state/terminals";
import { Companion } from "./Companion";
import { ago } from "./model/age";
import { isSilent } from "./model/bridge";
import { headline, isStale, runningSubagents, sessionName } from "./model/words";
import { Requests } from "./Request";
import { SessionTerminal } from "./SessionTerminal";
import { StateBadge } from "./StateBadge";
import shared from "./claude.module.css";
import styles from "./sessions.module.css";

export function SessionCell({ session, chosen, several }: { session: ClaudeSession; chosen: boolean; several: boolean }) {
  const terminal = useTerminals((s) => (session.terminalId && s.infos[session.terminalId] ? session.terminalId : null));
  const beside = useClaude((s) => s.beside[session.id]);
  const details = useClaude((s) => s.details);
  const name = sessionName(session);
  // The keyboard stays where the user last put it: in the session or in the shell beside it.
  const [wasInBeside, setInBeside] = useState(false);
  // Once the shell is closed, the keyboard is the session's again.
  const inBeside = wasInBeside && beside !== undefined;
  // An answerable request is answered on its card: keys must not land in the terminal by habit.
  const asking = Boolean(session.pending[0]?.answerable);

  const select = (event: React.SyntheticEvent) => {
    if ((event.target as Element).closest("[data-no-select]")) return;
    useClaude.getState().select(session.id);
  };

  const screen = terminal ? (
    <div className={styles.side} onPointerDownCapture={() => setInBeside(false)} onFocusCapture={() => setInBeside(false)}>
      <SessionTerminal key={terminal} terminalId={terminal} name={name} focus={chosen && !inBeside && !asking} />
    </div>
  ) : (
    <div className={shared.noTerminal}>
      <p>{t(isSilent(session) ? "claude.head.bridgeOff" : session.source === "limited" ? "claude.limited" : "claude.terminal.gone")}</p>
      {/* With the details put away, what is asked must still be answerable. */}
      {!details && <Requests session={session} />}
    </div>
  );

  return (
    <div
      className={cx(styles.cell, session.state.value === "needs-you" && styles.asking, chosen && styles.chosen)}
      data-testid="session-cell"
      data-session={session.id}
      aria-current={chosen || undefined}
      onPointerDownCapture={select}
      onFocusCapture={select}
    >
      <Head session={session} several={several} canOpen={chosen && terminal !== null && !beside} onBeside={() => (setInBeside(true), void openBeside(session))} />
      <div className={styles.cellBody}>
        {beside ? (
          <Split
            sessionId={session.id}
            ratio={beside.ratio}
            left={screen}
            right={<Companion session={session} terminalId={beside.terminalId} active={chosen && inBeside} onUse={() => setInBeside(true)} />}
          />
        ) : (
          screen
        )}
      </div>
    </div>
  );
}

function Split({ sessionId, ratio, left, right }: { sessionId: string; ratio: number; left: React.ReactNode; right: React.ReactNode }) {
  const [box, width] = useElementWidth<HTMLDivElement>();
  return (
    <div ref={box} className={styles.split}>
      {width > 0 && <SplitPane left={left} right={right} size={width * ratio} min={width * 0.25} max={width * 0.75} label={t("claude.beside.resize")} onSizeChange={(size) => setBesideRatio(sessionId, size / width)} />}
    </div>
  );
}

function Head({ session, several, canOpen, onBeside }: { session: ClaudeSession; several: boolean; canOpen: boolean; onBeside: () => void }) {
  const now = useNow(true);
  const stale = isStale(session, now);
  const agents = runningSubagents(session);
  const context = session.context ? Math.round(session.context.value) : null;
  const high = context !== null && context > 80;
  const name = sessionName(session);
  return (
    <header className={styles.head} data-testid="cell-header">
      <StateBadge session={session} short />
      <strong className={styles.name} title={session.folder}>
        {name}
      </strong>
      <span className={cx(styles.text, stale && shared.old)}>
        {headline(session)}
        {stale && <span className={shared.age}>{ago(session.now?.updatedAt ?? session.state.updatedAt, now)}</span>}
      </span>
      {agents > 0 && (
        <span className={styles.fact} title={t("claude.agents.running", { count: agents })}>
          <Bot aria-hidden />
          {agents}
        </span>
      )}
      {context !== null && (
        <span className={cx(styles.fact, high && shared.warn)} title={t("claude.context")}>
          {high && <TriangleAlert aria-label={t("claude.context.high")} />}
          {context}%
        </span>
      )}
      {session.model && <span className={cx(styles.fact, styles.model)}>{session.model.value}</span>}
      <span className={styles.headActions} data-no-select>
        {canOpen && (
          <Button size="s" variant="ghost" icon={<SquareTerminal />} data-testid="session-terminal-beside" aria-label={t("claude.beside.open")} title={t("claude.beside.openHint")} onClick={onBeside}>
            <span className={styles.besideWord}>{t("claude.beside.open")}</span>
          </Button>
        )}
        {several && (
          <IconButton size="s" label={t("claude.unpin", { name })} data-testid="cell-unpin" onClick={() => useClaude.getState().unpin(session.id)}>
            <PinOff />
          </IconButton>
        )}
      </span>
    </header>
  );
}
