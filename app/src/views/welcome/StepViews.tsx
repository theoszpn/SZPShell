// What each step asks. Every choice is saved and applied at once, so that its effect is seen.
import { fontStack } from "../../lib/fonts";
import type { ShellProfile } from "@szpshell/core/types";
import type { ReactNode } from "react";
import { Segmented, Switch } from "../../components/Choice";
import { t, useLanguage } from "../../i18n";
import { useSettings, useSurface } from "../../state/settings";
import { KIND_ICONS } from "../../terminal/PaneHeader";
import { Miniature } from "./Miniature";
import { Tiles } from "./Tiles";
import styles from "./welcome.module.css";

export function LanguageStep() {
  // What is on screen is what is chosen, whether the system decided it or the user.
  const language = useLanguage((s) => s.language);
  const update = useSettings((s) => s.update);
  return (
    <Tiles
      label={t("settings.language")}
      className={styles.two}
      value={language}
      onChange={(next) => update({ language: next })}
      options={(["en", "fr"] as const).map((value) => ({
        value,
        testId: `welcome-language-${value}`,
        content: <span className={styles.big} lang={value}>{t(`settings.language.${value}`)}</span>,
      }))}
    />
  );
}

export function ThemeStep() {
  const { theme, terminalFollowsTheme: follows } = useSettings((s) => s.settings);
  const update = useSettings((s) => s.update);
  return (
    <>
      <Tiles
        label={t("settings.theme")}
        className={styles.three}
        value={theme}
        onChange={(next) => update({ theme: next })}
        options={(["system", "light", "dark"] as const).map((value) => ({
          value,
          testId: `welcome-theme-${value}`,
          content: (
            <>
              <span className={styles.preview}>
                {value === "system" ? (
                  <>
                    <Miniature theme="light" follows={follows} />
                    <span className={styles.half}>
                      <Miniature theme="dark" follows={follows} />
                    </span>
                  </>
                ) : (
                  <Miniature theme={value} follows={follows} />
                )}
              </span>
              <span className={styles.tileName}>{t(`settings.theme.${value}`)}</span>
            </>
          ),
        }))}
      />
      <div className={styles.rows}>
        <Choice label={t("settings.follows")} hint={t("settings.follows.hint")} checked={follows} onChange={(terminalFollowsTheme) => update({ terminalFollowsTheme })} testId="welcome-follows" />
      </div>
    </>
  );
}

const SIZES = ["12", "13", "14", "15", "16", "18"] as const;

/** The shells found on this computer, asked for before their step shows. */
export type Profiles = ShellProfile[] | "loading" | "failed";

export function TerminalStep({ profiles }: { profiles: Profiles }) {
  const { defaultProfileId, terminalFontSize, terminalFont } = useSettings((s) => s.settings);
  const update = useSettings((s) => s.update);
  const surface = useSurface();
  return (
    <>
      {profiles === "loading" && <p className={styles.note}>{t("new.loading")}</p>}
      {profiles === "failed" && <p className={styles.note} role="alert">{t("new.failed")}</p>}
      {Array.isArray(profiles) && profiles.length === 0 && <p className={styles.note}>{t("new.none")}</p>}
      {Array.isArray(profiles) && profiles.length > 0 && (
        <Tiles
          label={t("settings.profile")}
          className={styles.shells}
          value={defaultProfileId}
          onChange={(next) => update({ defaultProfileId: next })}
          options={profiles.map((profile) => {
            const Icon = KIND_ICONS[profile.kind];
            return {
              value: profile.id,
              testId: `welcome-profile-${profile.id}`,
              content: (
                <span className={styles.shell}>
                  <Icon aria-hidden />
                  {profile.label}
                </span>
              ),
            };
          })}
        />
      )}
      <div className={styles.size}>
        <span>{t("settings.fontSize")}</span>
        <Segmented label={t("settings.fontSize")} value={String(terminalFontSize)} onChange={(v) => update({ terminalFontSize: Number(v) })} options={SIZES.map((value) => ({ value: value as string, label: value }))} />
      </div>
      <div className={styles.sample} data-term={surface} data-testid="welcome-sample" style={{ fontSize: terminalFontSize, fontFamily: fontStack(terminalFont) }}>
        <span className={styles.prompt}>{t("welcome.sample.prompt")}</span> {t("welcome.sample.command")}
        <br />
        <span className={styles.sampleOk}>{t("welcome.sample.output")}</span>
      </div>
    </>
  );
}

export function ClaudeStep() {
  const settings = useSettings((s) => s.settings);
  const update = useSettings((s) => s.update);
  return (
    <div className={styles.rows}>
      <Choice
        label={t("settings.claude.enabled")}
        hint={t("settings.claude.enabled.hint")}
        checked={settings.claudeBridge.enabled}
        onChange={(enabled) => update({ claudeBridge: { ...settings.claudeBridge, enabled } })}
        testId="welcome-bridge"
      />
      <Choice label={t("settings.notifications")} hint={t("settings.notifications.hint")} checked={settings.notifications} onChange={(notifications) => update({ notifications })} testId="welcome-notifications" />
    </div>
  );
}

function Choice({ label, hint, checked, onChange, testId }: { label: string; hint: ReactNode; checked: boolean; onChange: (on: boolean) => void; testId: string }) {
  return (
    <div className={styles.row} data-testid={testId}>
      <span className={styles.rowText}>
        <strong>{label}</strong>
        <small>{hint}</small>
      </span>
      <Switch checked={checked} onChange={onChange} label={<span className={styles.hidden}>{label}</span>} />
    </div>
  );
}
