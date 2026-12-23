// A session that is not on screen as a terminal: who, how, and what it is doing.
import type { ClaudeSession } from "@szpshell/core/types";
import { cx } from "../../components/cx";
import { t } from "../../i18n";
import { useClaude } from "../../state/claude";
import { useUi } from "../../state/ui";
import { hasTerminal, showInGrid } from "./actions";
import { isSilent } from "./model/bridge";
import { headline, sessionName } from "./model/words";
import { StateBadge } from "./StateBadge";
import styles from "./claude.module.css";

export function MiniCard({ session }: { session: ClaudeSession }) {
  const mode = useClaude((s) => s.mode);
  const view = useUi((s) => s.view);
  const choose = () => {
    // In the grid a card takes a place among the terminals; in focus it becomes the large one.
    if (mode === "grid" && view === "claude" && hasTerminal(session)) showInGrid(session.id);
    else if (mode === "grid") useClaude.getState().openDialog({ type: "details", sessionId: session.id });
    else useClaude.getState().select(session.id);
  };
  return (
    <button type="button" className={cx(styles.mini, session.state.value === "needs-you" && styles.asking)} data-testid="mini-card" data-session={session.id} onClick={choose}>
      <span className={styles.miniHead}>
        <strong>{sessionName(session)}</strong>
        <StateBadge session={session} short />
      </span>
      <span className={styles.miniText}>{headline(session)}</span>
      {session.source === "limited" && !isSilent(session) && <span className={styles.quiet}>{t("claude.outside")}</span>}
    </button>
  );
}
