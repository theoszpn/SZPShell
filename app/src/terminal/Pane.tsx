import type { PaneItem, TerminalInfo } from "@szpshell/core/types";
import { X } from "lucide-react";
import { useEffect, useState, type PointerEvent } from "react";
import { Button, IconButton } from "../components/Button";
import { cx } from "../components/cx";
import { t } from "../i18n";
import { baseName, isFolderGone, middlePath } from "../lib/paths";
import { cleanTitle } from "../lib/sanitize";
import { platform } from "../platform";
import { attempt } from "../state/attempt";
import { useSurface } from "../state/settings";
import { useTerminals } from "../state/terminals";
import { useUi } from "../state/ui";
import { resumeOptions, useWorkspaces } from "../state/workspaces";
import { IdleHeader, PaneHeader } from "./PaneHeader";
import { controller } from "./registry";
import { LivePane } from "./LivePane";
import styles from "./Pane.module.css";

interface Props {
  pane: PaneItem;
  active: boolean;
  maximized: boolean;
  onDragStart: (event: PointerEvent, paneId: string) => void;
}

export function Pane({ pane, active, maximized, onDragStart }: Props) {
  const surface = useSurface();
  const terminalId = useWorkspaces((s) => s.terminalOf[pane.id]);
  const failed = useWorkspaces((s) => s.failed[pane.id]);
  const gone = useWorkspaces((s) => s.missing[pane.id]);
  const info = useTerminals((s) => (terminalId ? s.infos[terminalId] : undefined));
  const activate = () => useWorkspaces.getState().activate(pane.id);

  return (
    <section
      className={cx(styles.pane, active && styles.active)}
      data-pane-id={pane.id}
      data-terminal-id={terminalId}
      data-testid="pane"
      data-active={active || undefined}
      data-theme={surface}
      data-term={surface}
      aria-label={t("pane.label", { name: cleanTitle(info?.title ?? pane.title ?? "") })}
      onPointerDownCapture={activate}
      onFocusCapture={activate}
    >
      {!info && pane.profileId === "claude" ? (
        <ClaudeRestore pane={pane} maximized={maximized} onDragStart={onDragStart} />
      ) : info ? (
        <Live pane={pane} info={info} active={active} maximized={maximized} surface={surface} onDragStart={onDragStart} />
      ) : (
        <div className={styles.waiting}>
          {gone ? (
            <FolderGone paneId={pane.id} folder={gone} home />
          ) : failed ? (
            <>
              <p role="alert">{t("pane.failed")}</p>
              <span className={styles.row}>
                <Button size="s" onClick={() => void useWorkspaces.getState().start(pane.id)}>
                  {t("action.retry")}
                </Button>
                <Button size="s" variant="ghost" onClick={() => void useWorkspaces.getState().closePane(pane.id)}>
                  {t("action.close")}
                </Button>
              </span>
            </>
          ) : (
            <p>{t("pane.starting")}</p>
          )}
        </div>
      )}
    </section>
  );
}

function Live({ pane, info, active, maximized, surface, onDragStart }: Props & { info: TerminalInfo; surface: "light" | "dark" }) {
  const view = useUi((s) => s.view);
  return (
    <LivePane
      info={info}
      surface={surface}
      active={active}
      focusable={active && view === "terminals"}
      maximized={maximized}
      header={<PaneHeader paneId={pane.id} info={info} maximized={maximized} onDragStart={(event) => onDragStart(event, pane.id)} />}
      offer={<Offer paneId={pane.id} info={info} />}
      onRestart={() => {
        void attempt(platform.terminals.close(info.id, true));
        void useWorkspaces.getState().start(pane.id);
      }}
      onClose={() => void useWorkspaces.getState().closePane(pane.id)}
    />
  );
}

/** A Claude Code pane without its program: after Resume, or once it has ended. Nothing starts by itself. */
function ClaudeRestore({ pane, maximized, onDragStart }: { pane: PaneItem; maximized: boolean; onDragStart: Props["onDragStart"] }) {
  const [installed, setInstalled] = useState<boolean | null>(null);
  const [state, setState] = useState<"idle" | "starting" | "failed">("idle");
  useEffect(() => void platform.claude.available().then((a) => setInstalled(a.installed), () => setInstalled(false)), []);
  const known = Boolean(pane.claudeSessionId && pane.cwd);
  const name = cleanTitle(pane.title ?? baseName(pane.cwd ?? "")) || "Claude Code";
  const command = useResumeCommand(installed && known ? pane.cwd : null, pane.claudeSessionId);
  const gone = useWorkspaces((s) => s.missing[pane.id]);
  const why = installed === false ? "pane.claude.missing" : !known ? "pane.claude.unknown" : state === "failed" ? "pane.claude.failed" : null;

  const proceed = async () => {
    setState("starting");
    if (!(await useWorkspaces.getState().continueClaude(pane.id))) setState("failed");
  };

  return (
    <>
    <IdleHeader paneId={pane.id} name={name} folder={pane.cwd} maximized={maximized} onDragStart={(event) => onDragStart(event, pane.id)} />
    <div className={styles.waiting} data-testid="claude-restore">
      {gone ? (
        <FolderGone paneId={pane.id} folder={gone} />
      ) : (
        <>
      <p>{t("pane.claude.title", { name })}</p>
      {pane.cwd && (
        <p className={styles.path} title={pane.cwd}>
          {middlePath(pane.cwd, 56)}
        </p>
      )}
      <span className={styles.row}>
        <Button size="s" variant="primary" data-testid="claude-continue" loading={state === "starting"} disabled={!command} onClick={() => void proceed()}>
          {t("pane.claude.continue")}
        </Button>
      </span>
      {command && (
        <code className={styles.path} data-testid="resume-command">
          {command}
        </code>
      )}
      {why && <p role="status">{t(why)}</p>}
        </>
      )}
    </div>
    </>
  );
}

/** Nothing was started: the home folder is offered to a plain terminal only, a session belongs to its folder. */
function FolderGone({ paneId, folder, home }: { paneId: string; folder: string; home?: boolean }) {
  return (
    <>
      <p role="alert" className={styles.path} data-testid="folder-gone">
        {t("folders.gone", { path: folder })}
      </p>
      <span className={styles.row}>
        {home && (
          <Button size="s" data-testid="open-home" onClick={() => void useWorkspaces.getState().openInHome(paneId)}>
            {t("folders.openHome")}
          </Button>
        )}
        <Button size="s" variant="ghost" onClick={() => void useWorkspaces.getState().closePane(paneId)}>
          {t("action.close")}
        </Button>
      </span>
    </>
  );
}

/** After Resume: what ran here before, to insert if wanted. Nothing runs by itself. */
function Offer({ paneId, info }: { paneId: string; info: TerminalInfo }) {
  const offer = useWorkspaces((s) => s.offers[paneId]);
  const [claude, setClaude] = useState(false);
  useEffect(() => {
    if (offer?.claudeSessionId) void platform.claude.available().then((a) => setClaude(a.installed), () => setClaude(false));
  }, [offer?.claudeSessionId]);
  const command = useResumeCommand(offer && !offer.command && claude ? info.cwd : null, offer?.claudeSessionId ?? null);
  if (!offer || (!offer.command && !(claude && offer.claudeSessionId))) return null;

  const insert = () => {
    const found = controller(info.id);
    if (found.box?.active()) found.box.insert(offer.command!);
    else platform.terminals.paste(info.id, offer.command!);
    useWorkspaces.getState().dismissOffer(paneId);
    found.focus();
  };

  return (
    <div className={styles.offer} data-testid="resume-offer">
      {offer.command ? (
        <>
          <span>{t("pane.last")}</span>
          <code title={offer.command}>{offer.command}</code>
          <Button size="s" data-testid="insert-last" onClick={insert} disabled={info.state !== "prompt"}>
            {t("action.insert")}
          </Button>
        </>
      ) : (
        <>
          <span className={styles.grow}>{t("pane.continueClaude")}</span>
          <Button size="s" data-testid="continue-session" disabled={!command} onClick={() => void continueSession(paneId, info, offer.claudeSessionId!)}>
            {t("pane.continue")}
          </Button>
        </>
      )}
      <IconButton size="s" label={t("action.dismiss")} onClick={() => useWorkspaces.getState().dismissOffer(paneId)}>
        <X />
      </IconButton>
      {command && (
        <code className={styles.commandLine} data-testid="resume-command">
          {command}
        </code>
      )}
    </div>
  );
}

/** The exact command "Continue" will run; null until it is known. */
function useResumeCommand(folder: string | null, resumeId: string | null): string | null {
  const [command, setCommand] = useState<string | null>(null);
  useEffect(() => {
    setCommand(null);
    if (folder && resumeId) void platform.claude.commandLine(resumeOptions(folder, resumeId)).then(setCommand, () => {});
  }, [folder, resumeId]);
  return command;
}

/** The session takes this pane's place. A shell with something running is closed only after a yes. */
async function continueSession(paneId: string, info: TerminalInfo, resumeId: string): Promise<void> {
  if (!info.cwd) return;
  const busy = () => ["starting", "running", "fullscreen"].includes(useTerminals.getState().infos[info.id]?.state ?? "exited");
  const ask = () => useUi.getState().ask({ title: t("pane.continueStop.title"), body: t("pane.continueStop.body"), action: t("pane.continueStop.action"), danger: true });
  let agreed = false;
  if (busy() && !(agreed = await ask())) return;
  const folder = info.cwd;
  const started = await platform.claude.start(resumeOptions(folder, resumeId), info.cols, info.rows, paneId).catch((error: unknown) => {
    useUi.getState().fail(isFolderGone(error) ? t("folders.gone", { path: folder }) : t("pane.claude.failed"));
    return null;
  });
  if (!started) return;
  // Not forced unless agreed: the desktop refuses if something started meanwhile.
  if (!(await platform.terminals.close(info.id, agreed).catch(() => false))) {
    if (!(await ask())) return void attempt(platform.terminals.close(started.id, true));
    await attempt(platform.terminals.close(info.id, true));
  }
  useTerminals.getState().put(started);
  useWorkspaces.setState((s) => ({ terminalOf: { ...s.terminalOf, [paneId]: started.id } }));
  useWorkspaces.getState().dismissOffer(paneId);
}
