// Everything about one session (SPEC 8.5). Values that stopped updating say how old they are.
import { isMac } from "../../lib/os";
import { joinPath } from "../../lib/paths";
import type { ClaudeGitFacts, ClaudeSession, ClaudeSubagent, PendingRequest, Timed } from "@szpshell/core/types";
import { Activity, Bot, ChevronRight, CircleCheck, CircleDashed, CircleDot, CircleHelp, CircleX, FileDiff, FolderOpen, Gauge, ListChecks, LoaderCircle, TriangleAlert, type LucideIcon } from "lucide-react";
import { useEffect, useState, type ReactNode } from "react";
import { Button, IconButton } from "../../components/Button";
import { cx } from "../../components/cx";
import { Skeleton } from "../../components/Feedback";
import { t } from "../../i18n";
import { grouped } from "../../lib/format";
import { middlePath } from "../../lib/paths";
import { useNow } from "../../lib/useNow";
import { platform } from "../../platform";
import { useSettings } from "../../state/settings";
import { mustSucceed } from "../../state/attempt";
import { openFolder } from "./actions";
import { actionText } from "./model/events";
import { ago, elapsed, sessionDuration, STALE_AFTER } from "./model/age";
import { isSilent } from "./model/bridge";
import { clockTime, headline, isStale } from "./model/words";
import styles from "./claude.module.css";

/** A value with its age, grey once it is old and the session is meant to be working. */
export function Old({ value, at, now, live, compact }: { value: ReactNode; at: number; now: number; live: boolean; compact?: boolean }) {
  const age = ago(at, now);
  const old = live && now - at >= STALE_AFTER;
  return (
    <span className={cx(old && styles.old)} title={old && age ? age : undefined}>
      {value}
      {old && age && <span className={compact ? styles.hidden : styles.age}> {age}</span>}
    </span>
  );
}

function Value<T>({ timed, now, live, show, compact }: { timed: Timed<T> | null; now: number; live: boolean; show: (value: T) => ReactNode; compact?: boolean }) {
  return timed ? <Old value={show(timed.value)} at={timed.updatedAt} now={now} live={live} {...(compact ? { compact } : {})} /> : <span className={styles.quiet}>{t("claude.unavailable")}</span>;
}

function Section({ title, icon: Icon, extra, children, testId }: { title: string; icon: LucideIcon; extra?: ReactNode; children: ReactNode; testId: string }) {
  return (
    <section className={styles.section} data-testid={testId}>
      <h3>
        <span className={styles.sectionTitle}>
          <Icon aria-hidden />
          {title}
        </span>
        {extra && <span className={styles.quiet}>{extra}</span>}
      </h3>
      {children}
    </section>
  );
}

/** The sentence for a request shown in full just above. */
function waitsFor(request: PendingRequest): "question" | "plan" | "permissionWait" | "asks" {
  if (request.kind !== "permission") return request.kind;
  return request.answerable ? "permissionWait" : "asks";
}

export function contextHigh(session: ClaudeSession): boolean {
  return (session.context?.value ?? 0) > 80;
}

export function ContextValue({ session, now, compact }: { session: ClaudeSession; now: number; compact?: boolean }) {
  return (
    <Value
      {...(compact ? { compact } : {})}
      timed={session.context}
      now={now}
      live={session.state.value === "working"}
      show={(used) => (
        <span className={cx(used > 80 && styles.warn)}>
          {used > 80 && <TriangleAlert aria-label={t("claude.context.high")} />}
          {Math.round(used)}%
        </span>
      )}
    />
  );
}

export function Details({ session, children }: { session: ClaudeSession; children?: ReactNode }) {
  const now = useNow(true);
  const live = session.state.value === "working";
  const tasks = session.tasks?.value ?? [];
  const done = tasks.filter((task) => task.state === "completed").length;
  return (
    <div className={styles.details} data-testid="session-details">
      {children}
      {session.source === "limited" && !isSilent(session) && <p className={styles.limited}>{t("claude.limited")}</p>}

      <Section title={t("claude.details.now")} icon={Activity} testId="details-now">
        {session.pending.length > 0 ? (
          <p>{t(`claude.head.${waitsFor(session.pending[0]!)}`)}</p>
        ) : (
          <p className={cx(styles.current, isStale(session, now) && styles.old)}>
            {headline(session)}
            {isStale(session, now) && <span className={styles.age}>{ago(session.now?.updatedAt ?? session.state.updatedAt, now)}</span>}
          </p>
        )}
        {session.lastMessage && (
          <p className={styles.message} title={session.lastMessage.value}>
            {session.lastMessage.value}
          </p>
        )}
      </Section>

      <Subagents session={session} now={now} />

      <Section title={t("claude.details.progress")} icon={ListChecks} extra={tasks.length > 0 ? t("claude.tasks.count", { done, total: tasks.length }) : undefined} testId="details-progress">
        {session.goal && (
          <div className={styles.goal}>
            <strong>{t("claude.goal")}</strong>
            <p>{session.goal.value}</p>
          </div>
        )}
        {tasks.length === 0 ? (
          <p className={styles.quiet}>{t("claude.tasks.none")}</p>
        ) : (
          <ul className={styles.tasks}>
            {tasks.map((task) => {
              const Icon = task.state === "completed" ? CircleCheck : task.state === "in_progress" ? CircleDot : CircleDashed;
              return (
                <li key={task.id} data-state={task.state}>
                  <Icon role="img" aria-label={t(`claude.tasks.${task.state}`)} />
                  <span>{task.subject}</span>
                </li>
              );
            })}
          </ul>
        )}
        <p className={styles.quiet}>{t("claude.elapsed", { time: elapsed(sessionDuration(session, now)) })}</p>
      </Section>

      <Section title={t("claude.details.model")} icon={Gauge} testId="details-model">
        <dl className={styles.facts}>
          <dt>{t("claude.model")}</dt>
          <dd>
            <Value timed={session.model} now={now} live={live} show={(v) => v} />
          </dd>
          <dt>{t("claude.effort")}</dt>
          <dd>
            <Value timed={session.effort} now={now} live={live} show={(v) => v} />
          </dd>
          <dt>{t("claude.mode")}</dt>
          <dd>
            <Value timed={session.mode} now={now} live={live} show={(v) => t(`claude.mode.${v}`)} />
          </dd>
          <dt>{t("claude.context")}</dt>
          <dd>
            <ContextValue session={session} now={now} />
          </dd>
        </dl>
        {contextHigh(session) && <p className={styles.quiet}>{t("claude.context.advice")}</p>}
      </Section>

      <Files session={session} />
    </div>
  );
}

const AGENT_ICONS = { running: LoaderCircle, done: CircleCheck, failed: CircleX, unknown: CircleHelp } as const;

/** Running first, then the latest. */
export const agentOrder = (a: ClaudeSubagent, b: ClaudeSubagent): number => Number(b.state === "running") - Number(a.state === "running") || b.startedAt - a.startedAt;

/** The agents with their depth: a child follows its parent. */
export function agentTree(agents: ClaudeSubagent[]): Array<{ agent: ClaudeSubagent; depth: number }> {
  const known = new Set(agents.map((a) => a.id));
  const out: Array<{ agent: ClaudeSubagent; depth: number }> = [];
  const add = (parent: string | null, depth: number) => {
    for (const agent of agents.filter((a) => (a.parentId && known.has(a.parentId) ? a.parentId : null) === parent).sort(agentOrder)) {
      out.push({ agent, depth });
      if (depth < 5) add(agent.id, depth + 1);
    }
  };
  add(null, 0);
  return out;
}

function Subagents({ session, now }: { session: ClaudeSession; now: number }) {
  const [open, setOpen] = useState<string | null>(null);
  const agents = session.subagents;
  const count = (state: ClaudeSubagent["state"]) => agents.filter((a) => a.state === state).length;
  const tokens = agents.every((a) => a.tokens === null) ? null : agents.reduce((sum, a) => sum + (a.tokens ?? 0), 0);
  const summary =
    agents.length === 0
      ? undefined
      : [t("claude.agents.total", { count: agents.length }), count("running") > 0 && t("claude.agents.running", { count: count("running") }), count("failed") > 0 && t("claude.agents.failed", { count: count("failed") })].filter(Boolean).join(" · ");
  return (
    <Section title={t("claude.details.subagents")} icon={Bot} extra={summary} testId="details-subagents">
      {agents.length === 0 ? (
        <p className={styles.quiet}>{t("claude.agents.none")}</p>
      ) : (
        <>
          <ul className={styles.agents}>
            {agentTree(agents).map(({ agent, depth }) => {
              const Icon = AGENT_ICONS[agent.state];
              const shown = open === agent.id;
              return (
                <li key={agent.id} style={{ "--depth": depth } as React.CSSProperties} data-state={agent.state} data-testid="subagent">
                  <button type="button" aria-expanded={shown} onClick={() => setOpen(shown ? null : agent.id)}>
                    <Icon role="img" aria-label={t(`claude.agents.state.${agent.state}`)} />
                    <span className={styles.agentTask}>{agent.task || agent.type}</span>
                    <span className={styles.quiet}>{elapsed((agent.endedAt ?? now) - agent.startedAt)}</span>
                    <ChevronRight aria-hidden />
                  </button>
                  <p className={styles.agentLine}>
                    {agent.type}
                    {agent.state === "running" && agent.lastAction ? ` · ${actionText(agent.lastAction)}` : ""}
                  </p>
                  {shown && (
                    <div className={styles.agentMore}>
                      <dl className={styles.facts}>
                        <dt>{t("claude.model")}</dt>
                        <dd>{agent.model ?? t("claude.unavailable")}</dd>
                        <dt>{t("claude.tokens")}</dt>
                        <dd>{agent.tokens === null ? t("claude.unavailable") : grouped(agent.tokens)}</dd>
                        <dt>{t("claude.agents.started")}</dt>
                        <dd>{clockTime(agent.startedAt)}</dd>
                        <dt>{t("claude.agents.lastAction")}</dt>
                        <dd>{agent.lastAction ? actionText(agent.lastAction) : t("claude.unavailable")}</dd>
                      </dl>
                      {agent.finalMessage && <p className={styles.final}>{agent.finalMessage}</p>}
                    </div>
                  )}
                </li>
              );
            })}
          </ul>
          <p className={styles.quiet}>
            {t("claude.tokens")}: {tokens === null ? t("claude.unavailable") : grouped(tokens)}
          </p>
        </>
      )}
    </Section>
  );
}

const FILES_SHOWN = 12;

function Files({ session }: { session: ClaudeSession }) {
  const [facts, setFacts] = useState<ClaudeGitFacts | "failed" | null>(null);
  const [all, setAll] = useState(false);
  const szpflow = useSettings((s) => s.info?.szpflow ?? false);
  const now = useNow(true);
  // Read again when the session has moved: a new state, new lines, a new commit.
  const moved = `${session.state.value}|${session.linesAdded?.value ?? 0}|${session.linesRemoved?.value ?? 0}|${session.lastMessage?.updatedAt ?? 0}`;
  useEffect(() => {
    let current = true;
    platform.claude.git(session.id).then(
      (found) => current && setFacts(found),
      () => current && setFacts("failed"),
    );
    return () => void (current = false);
  }, [session.id, moved]);

  const editor = (path: string) => mustSucceed(platform.files.openInEditor(path), "claude.files.noEditor");
  const full = (path: string) => joinPath(session.folder, path);

  let body: ReactNode;
  if (facts === null) body = <Skeleton lines={2} />;
  else if (facts === "failed") body = <p className={styles.quiet}>{t("claude.files.failed")}</p>;
  else if (!facts.available) body = <p className={styles.quiet}>{t("claude.files.noGit")}</p>;
  else
    body = (
      <>
        {facts.shared && <p className={styles.limited}>{t("claude.files.shared")}</p>}
        {facts.files.length === 0 ? (
          <p className={styles.quiet}>{t("claude.files.none")}</p>
        ) : (
          <ul className={styles.files}>
            {facts.files.slice(0, all ? undefined : FILES_SHOWN).map((file) => (
              <li key={file.path}>
                <button type="button" title={t("claude.files.open", { path: file.path })} onClick={() => editor(full(file.path))}>
                  <span>{middlePath(file.path, 34)}</span>
                  <span className={styles.added}>+{file.added ?? "?"}</span>
                  <span className={styles.removed}>−{file.removed ?? "?"}</span>
                </button>
              </li>
            ))}
          </ul>
        )}
        {facts.files.length > FILES_SHOWN && (
          <Button size="s" variant="ghost" onClick={() => setAll(!all)}>
            {all ? t("claude.files.fewer") : t("claude.files.all", { count: facts.files.length })}
          </Button>
        )}
        {facts.commits.length > 0 && (
          <ul className={styles.commits}>
            {facts.commits.map((commit) => (
              <li key={commit.hash} title={commit.subject}>
                <code>{commit.hash}</code>
                <span>{commit.subject}</span>
              </li>
            ))}
          </ul>
        )}
        <p className={styles.quiet}>
          {t("claude.files.commits", { count: facts.commits.length })}
          {now - facts.updatedAt >= STALE_AFTER && ` · ${ago(facts.updatedAt, now)}`}
        </p>
      </>
    );

  return (
    <Section title={t("claude.details.files")} icon={FileDiff} testId="details-files">
      {body}
      <div className={styles.buttons}>
        <Button size="s" onClick={() => editor(session.folder)}>
          {t("claude.files.vscode")}
        </Button>
        {szpflow && !isMac() && (
          <Button size="s" variant="ghost" onClick={() => mustSucceed(platform.claude.openInSzpflow(session.folder), "error.folder")}>
            {t("claude.files.szpflow")}
          </Button>
        )}
        <IconButton size="s" label={t("claude.action.openFolder")} onClick={() => openFolder(session.folder)}>
          <FolderOpen />
        </IconButton>
      </div>
    </Section>
  );
}
