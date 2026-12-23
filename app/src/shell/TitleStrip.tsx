// The one strip that is also the title bar: workspaces, + and Resume, then Commands and Folders.
import { ChevronDown, Command, FolderOpen, Plus, RotateCcw } from "lucide-react";
import { useState } from "react";
import { Button, IconButton } from "../components/Button";
import { cx } from "../components/cx";
import { t } from "../i18n";
import { when } from "../lib/format";
import { isMac } from "../lib/os";
import { useModals } from "../state/modals";
import { useSettings } from "../state/settings";
import { useUi, type Panel } from "../state/ui";
import { useWorkspaces } from "../state/workspaces";
import { useChrome } from "./chrome";
import { CommandsHint, hintSeen, rememberHint } from "./CommandsHint";
import { NewMenu } from "./NewMenu";
import { WorkspaceTabs } from "./WorkspaceTabs";
import styles from "./TitleStrip.module.css";

export function TitleStrip() {
  const previous = useWorkspaces((s) => s.previous);
  const hasTerminals = useWorkspaces((s) => s.workspaces.some((w) => w.root));
  const desktop = useSettings((s) => s.info?.platform === "desktop");
  const sidebarHidden = useSettings((s) => s.settings.sidebarHidden);
  const immersive = useChrome((s) => s.immersive);
  const hidden = useChrome((s) => s.hidden);
  const [menu, setMenu] = useState<HTMLElement | null>(null);
  return (
    <header
      className={cx(styles.strip, desktop && !isMac() && styles.caption, immersive && styles.over, hidden && styles.away)}
      data-testid="title-strip"
      data-chrome
      data-edge={sidebarHidden || undefined}
      data-hidden={hidden}
    >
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
      <PanelButtons />
      <NewMenu anchor={menu} onClose={() => setMenu(null)} />
    </header>
  );
}

/** Both put something into the current terminal. */
function PanelButtons() {
  const panel = useUi((s) => s.panel);
  // Said where commands are used, and nowhere it would cover another page's controls.
  const onTerminals = useUi((s) => s.view === "terminals");
  // Not over the welcome or the tour, which say the same.
  const busy = useModals((s) => s.modal !== null);
  const welcomed = useSettings((s) => s.settings.welcomeSeen);
  const [hint, setHint] = useState(() => !hintSeen());
  const dismiss = () => {
    rememberHint();
    setHint(false);
  };
  const button = (id: Panel, icon: React.ReactNode) => (
    <Button
      size="s"
      variant="ghost"
      icon={icon}
      className={cx(styles.panelButton, panel === id && styles.on)}
      aria-pressed={panel === id}
      data-testid={`strip-${id}`}
      onClick={() => {
        if (id === "commands") dismiss();
        useUi.getState().togglePanel(id);
      }}
    >
      {t(`strip.${id}`)}
    </Button>
  );
  return (
    <span className={styles.panels}>
      <span className={styles.commands}>
        {button("commands", <Command />)}
        {hint && onTerminals && welcomed && !busy && <CommandsHint onClose={dismiss} />}
      </span>
      {button("folders", <FolderOpen />)}
    </span>
  );
}
