// The terminal that drops over the current view. Hidden, it keeps running.
import { ChevronUp, Power } from "lucide-react";
import { useEffect, useLayoutEffect, useRef, useState } from "react";
import { IconButton } from "../../components/Button";
import { t } from "../../i18n";
import { middlePath } from "../../lib/paths";
import { useSurface } from "../../state/settings";
import { useQuick } from "../../state/quick";
import { useTerminals } from "../../state/terminals";
import { InputSlot } from "../../terminal/InputBox";
import type { TerminalController } from "../../terminal/controller";
import { controller } from "../../terminal/registry";
import styles from "./QuickTerminal.module.css";

export function QuickTerminal() {
  const open = useQuick((s) => s.open);
  const id = useQuick((s) => s.terminalId);
  const info = useTerminals((s) => (id ? s.infos[id] : undefined));
  const surface = useSurface();
  const screen = useRef<HTMLDivElement>(null);
  const [terminal, setTerminal] = useState<TerminalController | null>(null);
  const shown = open && info !== undefined;

  useLayoutEffect(() => {
    if (!shown) return;
    const found = controller(info.id);
    found.mount(screen.current!, surface);
    setTerminal(found);
    const before = document.activeElement as HTMLElement | null;
    return () => {
      found.unmount();
      setTerminal(null);
      requestAnimationFrame(() => before?.isConnected && before.focus());
    };
  }, [shown, info?.id]); // eslint-disable-line

  useEffect(() => terminal?.setSurface(surface), [terminal, surface]);
  useEffect(() => terminal?.focus(), [terminal]);

  if (!shown) return null;
  const { hide, end } = useQuick.getState();
  return (
    <section className={styles.layer} data-testid="quick-terminal" data-term={surface} data-theme={surface} data-pane-id="quick" aria-label={t("quick.title")}>
      <header className={styles.header}>
        <strong>{t("quick.title")}</strong>
        <span title={info.cwd ?? ""}>{info.cwd ? middlePath(info.cwd, 60) : ""}</span>
        <IconButton size="s" label={t("quick.end")} data-testid="quick-end" onClick={end}>
          <Power />
        </IconButton>
        <IconButton size="s" label={t("quick.hide")} data-testid="quick-hide" onClick={hide}>
          <ChevronUp />
        </IconButton>
      </header>
      <div className={styles.body}>
        <div ref={screen} className={styles.screen} data-testid="terminal-screen" />
      </div>
      {terminal && info.mode === "improved" && info.state !== "fullscreen" && info.state !== "exited" && <InputSlot info={info} terminal={terminal} active />}
    </section>
  );
}
