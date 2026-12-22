// Dragging a pane by its header: onto a side of another pane, or onto a workspace tab.
import type { PointerEvent } from "react";
import { create } from "zustand";
import { nearestSide, type Side } from "../../lib/tree";
import { useWorkspaces } from "../../state/workspaces";

export type DropTarget = { kind: "pane"; paneId: string; side: Side } | { kind: "workspace"; id: string };

interface Drag {
  paneId: string;
  over: DropTarget | null;
}

/** Pointer travel before a press on a header becomes a drag. */
const THRESHOLD = 6;

const useDragStore = create<{ drag: Drag | null }>(() => ({ drag: null }));

function targetAt(x: number, y: number, dragged: string): DropTarget | null {
  const element = document.elementFromPoint(x, y);
  const tab = element?.closest<HTMLElement>("[data-workspace-tab]");
  if (tab) return { kind: "workspace", id: tab.dataset["workspaceTab"]! };
  const pane = element?.closest<HTMLElement>("[data-pane-id]");
  const paneId = pane?.dataset["paneId"];
  if (!pane || !paneId || paneId === dragged) return null;
  const rect = pane.getBoundingClientRect();
  return { kind: "pane", paneId, side: nearestSide((x - rect.left) / rect.width, (y - rect.top) / rect.height) };
}

function start(event: PointerEvent, paneId: string): void {
  if (event.button !== 0 || (event.target as Element).closest("button, input")) return;
  const origin = { x: event.clientX, y: event.clientY };
  const move = (e: globalThis.PointerEvent) => {
    if (!useDragStore.getState().drag && Math.hypot(e.clientX - origin.x, e.clientY - origin.y) < THRESHOLD) return;
    useDragStore.setState({ drag: { paneId, over: targetAt(e.clientX, e.clientY, paneId) } });
  };
  const end = (drop: boolean) => {
    window.removeEventListener("pointermove", move);
    window.removeEventListener("pointerup", up);
    window.removeEventListener("keydown", escape, true);
    const over = useDragStore.getState().drag?.over;
    useDragStore.setState({ drag: null });
    if (!drop || !over) return;
    const { move: place, moveToWorkspace } = useWorkspaces.getState();
    if (over.kind === "pane") place(paneId, over.paneId, over.side);
    else moveToWorkspace(paneId, over.id);
  };
  const up = () => end(true);
  const escape = (e: KeyboardEvent) => {
    if (e.key !== "Escape") return;
    e.preventDefault();
    e.stopPropagation();
    end(false);
  };
  window.addEventListener("pointermove", move);
  window.addEventListener("pointerup", up);
  window.addEventListener("keydown", escape, true);
}

export function useDrag() {
  return { drag: useDragStore((s) => s.drag), start };
}
