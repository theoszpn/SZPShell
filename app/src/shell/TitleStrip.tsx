// The one strip that is also the title bar: workspaces, + and Resume.
import { ChevronDown, Plus, RotateCcw } from "lucide-react";
import { useState } from "react";
import { Button, IconButton } from "../components/Button";
import { t } from "../i18n";
import { when } from "../lib/format";
import { useSettings } from "../state/settings";
import { useWorkspaces } from "../state/workspaces";
import { NewMenu } from "./NewMenu";
import { WorkspaceTabs } from "./WorkspaceTabs";
import styles from "./TitleStrip.module.css";

export function TitleStrip() {
  const previous = useWorkspaces((s) => s.previous);
  const hasTerminals = useWorkspaces((s) => s.workspaces.some((w) => w.root));
  const desktop = useSettings((s) => s.info?.platform === "desktop");
  const [menu, setMenu] = useState<HTMLElement | null>(null);
  return (
    <header className={desktop ? `${styles.strip} ${styles.caption}` : styles.strip} data-testid="title-strip">
      <WorkspaceTabs />
      <span className={styles.add}>
        <IconButton size="s" label={t("strip.new")} data-testid="new-terminal" onClick={() => void useWorkspaces.getState().open()}>
          <Plus />
        </IconButton>
        <button type="button" className={styles.arrow} aria-label={t("strip.newMenu")} title={t("strip.newMenu")} aria-haspopup="menu" data-testid="new-menu" onClick={(e) => setMenu(menu ? null : e.currentTarget)}>
          <ChevronDown aria-hidden />
        </button>
      </span>
      {/* The start screen already offers it, large and explained. */}
      {previous && hasTerminals && (
        <Button size="s" variant="ghost" icon={<RotateCcw />} title={when(previous.savedAt)} data-testid="strip-resume" onClick={() => useWorkspaces.getState().resume()}>
          {t("strip.resume")}
        </Button>
      )}
      <NewMenu anchor={menu} onClose={() => setMenu(null)} />
    </header>
  );
}
