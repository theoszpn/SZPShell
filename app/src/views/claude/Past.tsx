// Find a past session, look at it, then resume it or copy it as a new one (SPEC 8.6).
import type { PastSession } from "@szpshell/core/types";
import { TriangleAlert } from "lucide-react";
import { useEffect, useState } from "react";
import { Button } from "../../components/Button";
import { cx } from "../../components/cx";
import { Skeleton } from "../../components/Feedback";
import { TextField } from "../../components/Field";
import { Modal } from "../../components/Modal";
import { t } from "../../i18n";
import { when } from "../../lib/format";
import { baseName, middlePath } from "../../lib/paths";
import { platform } from "../../platform";
import { useSettings } from "../../state/settings";
import { useUi } from "../../state/ui";
import { startSession } from "./actions";
import styles from "./dialogs.module.css";

const LIMIT = 60;
type Found = { sessions: PastSession[]; cleanupDays: number | null };
type Messages = Awaited<ReturnType<typeof platform.claude.preview>>;

export function Past({ onClose }: { onClose: () => void }) {
  const [query, setQuery] = useState("");
  const [found, setFound] = useState<Found | "failed" | null>(null);
  const [chosen, setChosen] = useState<string | null>(null);
  const [messages, setMessages] = useState<Messages | "loading">("loading");
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    let current = true;
    const timer = setTimeout(() => {
      platform.claude.past(query, LIMIT).then(
        (result) => current && setFound(result),
        () => current && setFound("failed"),
      );
    }, 150);
    return () => {
      current = false;
      clearTimeout(timer);
    };
  }, [query]);

  const list = typeof found === "object" && found ? found.sessions : [];
  const session = list.find((s) => s.id === chosen) ?? list[0] ?? null;
  useEffect(() => {
    if (!session) return;
    let current = true;
    setMessages("loading");
    platform.claude.preview(session.id).then(
      (result) => current && setMessages(result),
      () => current && setMessages(null),
    );
    return () => void (current = false);
  }, [session?.id]); // eslint-disable-line

  const resume = async (fork: boolean) => {
    if (!session?.folder || busy) return;
    if (!fork && session.openElsewhere) {
      const yes = await useUi.getState().ask({ title: t("claude.past.openTitle"), body: t("claude.past.openBody"), action: t("claude.past.resume") });
      if (!yes) return;
    }
    setBusy(true);
    const choice = useSettings.getState().settings.claudeDefaults[session.folder];
    const started = await startSession({ folder: session.folder, model: null, effort: null, mode: choice?.mode ?? "default", name: null, prompt: null, resumeId: session.id, fork }, false);
    if (started) onClose();
    else setBusy(false);
  };

  const title = (s: PastSession) => s.name ?? s.firstPrompt ?? s.id;
  const days = (s: PastSession) => (s.daysLeft === null ? t("claude.past.daysUnknown") : t("claude.past.days", { count: s.daysLeft }));

  return (
    <Modal title={t("claude.past.title")} onClose={onClose} wide testId="past-sessions">
      <div className={styles.split}>
        <div className={styles.listColumn}>
          <TextField value={query} onChange={setQuery} aria-label={t("claude.past.search")} placeholder={t("claude.past.search")} data-testid="past-search" data-autofocus />
          {found === null && <Skeleton lines={6} />}
          {found === "failed" && <p role="alert">{t("claude.past.failed")}</p>}
          {typeof found === "object" && found && list.length === 0 && <p className={styles.muted}>{t(query.trim() ? "claude.past.noMatch" : "claude.past.none")}</p>}
          <ul className={styles.list}>
            {list.map((s) => (
              <li key={s.id}>
                <button type="button" className={cx(styles.item, session?.id === s.id && styles.on)} aria-current={session?.id === s.id || undefined} data-testid="past-item" onClick={() => setChosen(s.id)}>
                  <strong>{title(s)}</strong>
                  <span className={styles.muted}>{[s.folder ? baseName(s.folder) : t("claude.past.noFolder"), s.lastActivity ? when(s.lastActivity) : null].filter(Boolean).join(" · ")}</span>
                  <span className={cx(styles.muted, s.daysLeft !== null && s.daysLeft <= 5 && styles.warn)}>
                    {s.daysLeft !== null && s.daysLeft <= 5 && <TriangleAlert aria-hidden />}
                    {days(s)}
                    {s.openElsewhere && ` · ${t("claude.past.openElsewhere")}`}
                  </span>
                </button>
              </li>
            ))}
          </ul>
        </div>
        <div className={styles.detailColumn}>
          {session && (
            <>
              <h3>{title(session)}</h3>
              <p className={styles.muted} title={session.folder ?? undefined}>
                {session.folder ? middlePath(session.folder, 60) : t("claude.past.noFolder")}
                {session.messages !== null && ` · ${t("claude.past.messages", { count: session.messages })}`}
              </p>
              {session.openElsewhere && (
                <p className={styles.warning}>
                  <TriangleAlert aria-hidden />
                  {t("claude.past.openBody")}
                </p>
              )}
              <div className={styles.row}>
                <Button variant="primary" data-testid="resume-session" disabled={!session.folder || busy} onClick={() => void resume(false)}>
                  {t("claude.past.resume")}
                </Button>
                <Button data-testid="fork-session" disabled={!session.folder || busy} onClick={() => void resume(true)}>
                  {t("claude.past.fork")}
                </Button>
              </div>
              <div className={styles.preview} tabIndex={0} aria-label={t("claude.past.preview")}>
                {messages === "loading" && <Skeleton lines={4} />}
                {messages === null && <p className={styles.muted}>{t("claude.past.noPreview")}</p>}
                {Array.isArray(messages) &&
                  messages.map((m, i) => (
                    <p key={i} data-role={m.role}>
                      <strong>{t(`claude.past.role.${m.role}`)}</strong>
                      {m.text}
                    </p>
                  ))}
              </div>
            </>
          )}
        </div>
      </div>
      {typeof found === "object" && found && (
        <p className={styles.note}>{found.cleanupDays === null ? t("claude.past.cleanupUnknown") : t("claude.past.cleanup", { count: found.cleanupDays })}</p>
      )}
    </Modal>
  );
}
