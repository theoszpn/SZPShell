// The top of the window on the Sessions view: it slides away to leave the screen to the terminals, and
// comes back from the top edge or when the keyboard is in it. Revealed, it lies over the content: a
// terminal is never resized by it.
import { useEffect } from "react";
import { create } from "zustand";
import { hasOpenOverlay } from "../components/overlay";
import { useClaude } from "../state/claude";
import { useUi } from "../state/ui";

interface ChromeState {
  /** The top lies over the content and may slide away. */
  immersive: boolean;
  hidden: boolean;
  reveal: () => void;
}

export const useChrome = create<ChromeState>((set) => ({ immersive: false, hidden: false, reveal: () => set({ hidden: false }) }));

/** True on the Sessions view, with sessions to show and auto-hide on. */
export function useImmersive(): boolean {
  const view = useUi((s) => s.view);
  const mode = useClaude((s) => s.mode);
  const wanted = useClaude((s) => s.autoHide);
  const something = useClaude((s) => s.loaded === "ready" && Object.keys(s.sessions).length > 0);
  return view === "claude" && mode === "sessions" && wanted && something;
}

/** Everything that is part of the top carries this attribute. */
const PART = "[data-chrome]";

const linger = (): number => Number.parseFloat(getComputedStyle(document.documentElement).getPropertyValue("--dur-linger")) || 0;

/** Where the revealed top ends. Layout heights: a slide in progress does not change them. */
const depth = (): number => [...document.querySelectorAll<HTMLElement>(PART)].reduce((sum, each) => sum + each.offsetHeight, 0);

const keyboardInside = (): boolean => {
  const focused = document.activeElement;
  return Boolean(focused?.closest(PART) && focused.matches(":focus-visible"));
};

/** Watches the pointer and the keyboard while the top may hide. Mounted once, by the window. */
export function useAutoHide(immersive: boolean): void {
  useEffect(() => {
    useChrome.setState({ immersive, hidden: false });
    if (!immersive) return;
    // Over the window caption no pointer event arrives: the last position seen is what counts.
    let y = Number.POSITIVE_INFINITY;
    let timer: ReturnType<typeof setTimeout> | undefined;
    const stay = () => {
      clearTimeout(timer);
      timer = undefined;
    };
    const leave = () => {
      if (timer !== undefined || useChrome.getState().hidden) return;
      timer = setTimeout(() => {
        timer = undefined;
        // A menu opened from the top keeps it, and is looked at again later.
        if (hasOpenOverlay()) return leave();
        if (y > depth() && !keyboardInside()) useChrome.setState({ hidden: true });
      }, linger());
    };
    const move = (event: PointerEvent) => {
      y = event.clientY;
      if (y > depth()) leave();
      else stay();
    };
    const focusin = () => {
      if (!keyboardInside()) return;
      stay();
      useChrome.getState().reveal();
    };
    const focusout = () => leave();
    const unsubscribe = useChrome.subscribe((s, before) => before.hidden && !s.hidden && leave());
    window.addEventListener("pointermove", move, true);
    window.addEventListener("focusin", focusin);
    window.addEventListener("focusout", focusout);
    leave();
    return () => {
      stay();
      unsubscribe();
      window.removeEventListener("pointermove", move, true);
      window.removeEventListener("focusin", focusin);
      window.removeEventListener("focusout", focusout);
      useChrome.setState({ immersive: false, hidden: false });
    };
  }, [immersive]);
}
