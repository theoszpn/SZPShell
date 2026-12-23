// A short walk through the app, pointing at the real controls. It opens nothing: what is not on screen
// is described on a card in the middle.
import { X } from "lucide-react";
import { useEffect, useLayoutEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { Button, IconButton } from "../../components/Button";
import { useDismiss, useFocusTrap } from "../../components/overlay";
import { t } from "../../i18n";
import { useSettings } from "../../state/settings";
import { useUi } from "../../state/ui";
import { placeCard, TOUR_STEPS, type Box, type TourStep } from "./steps";
import styles from "./tour.module.css";

const PAD = 4;

export function Tour({ onClose }: { onClose: () => void }) {
  const [at, setAt] = useState(0);
  const step = TOUR_STEPS[at]!;
  const last = at === TOUR_STEPS.length - 1;
  const card = useRef<HTMLDivElement>(null);
  // Closing it goes back to the page it was opened from.
  const [from] = useState(() => useUi.getState().view);
  const done = () => {
    useUi.getState().show(from);
    useSettings.getState().update({ tourSeen: true });
    onClose();
  };
  useDismiss(true, done, card, null, false);
  const keepFocus = useFocusTrap(true, card);
  // Most stops are on the Terminals page.
  useEffect(() => useUi.getState().show("terminals"), []);
  const { target, place } = usePlace(step, card);
  useEffect(() => card.current?.querySelector<HTMLElement>("[data-autofocus]")?.focus(), [at]);

  return createPortal(
    <div
      className={target ? styles.layer : `${styles.layer} ${styles.dim}`}
      // A click beside the card would leave the keyboard on the page, with nothing to Tab from.
      onMouseDown={(event) => {
        if (!(event.target as Element).closest("button")) event.preventDefault();
      }}
    >
      {target && <div className={styles.spotlight} data-testid="tour-spotlight" style={target} />}
      <div
        ref={card}
        className={styles.card}
        style={place ?? undefined}
        data-centred={place ? undefined : true}
        role="dialog"
        aria-modal="true"
        aria-labelledby="tour-title"
        aria-describedby="tour-text"
        data-testid="tour"
        data-step={step.id}
        onKeyDown={(event) => {
          // A held Enter would run through the steps and on into what gets the focus back.
          if (event.key === "Enter" && event.repeat) event.preventDefault();
          else keepFocus(event);
        }}
      >
        <header className={styles.head}>
          <p className={styles.count}>{t("tour.title", { step: at + 1, count: TOUR_STEPS.length })}</p>
          <IconButton size="s" label={t("action.close")} data-testid="tour-close" onClick={done}>
            <X />
          </IconButton>
        </header>
        <h2 id="tour-title">{t(`tour.${step.id}.title`)}</h2>
        <p id="tour-text" aria-live="polite">
          {t(`tour.${step.id}.text`)}
        </p>
        <footer className={styles.foot}>
          {at > 0 && (
            <Button size="s" data-testid="tour-back" onClick={() => setAt(at - 1)}>
              {t("tour.back")}
            </Button>
          )}
          <Button size="s" variant="primary" data-autofocus data-testid="tour-next" onClick={() => (last ? done() : setAt(at + 1))}>
            {t(last ? "tour.done" : "tour.next")}
          </Button>
        </footer>
      </div>
    </div>,
    document.body,
  );
}

/** Finds the step's element and where the card goes beside it. Followed when the window changes. */
function usePlace(step: TourStep, card: React.RefObject<HTMLDivElement | null>): { target: Box | null; place: { left: number; top: number } | null } {
  const [found, setFound] = useState<{ target: Box | null; place: { left: number; top: number } | null }>({ target: null, place: null });
  const view = useUi((s) => s.view);
  useLayoutEffect(() => {
    let frame = 0;
    const measure = () => {
      const rect = step.targets.map((selector) => document.querySelector<HTMLElement>(selector)).find((each) => each && onScreen(each))?.getBoundingClientRect();
      if (!rect || !card.current) return setFound({ target: null, place: null });
      // A little room around it, which also makes a small mark visible.
      const target = { left: rect.left - PAD, top: rect.top - PAD, width: rect.width + 2 * PAD, height: rect.height + 2 * PAD };
      const size = { width: card.current.offsetWidth, height: card.current.offsetHeight };
      setFound({ target, place: placeCard(target, size, { width: window.innerWidth, height: window.innerHeight }) });
    };
    // The page it opens on is laid out in the next frame.
    const later = () => {
      cancelAnimationFrame(frame);
      frame = requestAnimationFrame(measure);
    };
    measure();
    later();
    window.addEventListener("resize", later);
    return () => {
      cancelAnimationFrame(frame);
      window.removeEventListener("resize", later);
    };
  }, [step, view, card]);
  return found;
}

function onScreen(element: HTMLElement): boolean {
  const rect = element.getBoundingClientRect();
  return rect.width > 0 && rect.bottom > 0 && rect.top < window.innerHeight && element.checkVisibility({ visibilityProperty: true });
}
