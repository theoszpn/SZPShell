// Everything about the chosen session, at the right of the Sessions view.
import type { ClaudeSession } from "@szpshell/core/types";
import { PanelRightClose } from "lucide-react";
import { IconButton } from "../../components/Button";
import { t } from "../../i18n";
import { middlePath } from "../../lib/paths";
import { useClaude } from "../../state/claude";
import { Details } from "./Details";
import { headline, sessionName } from "./model/words";
import { Requests } from "./Request";
import { SessionActions } from "./SessionActions";
import { StateBadge } from "./StateBadge";
import styles from "./sessions.module.css";

export function DetailsPanel({ session }: { session: ClaudeSession }) {
  return (
    <aside className={styles.panel} aria-label={t("claude.details.label", { name: sessionName(session) })}>
      <header className={styles.panelHead} data-tone={session.state.value}>
        <div className={styles.panelTitle}>
          <h2 title={session.folder}>{sessionName(session)}</h2>
          <StateBadge session={session} />
          <IconButton size="s" label={t("claude.details.hide")} onClick={() => useClaude.getState().toggle("details")}>
            <PanelRightClose />
          </IconButton>
        </div>
        <p className={styles.quiet} title={session.folder}>
          {middlePath(session.folder, 44)}
        </p>
        <SessionActions session={session} />
      </header>
      <div className={styles.panelBody} tabIndex={0} aria-label={headline(session)}>
        <Details session={session}>
          <Requests session={session} />
        </Details>
      </div>
    </aside>
  );
}
