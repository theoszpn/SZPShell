// A session's situation in plain words.
import type { ClaudeSession, ClaudeState } from "@szpshell/core/types";
import { currentLanguage, t } from "../../../i18n";
import { baseName } from "../../../lib/paths";
import { STALE_AFTER } from "./age";
import { isSilent } from "./bridge";

export function clockTime(time: number): string {
  return new Intl.DateTimeFormat(currentLanguage(), { hour: "2-digit", minute: "2-digit" }).format(time);
}

export const sessionName = (session: ClaudeSession): string => session.name ?? baseName(session.folder);

export const runningSubagents = (session: ClaudeSession): number => session.subagents.filter((a) => a.state === "running").length;

/** True when the state says work goes on but nothing has been heard for a while. */
export function isStale(session: ClaudeSession, now: number): boolean {
  if (session.state.value !== "working") return false;
  const latest = Math.max(session.state.updatedAt, session.now?.updatedAt ?? 0, session.context?.updatedAt ?? 0);
  return now - latest >= STALE_AFTER;
}

function first(text: string): string {
  return text.split("\n")[0] ?? "";
}

const KNOWN_ERRORS = ["process-exited", "authentication_failed", "billing_error", "server_error", "max_output_tokens"];

/** "server_error: Overloaded" in words; an unknown error is shown as it came. */
export function errorText(error: string | null): string {
  if (!error) return t("claude.state.error");
  const [kind = "", ...detail] = error.split(": ");
  if (!KNOWN_ERRORS.includes(kind)) return error;
  return [t(`claude.error.${kind}`), detail.join(": ")].filter(Boolean).join(": ");
}

/** What the session does, or what it is waiting for. Never guessed: empty when nothing is known. */
export function headline(session: ClaudeSession): string {
  const state: ClaudeState = session.state.value;
  const request = session.pending[0];
  switch (state) {
    case "starting":
      return t(isSilent(session) ? "claude.head.bridgeOff" : "claude.head.starting");
    case "needs-you":
      if (request?.kind === "question") return request.questions?.[0]?.question ?? t("claude.head.question");
      if (request?.kind === "plan") return t("claude.head.plan");
      return request?.toolName ? t("claude.head.permission", { what: `${request.toolName} ${first(request.detail)}`.trim() }) : (request?.detail || t("claude.head.asks"));
    case "waiting-limit":
      return session.limitResetsAt ? t("claude.head.limitAt", { time: clockTime(session.limitResetsAt) }) : t("claude.head.limit");
    case "error":
      return errorText(session.lastError);
    case "ended":
      return session.endedAt ? t("claude.head.endedAt", { time: clockTime(session.endedAt) }) : t("claude.state.ended");
    case "done":
      return t("claude.head.done");
    case "working": {
      const now = session.now?.value;
      if (!now) return session.source === "limited" ? t("claude.head.outside") : t("claude.head.working");
      if (now.key === "claude.now.waitingAgents") {
        const count = runningSubagents(session);
        return t(now.key, { count: count || Number(now.detail) || 1 });
      }
      const sentence = t(now.key, { detail: now.detail });
      // A sentence this version does not know.
      return sentence.startsWith("⟦") ? t("claude.head.working") : sentence;
    }
  }
}
