// Every view of the app and how to get to it, once: the accessibility checks, the 1000 x 600 checks
// and the screenshots all walk this list. A new view gets one entry here.
import { expect } from "@playwright/test";
import type { Page } from "@playwright/test";
import { activePane, box, cellPoint, headerClick, newTerminal, run, text } from "./web";

export interface View {
  name: string;
  /** Also captured at 1000 x 600. */
  main?: boolean;
  /** Extra address parameters, such as the story of the simulated Claude Code. */
  query?: string;
  /** Test ids that must be wholly visible at 1000 x 600. */
  controls?: string[];
  show: (page: Page) => Promise<void>;
}

async function terminal(page: Page, profile?: string): Promise<void> {
  await newTerminal(page, profile);
  await run(page, "cd C:\\Projets\\meteo");
}

/** Four terminals in a grid, each with blocks: what a working day looks like. */
async function four(page: Page): Promise<void> {
  await terminal(page);
  await run(page, "git status");
  await headerClick(activePane(page), "split-right");
  await expect(page.getByTestId("input-box")).toHaveCount(2);
  await run(page, "npm test");
  await headerClick(activePane(page), "split-down");
  await expect(page.getByTestId("input-box")).toHaveCount(3);
  await run(page, "npm run dev", { wait: false });
  await headerClick(page.getByTestId("pane").first(), "split-down");
  await expect(page.getByTestId("input-box")).toHaveCount(3);
  await run(page, "git diff");
}

async function rail(page: Page, id: string, shown: string): Promise<void> {
  // A second click on the view already shown would leave it.
  if (!(await page.getByTestId(shown).isVisible())) await page.getByTestId(`rail-${id}`).click();
  await expect(page.getByTestId(shown)).toBeVisible();
}

const MODES = ["grid", "focus", "dashboard", "timeline"] as const;

async function claude(page: Page, mode?: (typeof MODES)[number]): Promise<void> {
  await rail(page, "claude", "view-claude");
  if (!mode) return;
  await page.getByTestId(`claude-mode-${mode}`).click();
  await expect(page.getByTestId(`claude-${mode}`)).toBeVisible();
}

/** A new session from the dialog, played by the story in the address. */
async function session(page: Page): Promise<void> {
  await claude(page);
  await page.getByTestId("new-session-button").click();
  await page.getByTestId("start-session").click();
}

/** A button of the Claude bar and the dialog it opens. */
const dialog = (name: string, button: string, shown: string): View => ({
  name,
  query: "claude=four",
  show: async (page) => {
    await claude(page);
    await page.getByTestId(button).click();
    await expect(page.getByTestId(shown)).toBeVisible();
  },
});

const CLAUDE_VIEWS: View[] = [
  { name: "claude-empty", query: "claude=empty", show: async (page) => (await claude(page), await expect(page.getByTestId("claude-empty")).toBeVisible()) },
  { name: "claude-missing", query: "claude=missing", show: async (page) => (await claude(page), await expect(page.getByTestId("claude-missing")).toBeVisible()) },
  ...MODES.map((mode): View => ({ name: `claude-${mode}`, main: true, query: "claude=four", controls: ["new-session-button", `claude-mode-${mode}`], show: (page) => claude(page, mode) })),
  { name: "claude-night-dashboard", query: "claude=night", show: (page) => claude(page, "dashboard") },
  { name: "claude-night-timeline", query: "claude=night", show: (page) => claude(page, "timeline") },
  { name: "claude-limited", query: "claude=limited", show: (page) => claude(page, "dashboard") },
  ...(["permission", "question", "plan"] as const).map(
    (story): View => ({
      name: `claude-${story}`,
      main: story === "permission",
      query: `claude=${story}`,
      show: async (page) => {
        await session(page);
        await rail(page, "claude", "view-claude");
        await page.getByTestId("claude-mode-dashboard").click();
        await expect(page.getByTestId("request").first()).toBeVisible({ timeout: 20_000 });
      },
    }),
  ),
  dialog("claude-new-session", "new-session-button", "new-session"),
  dialog("claude-night-checks", "open-night", "night-checks"),
  dialog("claude-past", "open-past", "past-sessions"),
  dialog("claude-library", "open-library", "prompt-library"),
];

export const VIEWS: View[] = [
  { name: "start", main: true, controls: ["start-new"], show: async (page) => void (await expect(page.getByTestId("start-screen")).toBeVisible()) },
  {
    name: "start-resume",
    main: true,
    controls: ["start-new", "start-resume"],
    show: async (page) => {
      await terminal(page);
      await expect.poll(() => page.evaluate(() => localStorage.getItem("szpshell.workspaces") ?? "")).toContain("cd C:");
      await page.reload();
      await expect(page.getByTestId("start-resume")).toBeVisible();
    },
  },
  {
    name: "resumed",
    show: async (page) => {
      await terminal(page);
      await expect.poll(() => page.evaluate(() => localStorage.getItem("szpshell.workspaces") ?? "")).toContain("cd C:");
      await page.reload();
      await page.getByTestId("start-resume").click();
      await expect(page.getByTestId("resume-offer")).toBeVisible();
      await expect(box(page)).toBeVisible();
    },
  },
  { name: "four-terminals", main: true, controls: ["input-box", "running-line", "stop"], show: four },
  {
    name: "new-menu",
    show: async (page) => {
      await terminal(page);
      await page.getByTestId("new-menu").click();
      await expect(page.getByTestId("new-profile-cmd")).toBeVisible();
    },
  },
  {
    name: "plain-mode",
    main: true,
    show: async (page) => {
      await terminal(page);
      await run(page, "git status");
      await page.keyboard.press("Control+Shift+M");
      await expect(box(page)).toHaveCount(0);
      await expect(page.getByTestId("plain-warning")).toBeVisible();
    },
  },
  {
    name: "box-multiline",
    main: true,
    controls: ["input-box", "run"],
    show: async (page) => {
      await terminal(page);
      await box(page).fill('$dossier = "relevés d\'été"\nGet-ChildItem $dossier |\n  Where-Object { $_.Length -gt 1kb } |\n  Select-Object -First 5 <propriété>');
    },
  },
  {
    name: "completion",
    show: async (page) => {
      await terminal(page);
      await run(page, "npm run build");
      await box(page).click();
      await page.keyboard.type("npm ru");
      await expect(page.getByTestId("box-colours")).toContainText("npm run build");
    },
  },
  {
    name: "history-search",
    show: async (page) => {
      await terminal(page);
      await run(page, "git status");
      await run(page, "echo relevé du matin");
      await box(page).press("Control+r");
      await expect(page.getByTestId("history-search")).toBeVisible();
    },
  },
  {
    name: "danger-dialog",
    main: true,
    controls: ["dialog-cancel", "dialog-confirm"],
    show: async (page) => {
      await terminal(page);
      await box(page).fill("Remove-Item -Recurse -Force .\\src .\\public");
      await box(page).press("Enter");
      await expect(page.getByTestId("danger-dialog")).toBeVisible();
    },
  },
  {
    name: "caution",
    show: async (page) => {
      await terminal(page);
      await run(page, "git stash drop");
      await expect(page.getByTestId("caution")).toBeVisible();
    },
  },
  {
    name: "error-explained",
    main: true,
    controls: ["error-card", "insert-fix"],
    show: async (page) => {
      await terminal(page);
      await run(page, "fail module");
      await page.getByTestId("error-note").click();
      await expect(page.getByTestId("insert-fix")).toBeVisible();
    },
  },
  {
    name: "block-hover",
    show: async (page) => {
      await terminal(page);
      await run(page, "npm test");
      await page.keyboard.press("Control+Shift+ArrowUp");
      await expect(page.getByTestId("block-toolbar")).toBeVisible();
    },
  },
  {
    name: "folded-block",
    main: true,
    show: async (page) => {
      await terminal(page);
      await run(page, "big 300");
      await run(page, "echo après le bloc replié");
      await page.keyboard.press("Control+Shift+ArrowUp");
      await page.keyboard.press("Control+Shift+ArrowUp");
      await page.getByTestId("block-fold").click();
      await expect.poll(() => text(page)).toMatch(/300 (lines folded|lignes)/);
    },
  },
  {
    name: "sticky-command",
    show: async (page) => {
      await terminal(page);
      await run(page, "big 300");
      await expect(page.getByTestId("sticky-command")).toBeVisible();
    },
  },
  {
    name: "output-sheet",
    show: async (page) => {
      await terminal(page);
      await run(page, "npm test");
      await page.keyboard.press("Control+Shift+ArrowUp");
      await page.getByTestId("block-output").click();
      await expect(page.getByTestId("output-sheet")).toBeVisible();
    },
  },
  {
    name: "link-menu",
    main: true,
    controls: ["link-open", "link-copy"],
    show: async (page) => {
      await newTerminal(page);
      await run(page, "cd C:\\Projets\\meteo");
      await box(page).fill("clear");
      await box(page).press("Enter");
      await expect.poll(() => text(page)).not.toContain("cd C:");
      await run(page, "echo src/app.ts:12:5");
      const point = await cellPoint(page, "src/app.ts:12:5");
      await page.mouse.move(point.x + 20, point.y);
      await expect(activePane(page).getByTestId("terminal-screen").locator(":scope > div")).toHaveAttribute("title", /app\.ts/);
      await page.mouse.click(point.x + 20, point.y);
      await expect(page.getByTestId("link-menu")).toBeVisible();
    },
  },
  {
    name: "full-screen",
    show: async (page) => {
      await terminal(page);
      await run(page, "full", { wait: false });
      await expect.poll(() => text(page)).toContain("full-screen");
    },
  },
  {
    name: "close-question",
    show: async (page) => {
      await terminal(page);
      await run(page, "sleep 60", { wait: false });
      await headerClick(activePane(page), "close-pane");
      await expect(page.getByTestId("dialog-confirm")).toBeVisible();
    },
  },
  { name: "panel-commands", main: true, controls: ["panel-commands", "panel-close"], show: async (page) => (await terminal(page), rail(page, "commands", "panel-commands")) },
  { name: "panel-folders", main: true, controls: ["panel-folders", "panel-close"], show: async (page) => (await terminal(page), rail(page, "folders", "panel-folders")) },
  { name: "settings", main: true, show: async (page) => rail(page, "settings", "view-settings") },
  { name: "help", main: true, show: async (page) => rail(page, "help", "view-help") },
  { name: "claude", main: true, show: async (page) => rail(page, "claude", "view-claude") },
  { name: "projects", main: true, show: async (page) => rail(page, "projects", "view-projects") },
  ...CLAUDE_VIEWS,
];
