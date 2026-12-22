// The actions of a session, shown where the session is looked at closely.
import type { ClaudeSession } from "@szpshell/core/types";
import { FileText, MessageSquareText, Moon, Pencil, Power, Square, Trash2 } from "lucide-react";
import { Button, IconButton } from "../../components/Button";
import { t } from "../../i18n";
import { useClaude } from "../../state/claude";
import { useTerminals } from "../../state/terminals";
import { endSession, removeSession, stopSession } from "./actions";
import { canCompose } from "./model/send";
import styles from "./claude.module.css";

export function SessionActions({ session }: { session: ClaudeSession }) {
  const open = useClaude((s) => s.openDialog);
  const running = session.terminalId !== null && session.state.value !== "ended";
  // A terminal whose program has stopped takes nothing any more, whatever the session last said.
  const exited = useTerminals((s) => {
    const info = session.terminalId ? s.infos[session.terminalId] : undefined;
    return !info || info.state === "exited";
  });
  return (
    <div className={styles.actions}>
      {canCompose(session, exited) && (
        <>
          <Button size="s" icon={<MessageSquareText />} data-testid="open-composer" onClick={() => open({ type: "composer", sessionId: session.id })}>
            {t("claude.action.compose")}
          </Button>
          {session.state.value === "working" && (
            <Button size="s" icon={<Square />} data-testid="stop-session" title={t("claude.action.stopHint")} onClick={() => stopSession(session)}>
              {t("claude.action.stop")}
            </Button>
          )}
        </>
      )}
      {session.night && (
        <Button size="s" icon={<Moon />} data-testid="open-summary" onClick={() => open({ type: "summary", sessionId: session.id })}>
          {t("claude.action.summary")}
        </Button>
      )}
      <span className={styles.tail}>
      {session.state.value === "ended" && (
        <IconButton size="s" label={t("claude.action.remove")} data-testid="remove-session" onClick={() => void removeSession(session)}>
          <Trash2 />
        </IconButton>
      )}
      {session.source === "connected" && (
        <IconButton size="s" label={t("claude.action.rename")} data-testid="rename-session" onClick={() => open({ type: "rename", sessionId: session.id })}>
          <Pencil />
        </IconButton>
      )}
      {running && (
        <IconButton size="s" label={t("claude.action.end")} data-testid="end-session" onClick={() => void endSession(session)}>
          <Power />
        </IconButton>
      )}
      </span>
    </div>
  );
}

export function DetailsButton({ session }: { session: ClaudeSession }) {
  return (
    <Button size="s" variant="ghost" icon={<FileText />} data-testid="open-details" onClick={() => useClaude.getState().openDialog({ type: "details", sessionId: session.id })}>
      {t("claude.action.details")}
    </Button>
  );
}
