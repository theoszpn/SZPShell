import { useState, type KeyboardEvent } from "react";
import { Button } from "../../components/Button";
import { Card } from "../../components/Surface";
import { t } from "../../i18n";
import { chordOf, chordsOf, chordText, shortcutList, type ShortcutId } from "../../shortcuts";
import { useSettings } from "../../state/settings";
import styles from "./Settings.module.css";

export function Shortcuts() {
  const overrides = useSettings((s) => s.settings.shortcuts);
  const update = useSettings((s) => s.update);
  const chords = chordsOf(overrides);
  const [recording, setRecording] = useState<ShortcutId | null>(null);
  const [problem, setProblem] = useState<{ id: ShortcutId; text: string } | null>(null);

  const record = (event: KeyboardEvent, id: ShortcutId) => {
    if (recording !== id || ["Control", "Shift", "Alt", "AltGraph", "Meta"].includes(event.key)) return;
    event.preventDefault();
    event.stopPropagation();
    if (event.key === "Escape" || event.key === "Tab") return setRecording(null);
    const chord = chordOf(event);
    if (!chord) return setProblem({ id, text: t("settings.shortcuts.invalid") });
    const taken = shortcutList().find((s) => s.id !== id && chords[s.id] === chord);
    if (taken) return setProblem({ id, text: t("settings.shortcuts.taken", { name: t(taken.labelKey) }) });
    update({ shortcuts: { ...overrides, [id]: chord } });
    setProblem(null);
    setRecording(null);
  };

  const reset = (id: ShortcutId) => {
    const { [id]: _gone, ...rest } = overrides;
    update({ shortcuts: rest });
    setProblem(null);
  };

  return (
    <>
      <p className={styles.hint}>{t("settings.shortcuts.hint")}</p>
      <Card className={styles.card}>
        {shortcutList().map((shortcut) => (
          <div key={shortcut.id} className={styles.shortcut}>
            <span className={styles.label}>
              {t(shortcut.labelKey)}
              {problem?.id === shortcut.id && <small role="alert">{problem.text}</small>}
            </span>
            {overrides[shortcut.id] && (
              <Button size="s" variant="ghost" onClick={() => reset(shortcut.id)}>
                {t("settings.shortcuts.reset")}
              </Button>
            )}
            <button
              type="button"
              className={styles.chord}
              data-capture-keys={recording === shortcut.id || undefined}
              data-testid={`shortcut-${shortcut.id}`}
              // The name starts with what is written on the button.
              aria-label={`${recording === shortcut.id ? t("settings.shortcuts.press") : chordText(chords[shortcut.id])} ${t("settings.shortcuts.change", { name: t(shortcut.labelKey) })}`}
              title={t("settings.shortcuts.change", { name: t(shortcut.labelKey) })}
              onClick={() => {
                setRecording(shortcut.id);
                setProblem(null);
              }}
              onKeyDown={(event) => record(event, shortcut.id)}
              onBlur={() => setRecording(null)}
            >
              {recording === shortcut.id ? t("settings.shortcuts.press") : chordText(chords[shortcut.id])}
            </button>
          </div>
        ))}
      </Card>
    </>
  );
}
