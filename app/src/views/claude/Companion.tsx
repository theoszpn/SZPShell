// The shell beside a session: a full pane with its input box and blocks, as on the Terminals page, but
// belonging to the session rather than to a workspace.
import type { ClaudeSession, TerminalInfo } from "@szpshell/core/types";
import { GitBranch, Search, Type, WandSparkles, X } from "lucide-react";
import { IconButton } from "../../components/Button";
import { cx } from "../../components/cx";
import { t } from "../../i18n";
import { cleanTitle } from "../../lib/sanitize";
import { platform } from "../../platform";
import { besidePane, closeBeside, restartBeside } from "../../state/companion";
import { useSurface } from "../../state/settings";
import { useTerminals } from "../../state/terminals";
import { useUi } from "../../state/ui";
import { goTo } from "../../terminal/goTo";
import { LivePane } from "../../terminal/LivePane";
import { KIND_ICONS } from "../../terminal/PaneHeader";
import { PathCrumbs } from "../../terminal/PathCrumbs";
import pane from "../../terminal/Pane.module.css";
import header from "../../terminal/PaneHeader.module.css";
import styles from "./sessions.module.css";

export function Companion({ session, terminalId, active, onUse }: { session: ClaudeSession; terminalId: string; active: boolean; onUse: () => void }) {
  const surface = useSurface();
  const info = useTerminals((s) => s.infos[terminalId]);
  const paneId = besidePane(session.id);
  return (
    <section
      className={cx(pane.pane, styles.companion, active && pane.active)}
      data-pane-id={paneId}
      data-terminal-id={terminalId}
      data-testid="companion-pane"
      data-theme={surface}
      data-term={surface}
      aria-label={t("pane.label", { name: cleanTitle(info?.title ?? "") })}
      onPointerDownCapture={onUse}
      onFocusCapture={onUse}
    >
      {info ? (
        <LivePane
          info={info}
          surface={surface}
          active={active}
          focusable={active}
          header={<Header info={info} paneId={paneId} sessionId={session.id} />}
          onRestart={() => void restartBeside(session)}
          onClose={() => void closeBeside(session.id, true)}
        />
      ) : (
        <div className={pane.waiting}>
          <p>{t("pane.starting")}</p>
        </div>
      )}
    </section>
  );
}

function Header({ info, paneId, sessionId }: { info: TerminalInfo; paneId: string; sessionId: string }) {
  const Kind = KIND_ICONS[info.kind];
  const improved = info.mode === "improved";
  const name = cleanTitle(info.title);
  return (
    <header className={cx(header.header, styles.companionHead)} data-testid="companion-header" aria-label={t("claude.beside.header", { name })}>
      <span className={header.kind} role="img" aria-label={t(`pane.kind.${info.kind}`)} title={`${t(`pane.kind.${info.kind}`)} · ${name}`}>
        <Kind />
      </span>
      {info.cwd ? <PathCrumbs path={info.cwd} onGo={(path) => void goTo(info.id, paneId, path)} /> : <span className={header.unknown}>{t("pane.noFolder")}</span>}
      {info.gitBranch && (
        <span className={header.branch} title={t("pane.branch", { name: info.gitBranch })}>
          <GitBranch aria-hidden />
          <span>{cleanTitle(info.gitBranch, 40)}</span>
        </span>
      )}
      <span className={header.end}>
        <IconButton size="s" label={t("pane.find")} onClick={() => useUi.getState().setFindIn(info.id)}>
          <Search />
        </IconButton>
        <IconButton size="s" label={t(improved ? "pane.toPlain" : "pane.toImproved")} data-testid="toggle-mode" onClick={() => platform.terminals.setMode(info.id, improved ? "plain" : "improved")}>
          {improved ? <Type /> : <WandSparkles />}
        </IconButton>
        <IconButton size="s" label={t("claude.beside.close")} data-testid="close-companion" onClick={() => void closeBeside(sessionId)}>
          <X />
        </IconButton>
      </span>
    </header>
  );
}
