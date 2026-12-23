// The frame of the Commands and Folders panels: 300 px, closed again by its button, Esc or a second
// click on its button in the title strip, unless pinned.
import { Pin, PinOff, X } from "lucide-react";
import { useEffect, useRef, type ReactNode } from "react";
import { IconButton } from "../components/Button";
import { t } from "../i18n";
import { sessionOfPane } from "../state/companion";
import { useUi } from "../state/ui";
import { activeWorkspace, useWorkspaces } from "../state/workspaces";
import styles from "./SidePanel.module.css";

export function SidePanel({ title, testId, children }: { title: string; testId: string; children: ReactNode }) {
  const pinned = useUi((s) => s.pinned);
  const ref = useRef<HTMLElement>(null);
  useEffect(() => {
    const before = document.activeElement as HTMLElement | null;
    // A search field asks for the keyboard; otherwise the panel itself takes it.
    (ref.current?.querySelector<HTMLElement>("[data-autofocus]") ?? ref.current)?.focus();
    return () => {
      if (document.activeElement && document.activeElement !== document.body) return;
      // Not into a pane that is no longer the active one: the panel may just have opened another.
      const pane = before?.closest<HTMLElement>("[data-pane-id]")?.dataset["paneId"];
      // A shell beside a session belongs to no workspace: it is always the right place to go back to.
      if (!pane || sessionOfPane(pane) || pane === activeWorkspace(useWorkspaces.getState())?.activePaneId) before?.focus();
    };
  }, []);
  return (
    <aside ref={ref} tabIndex={-1} className={styles.panel} aria-label={title} data-testid={testId}>
      <header className={styles.header}>
        <h2 className={styles.title}>{title}</h2>
        <IconButton size="s" label={t("panel.pin")} active={pinned} onClick={() => useUi.getState().setPinned(!pinned)}>
          {pinned ? <PinOff /> : <Pin />}
        </IconButton>
        <IconButton size="s" label={t("panel.close")} data-testid="panel-close" onClick={() => useUi.getState().closePanel()}>
          <X />
        </IconButton>
      </header>
      <div className={styles.body}>{children}</div>
    </aside>
  );
}
