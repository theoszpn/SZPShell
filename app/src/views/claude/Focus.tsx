// One session large, its details beside it, the others within reach (SPEC 8.4.2).
import type { ClaudeSession } from "@szpshell/core/types";
import { useTerminals } from "../../state/terminals";
import { useClaude } from "../../state/claude";
import { Details } from "./Details";
import { MiniCard } from "./MiniCard";
import { byAttention } from "./model/order";
import { isSilent } from "./model/bridge";
import { headline, sessionName } from "./model/words";
import { Requests } from "./Request";
import { SessionActions } from "./SessionActions";
import { SessionTerminal } from "./SessionTerminal";
import { StateBadge } from "./StateBadge";
import { t } from "../../i18n";
import { middlePath } from "../../lib/paths";
import styles from "./claude.module.css";

export function Focus({ sessions }: { sessions: ClaudeSession[] }) {
  const selected = useClaude((s) => s.selected);
  const session = sessions.find((s) => s.id === selected) ?? [...sessions].sort(byAttention)[0]!;
  const terminal = useTerminals((s) => (session.terminalId && s.infos[session.terminalId] ? session.terminalId : null));
  // Stable order: cards must not move under the pointer when another one is chosen.
  const others = sessions.filter((s) => s.id !== session.id).sort(byAttention);
  return (
    <div className={styles.focus} data-testid="claude-focus">
      <div className={styles.focusMain}>
        {terminal ? (
          <div className={styles.cell}>
            <SessionTerminal key={terminal} terminalId={terminal} name={sessionName(session)} focus={session.pending.length === 0 || !session.pending[0]!.answerable} />
          </div>
        ) : (
          <div className={styles.noTerminal}>
            <p>{t(isSilent(session) ? "claude.head.bridgeOff" : session.source === "limited" ? "claude.limited" : "claude.terminal.gone")}</p>
          </div>
        )}
        {others.length > 0 && (
          <div className={styles.strip}>
            {others.map((each) => (
              <MiniCard key={each.id} session={each} />
            ))}
          </div>
        )}
      </div>
      <aside className={styles.panel} aria-label={t("claude.details.label", { name: sessionName(session) })}>
        <header className={styles.panelHead}>
          <div className={styles.panelTitle}>
            <h2 title={session.folder}>{sessionName(session)}</h2>
            <StateBadge session={session} />
          </div>
          <p className={styles.quiet} title={session.folder}>
            {middlePath(session.folder, 44)}
          </p>
          <SessionActions session={session} />
        </header>
        <div className={styles.panelBody} tabIndex={0} aria-label={headline(session)}>
          <Details key={session.id} session={session}>
            <Requests session={session} />
          </Details>
        </div>
      </aside>
    </div>
  );
}
