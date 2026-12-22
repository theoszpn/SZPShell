// Operations on a workspace's split tree. Pure: every function returns a new tree.
import type { PaneItem, SplitNode } from "@szpshell/core/types";

export type Side = "left" | "right" | "top" | "bottom";

export interface Rect {
  x: number;
  y: number;
  w: number;
  h: number;
}

export interface Divider {
  splitId: string;
  /** The divider sits between children `index` and `index + 1`. */
  index: number;
  direction: "row" | "column";
  /** A line: zero width for a row split, zero height for a column split. */
  rect: Rect;
  /** Share of the two neighbours taken by the first one, 0 to 100. */
  position: number;
  /** Size of the whole split along its direction, as a fraction of the workspace. */
  span: number;
}

export const MIN_SHARE = 0.1;

let counter = 0;
export function newId(prefix: string): string {
  counter += 1;
  return `${prefix}-${Date.now().toString(36)}-${counter.toString(36)}${Math.floor(Math.random() * 1296).toString(36)}`;
}

export function panesOf(node: SplitNode | null): PaneItem[] {
  if (!node) return [];
  return node.type === "pane" ? [node.pane] : node.children.flatMap(panesOf);
}

export function findPane(node: SplitNode | null, id: string): PaneItem | null {
  return panesOf(node).find((pane) => pane.id === id) ?? null;
}

export function updatePane(node: SplitNode | null, id: string, patch: Partial<PaneItem>): SplitNode | null {
  if (!node) return null;
  if (node.type === "pane") return node.pane.id === id ? { type: "pane", pane: { ...node.pane, ...patch } } : node;
  return { ...node, children: node.children.map((child) => updatePane(child, id, patch)!) };
}

const even = (count: number): number[] => Array.from({ length: count }, () => 1 / count);

function directionOf(side: Side): "row" | "column" {
  return side === "left" || side === "right" ? "row" : "column";
}

/** Puts `pane` beside `targetId`, on the given side. Without a target the pane joins at the right. */
export function insertBeside(root: SplitNode | null, targetId: string | null, side: Side, pane: PaneItem): SplitNode {
  const leaf: SplitNode = { type: "pane", pane };
  if (!root) return leaf;
  const direction = directionOf(side);
  const before = side === "left" || side === "top";
  const wrap = (node: SplitNode): SplitNode => ({ type: "split", id: newId("split"), direction, sizes: even(2), children: before ? [leaf, node] : [node, leaf] });
  if (targetId === null || !findPane(root, targetId)) return wrap(root);

  const walk = (node: SplitNode): SplitNode => {
    if (node.type === "pane") return node.pane.id === targetId ? wrap(node) : node;
    const at = node.children.findIndex((child) => child.type === "pane" && child.pane.id === targetId);
    // A neighbour in the same direction shares the target's space instead of nesting a new split.
    if (at >= 0 && node.direction === direction) {
      const half = node.sizes[at]! / 2;
      const children = [...node.children];
      const sizes = [...node.sizes];
      children.splice(before ? at : at + 1, 0, leaf);
      sizes.splice(at, 1, half, half);
      return { ...node, children, sizes };
    }
    return { ...node, children: node.children.map(walk) };
  };
  return walk(root);
}

/** Removes a pane; a split left with one child is replaced by that child. */
export function removePane(root: SplitNode | null, id: string): SplitNode | null {
  if (!root) return null;
  if (root.type === "pane") return root.pane.id === id ? null : root;
  const children: SplitNode[] = [];
  const sizes: number[] = [];
  root.children.forEach((child, i) => {
    const next = removePane(child, id);
    if (next) {
      children.push(next);
      sizes.push(root.sizes[i] ?? 0);
    }
  });
  if (children.length === 0) return null;
  if (children.length === 1) return children[0]!;
  const total = sizes.reduce((sum, size) => sum + size, 0);
  return { ...root, children, sizes: total > 0 ? sizes.map((size) => size / total) : even(children.length) };
}

export function movePane(root: SplitNode | null, id: string, targetId: string, side: Side): SplitNode | null {
  const pane = findPane(root, id);
  if (!pane || id === targetId || !findPane(root, targetId)) return root;
  return insertBeside(removePane(root, id), targetId, side, pane);
}

/** Moves the divider after child `index` by `delta` (a fraction of that split). */
export function resize(root: SplitNode | null, splitId: string, index: number, delta: number): SplitNode | null {
  if (!root || root.type === "pane") return root;
  if (root.id !== splitId) return { ...root, children: root.children.map((child) => resize(child, splitId, index, delta)!) };
  const a = root.sizes[index];
  const b = root.sizes[index + 1];
  if (a === undefined || b === undefined) return root;
  const min = Math.min(MIN_SHARE, (a + b) / 2);
  const next = Math.min(a + b - min, Math.max(min, a + delta));
  const sizes = [...root.sizes];
  sizes[index] = next;
  sizes[index + 1] = a + b - next;
  return { ...root, sizes };
}

/** Where every pane and divider goes, in fractions of the workspace area. */
export function layout(root: SplitNode | null): { panes: Array<{ pane: PaneItem; rect: Rect }>; dividers: Divider[] } {
  const panes: Array<{ pane: PaneItem; rect: Rect }> = [];
  const dividers: Divider[] = [];
  const walk = (node: SplitNode, rect: Rect): void => {
    if (node.type === "pane") {
      panes.push({ pane: node.pane, rect });
      return;
    }
    const row = node.direction === "row";
    let offset = 0;
    node.children.forEach((child, i) => {
      const size = node.sizes[i] ?? 1 / node.children.length;
      walk(child, row ? { x: rect.x + rect.w * offset, y: rect.y, w: rect.w * size, h: rect.h } : { x: rect.x, y: rect.y + rect.h * offset, w: rect.w, h: rect.h * size });
      offset += size;
      if (i < node.children.length - 1) {
        const next = node.sizes[i + 1] ?? 0;
        dividers.push({
          splitId: node.id,
          index: i,
          direction: node.direction,
          position: Math.round((size / (size + next)) * 100),
          span: row ? rect.w : rect.h,
          rect: row ? { x: rect.x + rect.w * offset, y: rect.y, w: 0, h: rect.h } : { x: rect.x, y: rect.y + rect.h * offset, w: rect.w, h: 0 },
        });
      }
    });
  };
  if (root) walk(root, { x: 0, y: 0, w: 1, h: 1 });
  return { panes, dividers };
}

/** The edge of a box nearest to a point, both coordinates from 0 to 1 inside the box. */
export function nearestSide(x: number, y: number): Side {
  const distances: Array<[Side, number]> = [["left", x], ["right", 1 - x], ["top", y], ["bottom", 1 - y]];
  return distances.reduce((best, next) => (next[1] < best[1] ? next : best))[0];
}
