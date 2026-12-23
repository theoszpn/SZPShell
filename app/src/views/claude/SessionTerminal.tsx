// The real terminal of a session, without input box or blocks: Claude Code draws its own screen.
import { useEffect, useLayoutEffect, useRef, useState } from "react";
import { t } from "../../i18n";
import { useSurface } from "../../state/settings";
import { useTerminals } from "../../state/terminals";
import { useUi } from "../../state/ui";
import type { TerminalController } from "../../terminal/controller";
import { FindBar } from "../../terminal/FindBar";
import { controller } from "../../terminal/registry";
import styles from "./claude.module.css";

export function SessionTerminal({ terminalId, focus, name }: { terminalId: string; focus?: boolean; name: string }) {
  const known = useTerminals((s) => Boolean(s.infos[terminalId]));
  const surface = useSurface();
  const screen = useRef<HTMLDivElement>(null);
  const [terminal, setTerminal] = useState<TerminalController | null>(null);
  const busy = useUi((s) => s.question !== null);
  const finding = useUi((s) => s.findIn === terminalId);

  useLayoutEffect(() => {
    if (!known) return;
    const found = controller(terminalId);
    found.mount(screen.current!, surface);
    setTerminal(found);
    return () => found.unmount();
    // The surface is applied by the effect below; mounting again for it would blink.
  }, [terminalId, known]); // eslint-disable-line

  useEffect(() => terminal?.setSurface(surface), [terminal, surface]);
  useEffect(() => {
    if (focus && !busy) terminal?.focus();
  }, [focus, terminal, busy]);

  return (
    <div className={styles.terminal} data-theme={surface} data-term={surface} data-session-terminal={terminalId} role="group" aria-label={t("pane.label", { name })}>
      {known ? <div ref={screen} className={styles.screen} data-testid="terminal-screen" /> : <p className={styles.gone}>{t("claude.terminal.gone")}</p>}
      {finding && terminal && <FindBar terminal={terminal} />}
    </div>
  );
}
