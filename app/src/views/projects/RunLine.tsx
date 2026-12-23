// What a started action is doing: a shape, a word and the time; then what can be done about it.
import type { Project, ProjectAction } from "@szpshell/core/types";
import { CircleCheck, CircleX, ExternalLink, LoaderCircle, RotateCcw, Square, SquareTerminal } from "lucide-react";
import { Button, IconButton } from "../../components/Button";
import { cx } from "../../components/cx";
import { t } from "../../i18n";
import { duration } from "../../lib/format";
import { withPort } from "../../lib/ports";
import { isLive } from "../../lib/projectRun";
import { useNow } from "../../lib/useNow";
import { clockTime } from "../claude/model/words";
import { platform } from "../../platform";
import { insertText } from "../../state/active";
import { mustSucceed } from "../../state/attempt";
import { runKey, useProjects } from "../../state/projects";
import { useTerminals } from "../../state/terminals";
import { useUi } from "../../state/ui";
import { useWorkspaces } from "../../state/workspaces";
import { panesOf } from "../../lib/tree";
import styles from "./projects.module.css";

function showTerminal(terminalId: string): void {
  const { terminalOf, workspaces, select, activate } = useWorkspaces.getState();
  const paneId = Object.keys(terminalOf).find((pane) => terminalOf[pane] === terminalId);
  const workspace = workspaces.find((w) => panesOf(w.root).some((p) => p.id === paneId));
  if (!workspace || !paneId || !useTerminals.getState().infos[terminalId]) return useUi.getState().fail(t("projects.terminalClosed"));
  select(workspace.id);
  activate(paneId);
}

export function RunLine({ project, action }: { project: Project; action: ProjectAction }) {
  const key = runKey(project.id, action.id);
  const run = useProjects((s) => s.runs[key])!;
  const holder = useProjects((s) => s.holders[key]);
  const live = isLive(run);
  const now = useNow(live);
  const { stop, endTree, restart, endHolder } = useProjects.getState();
  const Icon = live ? LoaderCircle : run.failed || run.busyPort !== null ? CircleX : CircleCheck;
  const state = live ? run.phase : run.failed ? "failed" : "ended";
  const other = run.busyPort === null ? null : withPort(action.command, project.types, run.busyPort + 1);

  const open = () => mustSucceed(platform.files.openLink(run.url!), "link.failed");
  const insertOther = () => {
    // Into the terminal of this run, which stands in the action's folder; another one may not.
    showTerminal(run.terminalId);
    void insertText(other!);
  };

  return (
    <div className={styles.run} data-testid="run-line" data-action={action.label} data-state={state}>
      <div className={styles.runFacts}>
        <span className={cx(styles.state, live && styles.live, state === "failed" && styles.failed)} role="status">
          <Icon aria-hidden />
          {t(`projects.run.${state}`)}
        </span>
        <span className={styles.runName} title={action.command}>
          {action.label}
        </span>
        {live && (
          <span className={styles.runTime} data-testid="run-time">
            {duration(now - run.since)}
          </span>
        )}
      </div>
      <div className={styles.runMain}>
        {live && run.url && run.answers && (
          <Button size="s" icon={<ExternalLink />} data-testid="open-browser" title={run.url} onClick={open}>
            {t("projects.openBrowser")}
          </Button>
        )}
        <IconButton size="s" label={t("projects.showTerminal")} data-testid="run-terminal" onClick={() => showTerminal(run.terminalId)}>
          <SquareTerminal />
        </IconButton>
        {live && (
          <IconButton size="s" label={t("box.stop")} data-testid="run-stop" disabled={run.phase !== "running"} onClick={() => stop(key)}>
            <Square />
          </IconButton>
        )}
        <IconButton size="s" label={t("projects.restart")} data-testid="run-restart" onClick={() => void restart(project.id, action.id)}>
          <RotateCcw />
        </IconButton>
      </div>
      {run.phase === "stuck" && (
        <div className={styles.note} role="alert">
          <span>{t("projects.stuck")}</span>
          <Button size="s" variant="danger" data-testid="end-tree" onClick={() => void endTree(key)}>
            {t("projects.endTree")}
          </Button>
        </div>
      )}
      {run.busyPort !== null && (
        <div className={styles.note} data-testid="busy-port" role="alert">
          <span>
            {holder
              ? holder.startedAt
                ? t("projects.port.by", { port: String(run.busyPort), name: holder.name ?? String(holder.pid), time: clockTime(holder.startedAt) })
                : t("projects.port.byUnknownTime", { port: String(run.busyPort), name: holder.name ?? String(holder.pid) })
              : t("projects.port.busy", { port: String(run.busyPort) })}
          </span>
          {other && (
            <Button size="s" data-testid="other-port" title={other} onClick={insertOther}>
              {t("projects.port.other", { port: String(run.busyPort + 1) })}
            </Button>
          )}
          {holder && !holder.system && (
            <Button size="s" variant="danger" data-testid="end-port-user" onClick={() => void endHolder(key)}>
              {t("projects.port.end")}
            </Button>
          )}
          {holder?.system && <span>{t("projects.port.system")}</span>}
        </div>
      )}
    </div>
  );
}
