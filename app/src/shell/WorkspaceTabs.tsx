import { ChevronDown, Pencil, Save, X } from "lucide-react";
import { useState, type KeyboardEvent } from "react";
import { cx } from "../components/cx";
import { Menu, MenuItem } from "../components/Menu";
import { t } from "../i18n";
import { useUi } from "../state/ui";
import { useWorkspaces } from "../state/workspaces";
import styles from "./WorkspaceTabs.module.css";

export function WorkspaceTabs() {
  const workspaces = useWorkspaces((s) => s.workspaces);
  const activeId = useWorkspaces((s) => s.activeId);
  const inTerminals = useUi((s) => s.view === "terminals");
  const [menu, setMenu] = useState<{ id: string; anchor: HTMLElement } | null>(null);
  const [editing, setEditing] = useState<string | null>(null);
  const [savedName, setSavedName] = useState<string | null>(null);
  const { select, rename, save, closeWorkspace } = useWorkspaces.getState();
  const current = workspaces.find((w) => w.id === menu?.id);
  const shownTab = workspaces.find((w) => w.id === activeId);

  const act = (action: (id: string) => void) => () => {
    const id = menu!.id;
    setMenu(null);
    action(id);
  };

  const move = (event: KeyboardEvent, index: number) => {
    const step = event.key === "ArrowRight" ? 1 : event.key === "ArrowLeft" ? -1 : 0;
    if (!step) return;
    const next = workspaces[(index + step + workspaces.length) % workspaces.length]!;
    select(next.id);
    requestAnimationFrame(() => document.querySelector<HTMLElement>(`[data-workspace-tab="${next.id}"] [role=tab]`)?.focus());
  };

  return (
    <div className={styles.tabs}>
      {/* display: contents lets the options button sit visually beside the active tab without being
          a child of the tablist, which may hold tabs only. */}
      <div className={styles.list} role="tablist" aria-label={t("strip.workspaces")}>
      {workspaces.map((workspace, index) => {
        const active = workspace.id === activeId;
        return (
          <span key={workspace.id} role="presentation" className={cx(styles.tab, active && inTerminals && styles.active)} style={{ order: index * 2 }} data-workspace-tab={workspace.id}>
            {editing === workspace.id ? (
              <input
                className={styles.name}
                autoFocus
                defaultValue={workspace.name}
                aria-label={t("tab.nameField")}
                data-testid="workspace-name"
                onFocus={(e) => e.target.select()}
                onBlur={(e) => {
                  rename(workspace.id, e.target.value);
                  setEditing(null);
                }}
                onKeyDown={(e) => {
                  if (e.key === "Enter") e.currentTarget.blur();
                  if (e.key === "Escape") setEditing(null);
                }}
              />
            ) : (
              <button
                type="button"
                role="tab"
                aria-selected={active}
                tabIndex={active ? 0 : -1}
                className={styles.label}
                data-testid="workspace-tab"
                title={workspace.name}
                onClick={() => select(workspace.id)}
                onDoubleClick={() => setEditing(workspace.id)}
                onContextMenu={(e) => {
                  e.preventDefault();
                  setMenu({ id: workspace.id, anchor: e.currentTarget });
                }}
                onKeyDown={(e) => move(e, index)}
              >
                {workspace.name}
              </button>
            )}
          </span>
        );
      })}
      </div>
      {shownTab && editing !== shownTab.id && (
        <button
          type="button"
          className={cx(styles.options, inTerminals && styles.optionsActive)}
          style={{ order: workspaces.indexOf(shownTab) * 2 + 1 }}
          aria-label={t("tab.options", { name: shownTab.name })}
          title={t("tab.options", { name: shownTab.name })}
          aria-haspopup="menu"
          data-testid="workspace-options"
          onClick={(e) => setMenu({ id: shownTab.id, anchor: e.currentTarget })}
        >
          <ChevronDown aria-hidden />
        </button>
      )}
      <Menu open={menu !== null} onClose={() => setMenu(null)} anchor={menu?.anchor ?? null} label={t("tab.options", { name: current?.name ?? "" })}>
        <MenuItem icon={<Pencil />} testId="workspace-rename" onSelect={act(setEditing)}>
          {t("tab.rename")}
        </MenuItem>
        {current?.root && (
          <MenuItem
            icon={<Save />}
            testId="workspace-save"
            onSelect={act((id) => {
              save(id);
              setSavedName(current.name);
              setTimeout(() => setSavedName(null), 2500);
            })}
          >
            {t("tab.save")}
          </MenuItem>
        )}
        <MenuItem icon={<X />} testId="workspace-close" onSelect={act((id) => void closeWorkspace(id))}>
          {t("tab.close")}
        </MenuItem>
      </Menu>
      {savedName && (
        <span className={styles.saved} style={{ order: workspaces.length * 2 }} role="status">
          {t("tab.saved", { name: savedName })}
        </span>
      )}
    </div>
  );
}
