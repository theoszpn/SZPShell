import { useCallback, type CSSProperties, type PointerEvent as ReactPointerEvent, type ReactNode } from "react";
import styles from "./SplitPane.module.css";

export interface SplitPaneProps {
  left: ReactNode;
  right: ReactNode;
  /** Width of the left pane in pixels. */
  size: number;
  onSizeChange: (size: number) => void;
  min: number;
  max: number;
  label: string;
}

/** Two zones separated by a divider that can be dragged, or moved with the arrow keys, within limits. */
export function SplitPane({ left, right, size, onSizeChange, min, max, label }: SplitPaneProps) {
  const clamp = useCallback((value: number) => Math.min(max, Math.max(min, value)), [min, max]);
  const start = (event: ReactPointerEvent<HTMLDivElement>) => {
    event.preventDefault();
    const origin = event.clientX - size;
    const move = (e: PointerEvent) => onSizeChange(clamp(e.clientX - origin));
    const stop = () => {
      window.removeEventListener("pointermove", move);
      window.removeEventListener("pointerup", stop);
    };
    window.addEventListener("pointermove", move);
    window.addEventListener("pointerup", stop);
  };
  return (
    <div className={styles.split} style={{ "--left": `${clamp(size)}px` } as CSSProperties}>
      <div className={styles.splitLeft}>{left}</div>
      <div
        className={styles.splitter}
        role="separator"
       
        aria-orientation="vertical"
        aria-label={label}
        aria-valuenow={Math.round(size)}
        aria-valuemin={min}
        aria-valuemax={max}
        tabIndex={0}
        onPointerDown={start}
        onKeyDown={(event) => {
          if (event.key === "ArrowLeft") onSizeChange(clamp(size - 16));
          if (event.key === "ArrowRight") onSizeChange(clamp(size + 16));
        }}
      >
        <span />
      </div>
      <div className={styles.splitRight}>{right}</div>
    </div>
  );
}
