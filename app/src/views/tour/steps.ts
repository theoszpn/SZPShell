// The stops of the tour and what each points at: the first of these that is on screen, else nothing.
export interface TourStep {
  id: "box" | "blocks" | "commands" | "folders" | "projects" | "claude" | "workspaces";
  targets: string[];
}

const id = (name: string) => `[data-testid="${name}"]`;
const inActivePane = (name: string) => `${id("pane")}[data-active] ${id(name)}`;

export const TOUR_STEPS: TourStep[] = [
  { id: "box", targets: [inActivePane("input-box")] },
  { id: "blocks", targets: [inActivePane("block-mark")] },
  { id: "commands", targets: [id("strip-commands")] },
  { id: "folders", targets: [id("strip-folders")] },
  { id: "projects", targets: [id("rail-projects")] },
  { id: "claude", targets: [id("rail-claude")] },
  { id: "workspaces", targets: [id("workspace-tab"), id("new-terminal")] },
];

export interface Box {
  left: number;
  top: number;
  width: number;
  height: number;
}

interface Size {
  width: number;
  height: number;
}

const GAP = 12;

/** Where the card goes: beside a narrow thing at the left edge, else under it, else over it; inside the window. */
export function placeCard(target: Box, card: Size, window: Size): { left: number; top: number } {
  const within = (value: number, size: number, limit: number) => Math.max(GAP, Math.min(value, limit - size - GAP));
  const right = target.left + target.width;
  const bottom = target.top + target.height;
  if (right < window.width / 8 && right + GAP + card.width <= window.width) return { left: right + GAP, top: within(target.top, card.height, window.height) };
  const left = within(target.left + target.width / 2 - card.width / 2, card.width, window.width);
  if (bottom + GAP + card.height <= window.height) return { left, top: bottom + GAP };
  return { left, top: within(target.top - GAP - card.height, card.height, window.height) };
}
