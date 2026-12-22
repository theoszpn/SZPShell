// The small menu of a clicked link, opened where the click was.
import { AppWindow, Copy, CornerDownRight, ExternalLink, FolderSearch } from "lucide-react";
import { useState } from "react";
import { Menu, MenuItem, MenuTitle } from "../components/Menu";
import { t } from "../i18n";
import { useUi } from "../state/ui";
import { activate, actionsFor, type LinkAction } from "../terminal/links/actions";
import styles from "./LinkMenu.module.css";

const ICONS = { open: ExternalLink, editor: AppWindow, folder: FolderSearch, copy: Copy, go: CornerDownRight };

export function LinkMenu() {
  const link = useUi((s) => s.linkMenu);
  const close = () => useUi.getState().showLinkMenu(null);
  const [anchor, setAnchor] = useState<HTMLElement | null>(null);
  if (!link) return null;
  const label = link.line ? `${link.target}:${link.line}` : link.target;
  const choose = (action: LinkAction) => () => {
    close();
    void activate(action, link);
  };
  return (
    <>
      <span ref={setAnchor} className={styles.anchor} style={{ left: link.x, top: link.y }} />
      {anchor && (
        <Menu open onClose={close} anchor={anchor} label={t("link.menu")} testId="link-menu">
          <MenuTitle>
            <span className={styles.target} title={label}>
              <bdi>{label}</bdi>
            </span>
          </MenuTitle>
          {actionsFor(link).map((action) => {
            const Icon = ICONS[action];
            return (
              <MenuItem key={action} icon={<Icon />} testId={`link-${action}`} onSelect={choose(action)}>
                {action === "editor" && link.line ? t("link.action.editorLine", { line: link.line }) : t(`link.action.${action}`)}
              </MenuItem>
            );
          })}
        </Menu>
      )}
    </>
  );
}
