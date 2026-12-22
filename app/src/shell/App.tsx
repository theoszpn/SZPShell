// The window: rail, strip, terminals, and what opens over or beside them (SPEC 7.1).
import { useEffect } from "react";
import { cx } from "../components/cx";
import { ScrollRegion } from "../components/ScrollRegion";
import { t, useLanguage } from "../i18n";
import { useSettings } from "../state/settings";
import { useUi } from "../state/ui";
import { ClaudeView } from "../views/claude/ClaudeView";
import { CommandsPanel } from "../views/commands/CommandsPanel";
import { FoldersPanel } from "../views/folders/FoldersPanel";
import { HelpView } from "../views/help/HelpView";
import { ProjectsView } from "../views/projects/ProjectsView";
import { SettingsView } from "../views/settings/SettingsView";
import { TerminalsView } from "../views/terminals/TerminalsView";
import { Palette } from "../views/palette/Palette";
import { ConfirmCommands } from "../views/projects/ConfirmCommands";
import { QuickTerminal } from "../views/quick/QuickTerminal";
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
  useShortcuts();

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
    <div className={styles.app}>
      {!sidebarHidden && <Rail />}
      <div className={styles.main}>
        <TitleStrip />
        <div className={styles.content}>
          {Side && <Side />}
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
            <QuickTerminal />
            <OutputSheet />
          </main>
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
  );
}
