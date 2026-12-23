import { Circle, CircleDashed, CircleSlash, LoaderCircle, Maximize, PlayCircle } from "lucide-react";
import { Button } from "../../components/Button";
import { useModals } from "../../state/modals";
import { Card } from "../../components/Surface";
import { Kbd } from "../../components/Feedback";
import { t } from "../../i18n";
import { isMac } from "../../lib/os";
import { chordsOf, chordText, shortcutList } from "../../shortcuts";
import { STATE_ICONS, STATES as CLAUDE_STATES, stateWord } from "../claude/StateBadge";
import { useCapabilities, useSettings } from "../../state/settings";
import page from "../Page.module.css";
import styles from "./Help.module.css";

const STATES = [
  ["prompt", Circle],
  ["running", LoaderCircle],
  ["fullscreen", Maximize],
  ["exited", CircleSlash],
  ["starting", CircleDashed],
] as const;

export function HelpView() {
  const chords = chordsOf(useSettings((s) => s.settings.shortcuts));
  const { serial } = useCapabilities();
  return (
    <div className={page.column} data-testid="view-help">
      <h1 className={page.title}>{t("help.title")}</h1>
      <h2 className={page.section}>{t("help.tour")}</h2>
      <p>{t("help.tour.about")}</p>
      <p>
        <Button icon={<PlayCircle />} data-testid="start-tour" onClick={() => useModals.getState().open({ type: "tour" })}>
          {t("help.tour.play")}
        </Button>
      </p>
      <h2 className={page.section}>{t("help.states")}</h2>
      <Card>
        <ul className={styles.states}>
          {STATES.map(([state, Icon]) => (
            <li key={state}>
              <Icon aria-hidden />
              <strong>{t(`pane.state.${state}`)}</strong>
              <span>{t(`help.state.${state}`)}</span>
            </li>
          ))}
        </ul>
      </Card>
      <h2 className={page.section}>{t("help.claude")}</h2>
      <Card>
        <ul className={styles.states} data-testid="help-claude-states">
          {CLAUDE_STATES.map((state) => {
            const Icon = STATE_ICONS[state];
            return (
              <li key={state}>
                <Icon aria-hidden />
                <strong>{stateWord(state)}</strong>
                <span>{t(`help.claude.${state}`)}</span>
              </li>
            );
          })}
        </ul>
      </Card>
      <h2 className={page.section}>{t("help.shortcuts")}</h2>
      <p className={page.muted}>{t("help.shortcuts.note")}</p>
      <Card>
        <ul className={styles.keys}>
          {shortcutList().map((shortcut) => (
            <li key={shortcut.id}>
              <span>{t(shortcut.labelKey)}</span>
              <Kbd>{chordText(chords[shortcut.id])}</Kbd>
            </li>
          ))}
        </ul>
      </Card>
      <h2 className={page.section}>{t("help.stored")}</h2>
      <p>{t("help.stored.body")}</p>
      <p>{t("settings.privacy.history")}</p>
      <p>{t("settings.privacy.output")}</p>
      <h2 className={page.section}>{t("help.limits")}</h2>
      <p>{t("help.limits.plain")}</p>
      {!isMac() && <p>{t("help.limits.cmd")}</p>}
      {serial && <p>{t("help.limits.serial")}</p>}
      <p>{t("help.limits.claude")}</p>
    </div>
  );
}
