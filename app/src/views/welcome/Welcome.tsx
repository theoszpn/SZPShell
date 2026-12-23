// The first start: a few choices on a calm full window, then the tour. Skip is always there; finishing or
// skipping is remembered.
import { useEffect, useRef, useState, type KeyboardEvent } from "react";
import { createPortal } from "react-dom";
import { Button } from "../../components/Button";
import { cx } from "../../components/cx";
import { Logo } from "../../components/Logo";
import { useDismiss, useFocusTrap } from "../../components/overlay";
import { t } from "../../i18n";
import { platform } from "../../platform";
import { useModals } from "../../state/modals";
import { useSettings } from "../../state/settings";
import { moveStep, welcomeSteps, type WelcomeStep } from "./steps";
import { ClaudeStep, LanguageStep, TerminalStep, ThemeStep, type Profiles } from "./StepViews";
import styles from "./welcome.module.css";

const CONTENT = { language: LanguageStep, theme: ThemeStep, claude: ClaudeStep };

function Content({ step, profiles }: { step: WelcomeStep; profiles: Profiles }) {
  if (step === "terminal") return <TerminalStep profiles={profiles} />;
  const Step = CONTENT[step];
  return <Step />;
}

const close = () => useSettings.getState().update({ welcomeSeen: true });

export function Welcome() {
  const ref = useRef<HTMLDivElement>(null);
  const [claude, setClaude] = useState(false);
  const [step, setStep] = useState<WelcomeStep>("language");
  const [profiles, setProfiles] = useState<Profiles>("loading");
  useEffect(() => void platform.terminals.profiles().then(setProfiles, () => setProfiles("failed")), []);
  useEffect(() => void platform.claude.available().then((a) => setClaude(a.installed), () => setClaude(false)), []);
  useDismiss(true, close, ref, null, false);
  const keepFocus = useFocusTrap(true, ref);

  const steps = welcomeSteps(claude);
  const at = steps.indexOf(step);
  const last = at === steps.length - 1;
  const finish = () => {
    close();
    useModals.getState().open({ type: "tour" });
  };
  const forward = () => (last ? finish() : setStep(moveStep(steps, step, 1)));

  // Each step starts on its choice, or else on the button that goes on.
  useEffect(() => {
    const found = ref.current?.querySelector<HTMLElement>("[data-step] [data-autofocus]") ?? ref.current?.querySelector<HTMLElement>("[data-forward]");
    found?.focus();
  }, [step]);

  const onKey = (event: KeyboardEvent) => {
    keepFocus(event);
    if (event.key !== "Enter") return;
    // Buttons and switches keep their own Enter; on a tile already chosen it goes on.
    const role = (event.target as Element).getAttribute("role");
    const chosen = role === "radio" && (event.target as Element).getAttribute("aria-checked") === "true";
    if (!chosen && (event.target as Element).closest("button")) return;
    event.preventDefault();
    forward();
  };

  return createPortal(
    <div ref={ref} className={styles.welcome} role="dialog" aria-modal="true" aria-label={t("welcome.label")} data-testid="welcome" tabIndex={-1} onKeyDown={onKey}>
      {/* The window can still be moved by its top. */}
      <div className={styles.caption} />
      <div className={styles.scroll}>
        <div className={styles.column}>
          <Logo size={56} title={t("app.name")} />
          <p className={styles.count} aria-live="polite">
            {t("welcome.count", { step: at + 1, count: steps.length })}
          </p>
          <ol className={styles.dots} aria-hidden>
            {steps.map((each, i) => (
              <li key={each} className={cx(i === at && styles.here, i < at && styles.done)} />
            ))}
          </ol>
          <section key={step} className={styles.step} data-step data-testid={`welcome-step-${step}`} aria-labelledby="welcome-title">
            <h1 id="welcome-title">{t(`welcome.${step}.title`)}</h1>
            <p className={styles.lead}>{t(`welcome.${step}.hint`)}</p>
            <Content step={step} profiles={profiles} />
          </section>
        </div>
      </div>
      <footer className={styles.foot}>
        <Button variant="ghost" data-testid="welcome-skip" onClick={close}>
          {t("welcome.skip")}
        </Button>
        <span className={styles.gap} />
        {at > 0 && (
          <Button data-testid="welcome-back" onClick={() => setStep(moveStep(steps, step, -1))}>
            {t("welcome.back")}
          </Button>
        )}
        <Button variant="primary" data-forward data-testid={last ? "welcome-finish" : "welcome-next"} onClick={forward}>
          {t(last ? "welcome.finish" : "welcome.next")}
        </Button>
      </footer>
    </div>,
    document.body,
  );
}
