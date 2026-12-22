// The panes of one workspace, placed from its split tree. Panes are siblings positioned in percentages,
// so that splitting, moving and maximising never remount a terminal.
import type { Workspace } from "@szpshell/core/types";
import { useRef, type CSSProperties, type PointerEvent as ReactPointerEvent } from "react";
import { t } from "../../i18n";
import { layout, type Divider, type Rect } from "../../lib/tree";
import { useWorkspaces } from "../../state/workspaces";
import { Pane } from "../../terminal/Pane";
import { useDrag } from "./drag";
import styles from "./SplitArea.module.css";

const place = (r: Rect): CSSProperties => ({ left: `${r.x * 100}%`, top: `${r.y * 100}%`, width: `${r.w * 100}%`, height: `${r.h * 100}%` });

export function SplitArea({ workspace }: { workspace: Workspace }) {
  const area = useRef<HTMLDivElement>(null);
  const { panes, dividers } = layout(workspace.root);
  const maximized = workspace.maximizedPaneId;
  const { drag, start } = useDrag();
  const over = drag?.over?.kind === "pane" ? drag.over : null;

  return (
    <div ref={area} className={styles.area} data-testid="split-area">
      {panes.map(({ pane, rect }) => {
        const hidden = maximized !== null && maximized !== pane.id;
        return (
          <div key={pane.id} className={styles.cell} style={{ ...place(maximized === pane.id ? { x: 0, y: 0, w: 1, h: 1 } : rect), visibility: hidden ? "hidden" : undefined }}>
            <Pane pane={pane} active={workspace.activePaneId === pane.id} maximized={maximized === pane.id} onDragStart={start} />
            {over?.paneId === pane.id && <div className={`${styles.preview} ${styles[over.side]}`} data-testid="drop-preview" />}
          </div>
        );
      })}
      {maximized === null && dividers.map((divider) => <Separator key={`${divider.splitId}-${divider.index}`} divider={divider} area={area} />)}
    </div>
  );
}

function Separator({ divider, area }: { divider: Divider; area: React.RefObject<HTMLDivElement | null> }) {
  const row = divider.direction === "row";
  const resize = useWorkspaces((s) => s.resizeSplit);

  const start = (event: ReactPointerEvent<HTMLDivElement>) => {
    event.preventDefault();
    let last = row ? event.clientX : event.clientY;
    const pixels = (row ? area.current!.clientWidth : area.current!.clientHeight) * divider.span;
    const move = (e: PointerEvent) => {
      const next = row ? e.clientX : e.clientY;
      resize(divider.splitId, divider.index, (next - last) / pixels);
      last = next;
    };
    const stop = () => {
      window.removeEventListener("pointermove", move);
      window.removeEventListener("pointerup", stop);
    };
    window.addEventListener("pointermove", move);
    window.addEventListener("pointerup", stop);
  };

  return (
    <div
      className={row ? styles.vertical : styles.horizontal}
      style={row ? { left: `${divider.rect.x * 100}%`, top: `${divider.rect.y * 100}%`, height: `${divider.rect.h * 100}%` } : { top: `${divider.rect.y * 100}%`, left: `${divider.rect.x * 100}%`, width: `${divider.rect.w * 100}%` }}
      role="separator"
      tabIndex={0}
      aria-orientation={row ? "vertical" : "horizontal"}
      aria-label={t(row ? "split.width" : "split.height")}
      aria-valuenow={divider.position}
      aria-valuemin={10}
      aria-valuemax={90}
      data-testid="separator"
      onPointerDown={start}
      onKeyDown={(event) => {
        const step = event.key === (row ? "ArrowLeft" : "ArrowUp") ? -0.02 : event.key === (row ? "ArrowRight" : "ArrowDown") ? 0.02 : 0;
        if (!step) return;
        event.preventDefault();
        resize(divider.splitId, divider.index, step);
      }}
    />
  );
}
