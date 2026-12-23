// Everything under the header of a running terminal: the screen with its blocks, find, the input box.
// Used by a pane of a workspace and by the shell beside a Claude Code session.
import type { TerminalInfo } from "@szpshell/core/types";
import { X } from "lucide-react";
import { useEffect, useLayoutEffect, useRef, useState, type ReactNode } from "react";
import { Button, IconButton } from "../components/Button";
import { t } from "../i18n";
import { useSettings } from "../state/settings";
import { useTerminals } from "../state/terminals";
import { useUi } from "../state/ui";
import { RecipeBar } from "../views/commands/RecipeBar";
import { ConnectionHelp } from "../views/machines/ConnectionHelp";
import { SerialBar } from "../views/machines/SerialBar";
import { BlockLayer } from "./BlockLayer";
import type { TerminalController } from "./controller";
import { FindBar } from "./FindBar";
import { InputSlot } from "./InputBox";
import { controller } from "./registry";
import styles from "./Pane.module.css";

interface Props {
  info: TerminalInfo;
  surface: "light" | "dark";
  /** The pane that takes the typing among its neighbours. */
  active: boolean;
  /** It may take the keyboard now: active and on screen. */
  focusable: boolean;
  maximized?: boolean;
  header: ReactNode;
  offer?: ReactNode;
  onRestart: () => void;
  onClose: () => void;
}

export function LivePane({ info, surface, active, focusable, maximized = false, header, offer, onRestart, onClose }: Props) {
  const screen = useRef<HTMLDivElement>(null);
  const [terminal, setTerminal] = useState<TerminalController | null>(null);
  const findOpen = useUi((s) => s.findIn === info.id);
  const view = useUi((s) => s.view);
  // Plain mode, full-screen programs, Claude Code and ended terminals use the whole pane.
  const boxed = info.mode === "improved" && info.kind !== "claude" && info.kind !== "serial" && info.state !== "fullscreen" && info.state !== "exited" && info.integration !== "none";

  // A Claude Code terminal is one xterm: the Claude view borrows it, and the pane takes it back after.
  const lent = view === "claude" && info.kind === "claude";

  useLayoutEffect(() => {
    if (lent) return;
    const found = controller(info.id);
    found.mount(screen.current!, surface);
    setTerminal(found);
    return () => found.unmount();
    // The surface is applied by the effect below; mounting again for it would blink.
  }, [info.id, lent]); // eslint-disable-line

  useEffect(() => terminal?.setSurface(surface), [terminal, surface]);

  const question = useUi((s) => s.question);
  useEffect(() => {
    if (!focusable || question || findOpen) return;
    // Focus already in this pane (a header button reached with Tab) stays where the user put it.
    if (!screen.current?.closest("[data-pane-id]")?.contains(document.activeElement)) terminal?.focus();
  }, [focusable, terminal, question, findOpen]);

  // Maximising or restoring hands the keyboard back to the terminal.
  const wasMaximized = useRef(maximized);
  useEffect(() => {
    if (wasMaximized.current === maximized) return;
    wasMaximized.current = maximized;
    if (active) terminal?.focus();
  }, [maximized, active, terminal]);

  return (
    <>
      {header}
      {offer}
      <RecipeBar terminalId={info.id} />
      <div className={styles.body}>
        <div ref={screen} className={styles.screen} data-testid="terminal-screen" />
        {terminal && info.mode === "improved" && info.kind !== "claude" && info.state !== "fullscreen" && <BlockLayer terminal={terminal} info={info} />}
        {findOpen && terminal && <FindBar terminal={terminal} />}
      </div>
      {info.kind === "serial" && <SerialBar info={info} />}
      {info.state === "exited" && info.kind === "ssh" && <ConnectionHelp info={info} />}
      {info.mode === "improved" && info.integration === "none" && info.kind !== "serial" && info.state !== "starting" && <p className={styles.quiet}>{t("pane.noMarkers")}</p>}
      <PlainWarning info={info} />
      {boxed && terminal && <InputSlot info={info} terminal={terminal} active={active} />}
      {info.state === "exited" && (
        <div className={styles.ended}>
          <span>{t("pane.exited")}</span>
          <Button size="s" onClick={onRestart}>
            {t("pane.restart")}
          </Button>
          <Button size="s" variant="ghost" onClick={onClose}>
            {t("action.close")}
          </Button>
        </div>
      )}
    </>
  );
}

/** Plain mode has no confirmation of destructive commands: said once for each terminal. */
function PlainWarning({ info }: { info: TerminalInfo }) {
  const enabled = useSettings((s) => s.settings.dangerWarnings);
  const told = useTerminals((s) => s.plainTold[info.id]);
  const shown = info.mode === "plain" && enabled && !told && info.kind !== "claude";
  useEffect(() => {
    // Leaving plain mode counts as read.
    if (!shown) return;
    return () => {
      if (useTerminals.getState().infos[info.id]?.mode === "improved") useTerminals.getState().tellPlain(info.id);
    };
  }, [shown, info.id]);
  if (!shown) return null;
  return (
    <p className={styles.quiet} data-testid="plain-warning">
      <span className={styles.wrap}>{t("danger.plain")}</span>
      <IconButton size="s" label={t("action.dismiss")} onClick={() => useTerminals.getState().tellPlain(info.id)}>
        <X />
      </IconButton>
    </p>
  );
}
