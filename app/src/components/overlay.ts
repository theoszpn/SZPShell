// Shared overlay behaviour. Open overlays form a stack in the order they were opened:
// Escape closes the topmost one (SPEC 7.1).
import { useEffect, useRef, type KeyboardEvent, type RefObject } from "react";

interface Entry {
  close: () => void;
}

const stack: Entry[] = [];

/** True when at least one overlay is open. */
export function hasOpenOverlay(): boolean {
  return stack.length > 0;
}

/** Closes the topmost overlay. Returns false when there was none. */
export function closeTopOverlay(): boolean {
  const top = stack[stack.length - 1];
  if (!top) return false;
  top.close();
  return true;
}

/** Registers an open overlay: Escape (through the stack) and, optionally, outside clicks close it. */
export function useDismiss(open: boolean, onClose: () => void, ref: RefObject<HTMLElement | null>, anchor: HTMLElement | null, closeOnOutside = true): void {
  // The latest callback and anchor are read through refs, so re-renders never reorder the stack.
  const latest = useRef({ onClose, anchor });
  latest.current = { onClose, anchor };
  useEffect(() => {
    if (!open) return;
    const entry: Entry = { close: () => latest.current.onClose() };
    stack.push(entry);
    const onPointerDown = (event: PointerEvent) => {
      const target = event.target as Node;
      if (!closeOnOutside || ref.current?.contains(target) || latest.current.anchor?.contains(target)) return;
      if (stack[stack.length - 1] === entry) entry.close();
    };
    document.addEventListener("pointerdown", onPointerDown);
    return () => {
      document.removeEventListener("pointerdown", onPointerDown);
      const index = stack.indexOf(entry);
      if (index >= 0) stack.splice(index, 1);
    };
  }, [open, ref, closeOnOutside]);
}

/**
 * For a panel that takes over: focus moves into it when it opens (to `data-autofocus`, else its first
 * button) and goes back where it was when it closes, so the keyboard does not restart from the top of the
 * page. Returns the handler that keeps Tab inside.
 */
export function useFocusTrap(open: boolean, ref: RefObject<HTMLElement | null>): (event: KeyboardEvent) => void {
  useEffect(() => {
    if (!open) return;
    const before = document.activeElement as HTMLElement | null;
    (ref.current?.querySelector<HTMLElement>("[data-autofocus]") ?? ref.current?.querySelector<HTMLElement>("button"))?.focus();
    return () => before?.focus();
  }, [open, ref]);
  return (event) => {
    if (event.key !== "Tab") return;
    const items = [...ref.current!.querySelectorAll<HTMLElement>('button:not(:disabled), input, select, textarea, [href], [tabindex="0"]')];
    const edge = event.shiftKey ? items[0] : items[items.length - 1];
    if (document.activeElement !== edge) return;
    event.preventDefault();
    (event.shiftKey ? items[items.length - 1] : items[0])?.focus();
  };
}
