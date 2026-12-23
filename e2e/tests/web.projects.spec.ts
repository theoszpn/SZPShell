// Projects (SPEC 9) over the invented disk: meteo (Vite), carnet (Flask), firmware (PlatformIO).
import { expect } from "@playwright/test";
import type { Page } from "@playwright/test";
import { appState, blocks, box, boxText, newTerminal, openApp, run, terminalIds, terminalText, test } from "./support/web";

const card = (page: Page, name: string) => page.locator(`[data-testid=project-card][data-project="${name}"]`);
const line = (page: Page, action = "dev") => page.locator(`[data-testid=run-line][data-action="${action}"]`);
/** Each time a shell was given `command`: its prompt line in the terminals. */
const submissions = async (page: Page, command: string) => {
  let count = 0;
  for (const id of await terminalIds(page)) count += (await terminalText(page, id)).split("\n").filter((l) => l.trimEnd().endsWith(`> ${command}`)).length;
  return count;
};

async function add(page: Page, ...names: string[]): Promise<void> {
  await page.getByTestId("rail-projects").click();
  await page.getByTestId("discover-projects").first().click();
  for (const name of names) await page.getByTestId("discover-list").locator("li").filter({ hasText: name }).getByRole("button", { name: "Add" }).click();
  await page.keyboard.press("Escape");
  await expect(page.getByTestId("project-card")).toHaveCount(names.length);
}

test("empty state, then the three projects found, each with its reason; adding runs nothing", async ({ page }) => {
  await openApp(page);
  await page.getByTestId("rail-projects").click();
  await expect(page.getByTestId("view-projects")).toContainText("No project");
  await add(page, "meteo", "carnet", "firmware");
  await expect(card(page, "meteo")).toContainText("Vite");
  await expect(card(page, "meteo")).toContainText("releves");
  await expect(card(page, "carnet")).toContainText("Flask");
  await expect(card(page, "firmware")).toContainText("PlatformIO");
  await expect(card(page, "meteo").getByTestId("project-start")).toHaveAttribute("title", /Script “dev” of package\.json/);
  await expect(card(page, "carnet").getByTestId("project-start")).toHaveAttribute("title", /app\.py creates a Flask app/);
  expect(await terminalIds(page)).toEqual([]);
});

test("the first click on a detected command shows it; Cancel runs nothing", async ({ page }) => {
  await openApp(page);
  await add(page, "meteo");
  await card(page, "meteo").getByTestId("project-start").click();
  const confirm = page.getByTestId("confirm-command");
  await expect(confirm).toContainText("npm.cmd run dev");
  await expect(confirm).toContainText("C:\\Projets\\meteo");
  await expect(page.getByTestId("confirm-cancel")).toBeFocused();
  await page.getByTestId("confirm-cancel").click();
  await expect(confirm).toHaveCount(0);
  expect(await terminalIds(page)).toEqual([]);
});

test("running, Open in browser once it answers, Stop; the second start does not ask again", async ({ page }) => {
  await openApp(page);
  await add(page, "meteo");
  await card(page, "meteo").getByTestId("project-start").click();
  await page.getByTestId("confirm-run").click();
  await page.getByTestId("rail-projects").click();
  await expect(line(page)).toHaveAttribute("data-state", "running", { timeout: 20_000 });
  await expect(page.getByTestId("open-browser")).toBeVisible({ timeout: 20_000 });
  await expect(page.getByTestId("open-browser")).toHaveAttribute("title", "http://localhost:5190/");
  expect(await submissions(page, "npm.cmd run dev")).toBe(1);
  await page.getByTestId("run-stop").click();
  await expect(line(page)).not.toHaveAttribute("data-state", /running|stopping/, { timeout: 20_000 });
  await expect(page.getByTestId("open-browser")).toHaveCount(0);
  await card(page, "meteo").getByTestId("project-start").click();
  await expect(page.getByTestId("confirm-command")).toHaveCount(0);
  await expect.poll(() => submissions(page, "npm.cmd run dev"), { timeout: 20_000 }).toBe(2);
});

test("one click, one block: the command is recorded once", async ({ page }) => {
  await openApp(page);
  await add(page, "meteo");
  await card(page, "meteo").getByTestId("project-start").click();
  await page.getByTestId("confirm-run").click();
  await page.getByTestId("rail-projects").click();
  await expect(page.getByTestId("open-browser")).toBeVisible({ timeout: 20_000 });
  const [id] = await terminalIds(page);
  expect((await blocks(page, id)).map((b) => [b.command, b.state])).toEqual([["npm.cmd run dev", "running"]]);
});

test("a command that prints no address offers no browser", async ({ page }) => {
  await openApp(page);
  await add(page, "firmware");
  // PlatformIO has no "start": build is in the actions menu.
  await card(page, "firmware").getByTestId("project-actions").click();
  await page.getByTestId("project-action").filter({ hasText: "build" }).click();
  await page.getByTestId("confirm-run").click();
  await page.getByTestId("rail-projects").click();
  await expect(page.getByTestId("run-line")).toHaveAttribute("data-state", "ended", { timeout: 20_000 });
  await expect(page.getByTestId("open-browser")).toHaveCount(0);
});

test("busy port: who holds it and since when, another port, ending only after a question", async ({ page }) => {
  await openApp(page);
  await newTerminal(page);
  await run(page, "cd C:\\Projets\\meteo");
  await run(page, "npm run dev", { wait: false });
  await add(page, "meteo");
  await card(page, "meteo").getByTestId("project-start").click();
  await page.getByTestId("confirm-run").click();
  await page.getByTestId("rail-projects").click();
  const busy = page.getByTestId("busy-port");
  await expect(busy).toContainText(/Port 5190 is used by node\.exe since \d/, { timeout: 20_000 });
  await expect(page.getByTestId("other-port")).toContainText("5191");
  await page.getByTestId("end-port-user").click();
  await expect(page.getByTestId("dialog-confirm")).toBeVisible();
  await page.getByTestId("dialog-cancel").click();
  // Still held: the first server was not ended.
  await expect(busy).toBeVisible();
  await page.getByTestId("other-port").click();
  await expect.poll(() => boxText(page)).toContain("5191");
});

test("a group starts its actions side by side, after confirming each command", async ({ page }) => {
  await openApp(page);
  await add(page, "meteo");
  await card(page, "meteo").getByTestId("project-more").click();
  await page.getByTestId("project-new-group").click();
  await page.getByTestId("group-name").fill("Tout");
  await page.getByTestId("group-action").filter({ hasText: "test" }).locator("input").check();
  await expect(page.getByTestId("group-save")).toBeDisabled();
  await page.getByTestId("group-action").filter({ hasText: "dev" }).locator("input").check();
  await page.getByTestId("group-save").click();
  await card(page, "meteo").getByTestId("project-group").click();
  const confirm = page.getByTestId("confirm-command");
  await expect(confirm).toContainText("npm.cmd run dev");
  await expect(confirm).toContainText(/npm\.cmd (run )?test/);
  expect(await terminalIds(page)).toEqual([]);
  await page.getByTestId("confirm-run").click();
  await expect.poll(() => submissions(page, "npm.cmd run dev"), { timeout: 30_000 }).toBe(1);
  await expect.poll(() => submissions(page, "npm.cmd test"), { timeout: 30_000 }).toBe(1);
  await expect(page.getByTestId("pane")).toHaveCount(2);
});

test("renaming is kept; a changed command is shown again before it runs", async ({ page }) => {
  await openApp(page);
  await add(page, "meteo");
  await card(page, "meteo").getByTestId("project-start").click();
  await page.getByTestId("confirm-run").click();
  await page.getByTestId("rail-projects").click();
  await page.getByTestId("run-stop").click();
  await expect(line(page)).not.toHaveAttribute("data-state", /running|stopping/, { timeout: 20_000 });
  await card(page, "meteo").getByTestId("project-more").click();
  await page.getByTestId("project-edit").click();
  await page.getByLabel("Name", { exact: true }).fill("Station météo");
  await page.getByTestId("action-command").first().fill("npm run dev -- --port 5200");
  await page.getByTestId("project-save").click();
  await expect(card(page, "Station météo")).toBeVisible();
  await card(page, "Station météo").getByTestId("project-start").click();
  await expect(page.getByTestId("confirm-command")).toContainText("--port 5200");
});

test("shortcuts: a terminal in the folder, a Claude session there, removal that keeps files", async ({ page }) => {
  await openApp(page);
  await add(page, "carnet");
  await card(page, "carnet").getByTestId("project-claude").click();
  await expect(page.getByTestId("command-line")).toBeVisible();
  await expect(page.getByTestId("new-session")).toContainText("carnet");
  await page.keyboard.press("Escape");
  await page.getByTestId("rail-projects").click();
  await card(page, "carnet").getByTestId("project-terminal").click();
  await expect(box(page)).toBeVisible();
  await expect.poll(async () => Object.values((await appState(page)).terminals)[0]?.cwd).toBe("C:\\Projets\\carnet");
  await page.getByTestId("rail-projects").click();
  await card(page, "carnet").getByTestId("project-more").click();
  await page.getByTestId("project-remove").click();
  await expect(page.getByRole("alertdialog")).toContainText("not touched");
  await page.getByTestId("dialog-confirm").click();
  await expect(page.getByTestId("project-card")).toHaveCount(0);
});
