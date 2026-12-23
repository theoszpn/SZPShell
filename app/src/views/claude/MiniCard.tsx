// A session in the strip: who, how, and what it is doing. The chosen one is marked. A click shows it
// (in the chosen cell when it is not on screen), the pin keeps it beside the others.
import type { ClaudeSession } from "@szpshell/core/types";
import { Pin, PinOff, SquareTerminal } from "lucide-react";
import { IconButton } from "../../components/Button";
import { cx } from "../../components/cx";
import { t } from "../../i18n";
import { useClaude } from "../../state/claude";
import { isBusy, useTerminals } from "../../state/terminals";
import { isSilent } from "./model/bridge";
import { headline, sessionName } from "./model/words";
import { StateBadge } from "./StateBadge";
import shared from "./claude.module.css";
import styles from "./sessions.module.css";

interface Props {
  session: ClaudeSession;
  current: boolean;
  /** On screen now, in one of the cells. */
  shown: boolean;
  several: boolean;
  full: boolean;
}

export function MiniCard({ session, current, shown, several, full }: Props) {
  const name = sessionName(session);
  const removable = shown && several;
  const live = useTerminals((s) => session.terminalId !== null && s.infos[session.terminalId] !== undefined);
  const besideId = useClaude((s) => s.beside[session.id]?.terminalId);
  // Off screen, a command in the shell beside would otherwise go unnoticed.
  const running = useTerminals((s) => !shown && besideId !== undefined && isBusy(s.infos[besideId]));
  return (
    <div className={cx(styles.mini, session.state.value === "needs-you" && styles.asking, current && styles.current)}>
      <button type="button" className={styles.miniMain} data-testid="mini-card" data-session={session.id} aria-current={current || undefined} onClick={() => useClaude.getState().select(session.id)}>
        <span className={styles.miniHead}>
          <strong>{name}</strong>
          {running && (
            <span className={styles.running} role="img" aria-label={t("claude.beside.running")} title={t("claude.beside.running")} data-testid="beside-running">
              <SquareTerminal aria-hidden />
            </span>
          )}
          <StateBadge session={session} short />
        </span>
        <span className={styles.miniText}>{headline(session)}</span>
        {session.source === "limited" && !isSilent(session) && <span className={shared.quiet}>{t("claude.outside")}</span>}
      </button>
      {/* The only session on screen has nothing to leave. */}
      {(removable || (!shown && live)) && (
        <IconButton
          size="s"
          className={styles.pin}
          label={removable ? t("claude.unpin", { name }) : full ? t("claude.pin.full") : t("claude.pin", { name })}
          data-testid="mini-pin"
          data-session={session.id}
          disabled={!removable && full}
          onClick={() => (removable ? useClaude.getState().unpin(session.id) : useClaude.getState().pin(session.id))}
        >
          {removable ? <PinOff /> : <Pin />}
        </IconButton>
      )}
    </div>
  );
}
