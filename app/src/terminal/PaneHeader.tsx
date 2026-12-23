import type { TerminalInfo, TerminalKind } from "@szpshell/core/types";
import { Bell, BellOff, ChevronDown, Circle, CircleDashed, CircleSlash, Columns2, Ellipsis, Folder, GitBranch, LoaderCircle, Maximize, Maximize2, Minimize2, Network, Rows2, Search, Sparkles, SquareChevronRight, SquareTerminal, SquareDashedBottomCode, Type, Usb, WandSparkles, X, type LucideIcon } from "lucide-react";
import { useEffect, useState, type PointerEvent } from "react";
import { IconButton } from "../components/Button";
import { cx } from "../components/cx";
import { Menu, MenuItem, MenuNote, MenuTitle } from "../components/Menu";
import { t } from "../i18n";
import { cleanTitle } from "../lib/sanitize";
import { platform } from "../platform";
import { useUi } from "../state/ui";
import { useTerminals } from "../state/terminals";
import { useWorkspaces } from "../state/workspaces";
import { goTo } from "./goTo";
import { PathCrumbs } from "./PathCrumbs";
import styles from "./PaneHeader.module.css";

export const KIND_ICONS: Record<TerminalKind, LucideIcon> = {
  powershell: SquareTerminal,
  pwsh: SquareTerminal,
  cmd: SquareDashedBottomCode,
  gitbash: SquareChevronRight,
  wsl: SquareChevronRight,
  zsh: SquareChevronRight,
  bash: SquareChevronRight,
  ssh: Network,
  serial: Usb,
  claude: Sparkles,
};

/** A shape and a word for every state: the colour only repeats them. */
const STATE_ICONS = { starting: CircleDashed, prompt: Circle, running: LoaderCircle, fullscreen: Maximize, exited: CircleSlash } as const;

interface Props {
  paneId: string;
  info: TerminalInfo;
  maximized: boolean;
  onDragStart: (event: PointerEvent) => void;
}

export function PaneHeader({ paneId, info, maximized, onDragStart }: Props) {
  const { open, closePane, toggleMaximize } = useWorkspaces.getState();
  const Kind = KIND_ICONS[info.kind];
  const State = STATE_ICONS[info.state];
  const failed = info.state === "exited" && !!info.exitCode;
  const stateLabel = failed ? t("pane.state.exitedCode", { code: info.exitCode! }) : t(`pane.state.${info.state}`);
  const [folders, setFolders] = useState<HTMLElement | null>(null);
  const [more, setMore] = useState<HTMLElement | null>(null);
  const improved = info.mode === "improved";
  const modeLabel = t(improved ? "pane.toPlain" : "pane.toImproved");
  const name = cleanTitle(info.title);

  return (
    <header className={styles.header} data-testid="pane-header" aria-label={t("pane.header", { name })} onPointerDown={onDragStart} onDoubleClick={(e) => !(e.target as Element).closest("button") && toggleMaximize(paneId)}>
      <span className={styles.kind} role="img" aria-label={t(`pane.kind.${info.kind}`)} title={`${t(`pane.kind.${info.kind}`)} · ${name}`}>
        <Kind />
      </span>
      {info.cwd ? (
        <>
          <PathCrumbs path={info.cwd} onGo={(path) => void goTo(info.id, paneId, path)} />
          <button type="button" className={styles.arrow} aria-label={t("pane.subfolders")} title={t("pane.subfolders")} data-testid="subfolders" onClick={(e) => setFolders(e.currentTarget)}>
            <ChevronDown />
          </button>
        </>
      ) : (
        // A remote machine or a board has no folder here: its own name says where this is.
        <span className={styles.unknown}>{info.kind === "ssh" || info.kind === "serial" ? name : t("pane.noFolder")}</span>
      )}
      {info.gitBranch && (
        <span className={styles.branch} title={t("pane.branch", { name: info.gitBranch })}>
          <GitBranch aria-hidden />
          <span>{cleanTitle(info.gitBranch, 40)}</span>
        </span>
      )}
      <span className={styles.end}>
        {/* A board's own bar says whether it is connected. */}
        {info.kind !== "serial" && (
          <span className={cx(styles.state, info.state === "running" && styles.running, failed && styles.failed)} data-testid="pane-state" data-state={info.state} title={stateLabel}>
            <State aria-hidden />
            <span className={styles.word}>{stateLabel}</span>
          </span>
        )}
        <span className={styles.actions}>
          <IconButton size="s" label={t("pane.splitRight")} data-testid="split-right" onClick={() => void open({ beside: paneId, side: "right" })}>
            <Columns2 />
          </IconButton>
          <IconButton size="s" label={t("pane.splitDown")} data-testid="split-down" onClick={() => void open({ beside: paneId, side: "bottom" })}>
            <Rows2 />
          </IconButton>
          <IconButton size="s" label={t(maximized ? "pane.restore" : "pane.maximize")} data-testid="maximize" onClick={() => toggleMaximize(paneId)}>
            {maximized ? <Minimize2 /> : <Maximize2 />}
          </IconButton>
          <IconButton size="s" label={modeLabel} data-testid="toggle-mode" onClick={() => platform.terminals.setMode(info.id, improved ? "plain" : "improved")}>
            {improved ? <Type /> : <WandSparkles />}
          </IconButton>
          <IconButton size="s" label={t("pane.more")} data-testid="pane-more" onClick={(e) => setMore(e.currentTarget)}>
            <Ellipsis />
          </IconButton>
          <IconButton size="s" label={t("pane.close")} data-testid="close-pane" onClick={() => void closePane(paneId)}>
            <X />
          </IconButton>
        </span>
      </span>
      <Subfolders anchor={folders} path={info.cwd} onClose={() => setFolders(null)} onGo={(path) => void goTo(info.id, paneId, path)} />
      <More anchor={more} paneId={paneId} terminalId={info.id} onClose={() => setMore(null)} />
    </header>
  );
}

/** The header of a Claude Code pane whose program is not running: it moves, splits and closes like any pane. */
export function IdleHeader({ paneId, name, folder, maximized, onDragStart }: { paneId: string; name: string; folder: string | null; maximized: boolean; onDragStart: (event: PointerEvent) => void }) {
  const { open, closePane, toggleMaximize } = useWorkspaces.getState();
  const Kind = KIND_ICONS.claude;
  return (
    <header className={styles.header} data-testid="pane-header" aria-label={t("pane.header", { name })} onPointerDown={onDragStart} onDoubleClick={(e) => !(e.target as Element).closest("button") && toggleMaximize(paneId)}>
      <span className={styles.kind} role="img" aria-label={t("pane.kind.claude")} title={`${t("pane.kind.claude")} · ${name}`}>
        <Kind />
      </span>
      <span className={styles.unknown} title={folder ?? undefined}>
        {name}
      </span>
      <span className={styles.end}>
        <span className={styles.actions}>
          <IconButton size="s" label={t("pane.splitRight")} data-testid="split-right" onClick={() => void open({ beside: paneId, side: "right" })}>
            <Columns2 />
          </IconButton>
          <IconButton size="s" label={t("pane.splitDown")} data-testid="split-down" onClick={() => void open({ beside: paneId, side: "bottom" })}>
            <Rows2 />
          </IconButton>
          <IconButton size="s" label={t(maximized ? "pane.restore" : "pane.maximize")} data-testid="maximize" onClick={() => toggleMaximize(paneId)}>
            {maximized ? <Minimize2 /> : <Maximize2 />}
          </IconButton>
          <IconButton size="s" label={t("pane.close")} data-testid="close-pane" onClick={() => void closePane(paneId)}>
            <X />
          </IconButton>
        </span>
      </span>
    </header>
  );
}

function Subfolders({ anchor, path, onClose, onGo }: { anchor: HTMLElement | null; path: string | null; onClose: () => void; onGo: (path: string) => void }) {
  const [dirs, setDirs] = useState<{ name: string; path: string }[] | "loading" | "failed">("loading");
  useEffect(() => {
    if (!anchor || !path) return;
    let live = true;
    setDirs("loading");
    platform.files.list(path).then(
      (entries) => live && setDirs(entries ? entries.filter((e) => e.dir) : "failed"),
      () => live && setDirs("failed"),
    );
    return () => void (live = false);
  }, [anchor, path]);
  return (
    <Menu open={anchor !== null} onClose={onClose} anchor={anchor} label={t("pane.subfolders")} testId="subfolder-menu">
      {dirs === "loading" && <MenuNote>{t("pane.subfolders.loading")}</MenuNote>}
      {dirs === "failed" && <MenuNote error>{t("pane.subfolders.failed")}</MenuNote>}
      {Array.isArray(dirs) && dirs.length === 0 && <MenuNote>{t("pane.subfolders.empty")}</MenuNote>}
      {Array.isArray(dirs) &&
        dirs.map((dir) => (
          <MenuItem
            key={dir.path}
            icon={<Folder />}
            onSelect={() => {
              onClose();
              onGo(dir.path);
            }}
          >
            {dir.name}
          </MenuItem>
        ))}
    </Menu>
  );
}

function More({ anchor, paneId, terminalId, onClose }: { anchor: HTMLElement | null; paneId: string; terminalId: string; onClose: () => void }) {
  const workspaces = useWorkspaces((s) => s.workspaces);
  const move = useWorkspaces((s) => s.moveToWorkspace);
  const notified = useTerminals((s) => s.infos[terminalId]?.notifications ?? true);
  const others = workspaces.filter((w) => !JSON.stringify(w.root).includes(`"${paneId}"`));
  const go = (action: () => void) => () => {
    onClose();
    action();
  };
  return (
    <Menu open={anchor !== null} onClose={onClose} anchor={anchor} align="end" label={t("pane.more")}>
      <MenuItem icon={<Search />} testId="find-open" onSelect={go(() => useUi.getState().setFindIn(terminalId))}>
        {t("pane.find")}
      </MenuItem>
      <MenuItem icon={notified ? <Bell /> : <BellOff />} testId="toggle-notifications" onSelect={go(() => platform.terminals.setNotifications(terminalId, !notified))}>
        {t(notified ? "pane.notifyOff" : "pane.notifyOn")}
      </MenuItem>
      <MenuTitle>{t("pane.moveTo")}</MenuTitle>
      {others.map((w) => (
        <MenuItem key={w.id} onSelect={go(() => move(paneId, w.id))}>
          {w.name}
        </MenuItem>
      ))}
      <MenuItem testId="move-new" onSelect={go(() => move(paneId, null))}>
        {t("pane.moveNew")}
      </MenuItem>
    </Menu>
  );
}
