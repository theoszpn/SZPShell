import type { PaneItem, SplitNode } from "@szpshell/core/types";
import { describe, expect, it } from "vitest";
import { insertBeside, layout, movePane, nearestSide, panesOf, removePane, resize } from "../src/lib/tree";

const pane = (id: string): PaneItem => ({ id, profileId: "powershell", kind: "powershell", cwd: null, title: null, claudeSessionId: null, lastCommand: null, mode: null });
const ids = (node: SplitNode | null) => panesOf(node).map((p) => p.id);
const rects = (node: SplitNode | null) => Object.fromEntries(layout(node).panes.map((p) => [p.pane.id, p.rect]));

const two = () => insertBeside(insertBeside(null, null, "right", pane("a")), "a", "right", pane("b"));

describe("split tree", () => {
  it("starts as one pane filling everything", () => {
    expect(rects(insertBeside(null, null, "right", pane("a")))).toEqual({ a: { x: 0, y: 0, w: 1, h: 1 } });
  });

  it("inserts at each side of a pane", () => {
    const root = insertBeside(null, null, "right", pane("a"));
    expect(ids(insertBeside(root, "a", "left", pane("b")))).toEqual(["b", "a"]);
    expect(rects(insertBeside(root, "a", "bottom", pane("b")))["b"]).toEqual({ x: 0, y: 0.5, w: 1, h: 0.5 });
    expect(rects(insertBeside(root, "a", "top", pane("b")))["b"]).toEqual({ x: 0, y: 0, w: 1, h: 0.5 });
  });

  it("shares the target's room with a neighbour in the same direction, without nesting", () => {
    const root = insertBeside(two(), "b", "right", pane("c"));
    expect(root.type === "split" && root.children.length).toBe(3);
    expect(root.type === "split" && root.sizes).toEqual([0.5, 0.25, 0.25]);
  });

  it("removes a pane and collapses a split left with one child", () => {
    const root = insertBeside(two(), "b", "bottom", pane("c"));
    const without = removePane(root, "c");
    expect(without).toEqual(two() && expect.objectContaining({ type: "split" }));
    expect(ids(without)).toEqual(["a", "b"]);
    expect(removePane(removePane(without, "a"), "b")).toBeNull();
    expect(removePane(without, "a")).toEqual({ type: "pane", pane: pane("b") });
  });

  it("keeps sizes summing to one after a removal", () => {
    const root = removePane(insertBeside(two(), "b", "right", pane("c")), "a");
    expect(root?.type === "split" && root.sizes.reduce((s, x) => s + x, 0)).toBeCloseTo(1);
  });

  it("resizes two neighbours and never below the minimum", () => {
    const root = two();
    const splitId = root.type === "split" ? root.id : "";
    const moved = resize(root, splitId, 0, 0.2);
    expect(moved?.type === "split" && moved.sizes.map((s) => s.toFixed(2))).toEqual(["0.70", "0.30"]);
    const pushed = resize(root, splitId, 0, 5);
    expect(pushed?.type === "split" && pushed.sizes[1]).toBeCloseTo(0.1);
  });

  it("moves a pane to a side of another, and ignores a move onto itself", () => {
    const root = insertBeside(two(), "b", "right", pane("c"));
    expect(ids(movePane(root, "c", "a", "left"))).toEqual(["c", "a", "b"]);
    expect(rects(movePane(two(), "a", "b", "bottom"))["a"]).toEqual({ x: 0, y: 0.5, w: 1, h: 0.5 });
    expect(movePane(root, "a", "a", "left")).toBe(root);
    expect(movePane(root, "a", "nowhere", "left")).toBe(root);
  });

  it("gives one divider between each pair of neighbours", () => {
    expect(layout(insertBeside(two(), "b", "bottom", pane("c"))).dividers.map((d) => d.direction).sort()).toEqual(["column", "row"]);
  });

  it("finds the nearest side", () => {
    expect(nearestSide(0.1, 0.5)).toBe("left");
    expect(nearestSide(0.95, 0.5)).toBe("right");
    expect(nearestSide(0.5, 0.05)).toBe("top");
    expect(nearestSide(0.5, 0.9)).toBe("bottom");
  });
});
