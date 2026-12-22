// What a session asks, with everything needed to decide: the complete command or file, never cut.
// Nothing here is answered by itself: no button takes the focus, and a second click does nothing.
import type { ClaudeSession, PendingRequest } from "@szpshell/core/types";
import { SquareTerminal } from "lucide-react";
import { useLayoutEffect, useRef, useState } from "react";
import { Button } from "../../components/Button";
import { TextField } from "../../components/Field";
import { t } from "../../i18n";
import { prettyDetail } from "../../lib/detail";
import { platform } from "../../platform";
import { showTerminal } from "./actions";
import { clockTime } from "./model/words";
import styles from "./claude.module.css";

export function Requests({ session }: { session: ClaudeSession }) {
  return (
    <>
      {session.pending.map((request) => (
        <Request key={request.id} session={session} request={request} />
      ))}
    </>
  );
}

function Request({ session, request }: { session: ClaudeSession; request: PendingRequest }) {
  const [sent, setSent] = useState<"allow" | "deny" | "failed" | null>(null);
  const [refusing, setRefusing] = useState(false);
  const [message, setMessage] = useState("");
  // Part of the request has never been on screen: it cannot be allowed yet.
  const [unseen, setUnseen] = useState(false);

  const answer = (behavior: "allow" | "deny") => {
    if (sent || !request.answerable || (behavior === "allow" && unseen)) return;
    setSent(behavior);
    // The card stays until the session itself says the request is over.
    void platform.claude
      .answerPermission(session.id, request.id, behavior === "allow" ? { behavior } : { behavior, ...(message.trim() ? { message: message.trim() } : {}) })
      .then(
        (done) => done || setSent("failed"),
        () => setSent("failed"),
      );
  };

  const title = request.kind === "permission" ? t("claude.request.permission", { tool: request.toolName || t("claude.request.unknownTool") }) : t(`claude.request.${request.kind}`);

  return (
    <div className={styles.request} data-testid="request" data-kind={request.kind} role="group" aria-label={title}>
      <p className={styles.requestTitle}>
        <span>{title}</span>
        <span className={styles.quiet}>{t("claude.request.since", { time: clockTime(request.askedAt) })}</span>
      </p>
      {request.detail && request.kind !== "question" && (
        <Detail text={prettyDetail(request.toolName, request.detail)} onUnseen={setUnseen} />
      )}
      {request.questions?.map((question) => (
        <div key={question.question} className={styles.question}>
          <p>{question.question}</p>
          <ol>
            {question.options.map((option) => (
              <li key={option}>{option}</li>
            ))}
          </ol>
          {question.multi && <p className={styles.quiet}>{t("claude.request.multi")}</p>}
        </div>
      ))}
      <div className={styles.answers}>
        {request.kind === "permission" && request.answerable && (
          <>
            <Button size="s" variant="primary" data-testid="allow" disabled={sent !== null || unseen} onClick={(e) => e.detail <= 1 && answer("allow")}>
              {t("claude.request.allow")}
            </Button>
            <Button size="s" data-testid="deny" disabled={sent !== null} aria-expanded={refusing} onClick={(e) => e.detail <= 1 && (refusing ? answer("deny") : setRefusing(true))}>
              {t("claude.request.deny")}
            </Button>
          </>
        )}
        {session.terminalId && (
          <Button size="s" variant={request.answerable ? "ghost" : "secondary"} icon={<SquareTerminal />} data-testid="open-terminal" onClick={() => showTerminal(session.id)}>
            {t("claude.request.openTerminal")}
          </Button>
        )}
      </div>
      {unseen && request.kind === "permission" && request.answerable && !sent && (
        <p className={styles.quiet} role="status" data-testid="scroll-first">
          {t("claude.request.scroll")}
        </p>
      )}
      {refusing && request.answerable && sent === null && (
        <div className={styles.refusal}>
          <TextField
            value={message}
            onChange={setMessage}
            aria-label={t("claude.request.message")}
            placeholder={t("claude.request.message")}
            data-testid="deny-message"
            autoFocus
            onKeyDown={(e) => {
              if (e.key === "Enter" && !e.repeat) answer("deny");
            }}
          />
        </div>
      )}
      {!session.terminalId && !request.answerable && <p className={styles.quiet}>{t("claude.request.outside")}</p>}
      {sent && (
        <p className={styles.quiet} role="status">
          {t(sent === "failed" ? "claude.request.failed" : "claude.request.sent")}
        </p>
      )}
    </div>
  );
}

/** The complete request. Says so while its end has never been scrolled into view. */
function Detail({ text, onUnseen }: { text: string; onUnseen: (unseen: boolean) => void }) {
  const box = useRef<HTMLPreElement>(null);
  const read = useRef(false);
  const measure = () => {
    const element = box.current!;
    // A pixel of slack: scroll positions are fractions on a scaled screen.
    if (element.scrollTop + element.clientHeight >= element.scrollHeight - 1) read.current = element.clientHeight > 0;
    onUnseen(!read.current && element.scrollHeight > element.clientHeight);
  };
  useLayoutEffect(() => {
    read.current = false;
    measure();
    const sizes = new ResizeObserver(measure);
    sizes.observe(box.current!);
    return () => sizes.disconnect();
  }, [text]); // eslint-disable-line
  return (
    <pre ref={box} className={styles.detail} tabIndex={0} data-testid="request-detail" aria-label={t("claude.request.detail")} onScroll={measure}>
      {text}
    </pre>
  );
}
