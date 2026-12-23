// The steps of the first start, and where the tour puts its card.
import { describe, expect, it } from "vitest";
import { placeCard, TOUR_STEPS } from "../src/views/tour/steps";
import { moveStep, welcomeSteps } from "../src/views/welcome/steps";

describe("welcome steps", () => {
  it("asks about Claude Code only where it is installed", () => {
    expect(welcomeSteps(false)).toEqual(["language", "theme", "terminal"]);
    expect(welcomeSteps(true)).toEqual(["language", "theme", "terminal", "claude"]);
  });

  it("goes forward and back within the list", () => {
    const steps = welcomeSteps(false);
    expect(moveStep(steps, "language", 1)).toBe("theme");
    expect(moveStep(steps, "language", -1)).toBe("language");
    expect(moveStep(steps, "terminal", 1)).toBe("terminal");
    // Claude Code found to be missing after all.
    expect(moveStep(steps, "claude", -1)).toBe("theme");
  });
});

describe("tour", () => {
  const window = { width: 1000, height: 600 };
  const card = { width: 340, height: 180 };

  it("has seven stops, each with something to point at", () => {
    expect(TOUR_STEPS).toHaveLength(7);
    expect(TOUR_STEPS.every((s) => s.targets.length > 0)).toBe(true);
  });

  it("keeps its card inside the window: beside the rail, under the strip, over the input box", () => {
    expect(placeCard({ left: 4, top: 80, width: 36, height: 36 }, card, window)).toEqual({ left: 52, top: 80 });
    expect(placeCard({ left: 900, top: 4, width: 90, height: 28 }, card, window)).toEqual({ left: 648, top: 44 });
    expect(placeCard({ left: 50, top: 550, width: 940, height: 40 }, card, window)).toEqual({ left: 350, top: 358 });
  });
});
