// The window: rail, strip, terminals, and what opens over or beside them (SPEC 7.1).
import { useEffect } from "react";
import { cx } from "../components/cx";
import { ScrollRegion } from "../components/ScrollRegion";
import { t, useLanguage } from "../i18n";
import { useModals } from "../state/modals";
import { useSettings } from "../state/settings";
import { useUi } from "../state/ui";
import { ClaudeView } from "../views/claude/ClaudeView";
import { ClaudeDialogs } from "../views/claude/Dialogs";
import { CommandsPanel } from "../views/commands/CommandsPanel";
import { FoldersPanel } from "../views/folders/FoldersPanel";
import { HelpView } from "../views/help/HelpView";
import { ProjectsView } from "../views/projects/ProjectsView";
import { SettingsView } from "../views/settings/SettingsView";
import { TerminalsView } from "../views/terminals/TerminalsView";
import { Welcome } from "../views/welcome/Welcome";
import { Palette } from "../views/palette/Palette";
import { ConfirmCommands } from "../views/projects/ConfirmCommands";
import { QuickTerminal } from "../views/quick/QuickTerminal";
import { useAutoHide, useChrome, useImmersive } from "./chrome";
import { Modals } from "./Modals";
import { DangerDialog } from "./DangerDialog";
import { Dialogs } from "./Dialogs";
import { LinkMenu } from "./LinkMenu";
import { OutputSheet } from "./OutputSheet";
import { Notice } from "./Notice";
import { Rail } from "./Rail";
import { useShortcuts } from "./useShortcuts";
import { TitleStrip } from "./TitleStrip";
import styles from "./App.module.css";

const VIEWS = { claude: ClaudeView, projects: ProjectsView, settings: SettingsView, help: HelpView };
const PANELS = { commands: CommandsPanel, folders: FoldersPanel };

export function App() {
  // Subscribing here re-renders the whole tree when the language changes.
  useLanguage((s) => s.language);
  const view = useUi((s) => s.view);
  const panel = useUi((s) => s.panel);
  const sidebarHidden = useSettings((s) => s.settings.sidebarHidden);
  const welcome = useSettings((s) => !s.settings.welcomeSeen);
  const touring = useModals((s) => s.modal?.type === "tour");
  const immersive = useImmersive();
  useShortcuts();
  useAutoHide(immersive);

  // A file dropped outside a drop target must not replace the app with that file.
  useEffect(() => {
    const block = (event: DragEvent) => event.preventDefault();
    window.addEventListener("dragover", block);
    window.addEventListener("drop", block);
    return () => {
      window.removeEventListener("dragover", block);
      window.removeEventListener("drop", block);
    };
  }, []);

  const Full = view === "terminals" ? null : VIEWS[view];
  const Side = panel ? PANELS[panel] : null;

  return (
    <>
      {/* Neither the welcome nor the tour (both outside this tree) lets anything behind take a key or the focus. */}
      <div className={styles.app} inert={welcome || touring}>
        {!sidebarHidden && <Rail />}
        <div className={styles.main} data-immersive={immersive || undefined}>
          {immersive && <div className={styles.hotZone} onPointerEnter={() => useChrome.getState().reveal()} />}
          <TitleStrip />
          <div className={styles.content}>
            <main className={styles.stage}>
              {/* Terminals stay alive and keep their size behind a full view. */}
              <div className={cx(styles.layer, Full && styles.behind)} inert={Full !== null}>
                <TerminalsView />
              </div>
              {Full && (
                // A page that scrolls must be reachable by the keyboard.
                <ScrollRegion key={view} className={cx(styles.layer, styles.full)} label={t(`rail.${view}`)} autoFocus={view !== "claude"}>
                  <Full />
                </ScrollRegion>
              )}
              <ClaudeDialogs />
              <QuickTerminal />
              <OutputSheet />
            </main>
            {/* Under its buttons, at the right end of the title strip. */}
            {Side && <Side />}
          </div>
        </div>
        <Palette />
        <Modals />
        <ConfirmCommands />
        <Dialogs />
        <DangerDialog />
        <LinkMenu />
        <Notice />
      </div>
      {welcome && <Welcome />}
    </>
  );
}
