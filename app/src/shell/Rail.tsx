import { Bot, FolderOpen, FolderTree, Settings, SquareTerminal, Command, CircleHelp, type LucideIcon } from "lucide-react";
import { cx } from "../components/cx";
import { Logo } from "../components/Logo";
import { t } from "../i18n";
import { useUi, type Panel, type View } from "../state/ui";
import styles from "./Rail.module.css";

function Item({ id, icon: Icon, current, onClick }: { id: View | Panel; icon: LucideIcon; current: boolean; onClick: () => void }) {
  const label = t(`rail.${id}`);
  return (
    <button type="button" className={cx(styles.item, current && styles.current)} aria-label={label} title={label} aria-current={current || undefined} data-testid={`rail-${id}`} onClick={onClick}>
      <Icon aria-hidden />
    </button>
  );
}

export function Rail() {
  const view = useUi((s) => s.view);
  const panel = useUi((s) => s.panel);
  const { show, togglePanel } = useUi.getState();
  const page = (id: View, icon: LucideIcon) => <Item id={id} icon={icon} current={view === id} onClick={() => show(view === id && id !== "terminals" ? "terminals" : id)} />;
  const side = (id: Panel, icon: LucideIcon) => <Item id={id} icon={icon} current={panel === id} onClick={() => togglePanel(id)} />;
  return (
    <nav className={styles.rail} aria-label={t("rail.label")} data-testid="rail">
      <span className={styles.brand}>
        <Logo size={24} title={t("app.name")} />
      </span>
      {page("terminals", SquareTerminal)}
      {page("claude", Bot)}
      {page("projects", FolderTree)}
      {side("commands", Command)}
      {side("folders", FolderOpen)}
      <span className={styles.gap} />
      {page("help", CircleHelp)}
      {page("settings", Settings)}
    </nav>
  );
}
