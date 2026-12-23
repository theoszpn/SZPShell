// Folders (SPEC 7.4) over the invented disk: C:\Projets holds meteo, carnet, jardin-connecte.
import { expect } from "@playwright/test";
import type { Page } from "@playwright/test";
import { activePane, appState, blocks, box, boxText, newTerminal, openApp, run, test } from "./support/web";

async function start(page: Page, profile = "powershell"): Promise<void> {
  await openApp(page);
  await newTerminal(page, profile);
}
const cwd = async (page: Page) => {
  const s = await appState(page);
  const pane = await activePane(page).getAttribute("data-terminal-id");
  return s.terminals[pane ?? ""]?.cwd ?? "";
};
const open = async (page: Page) => {
  await page.keyboard.press("Control+Shift+O");
  await expect(page.getByTestId("panel-folders")).toBeVisible();
  await expect(page.getByTestId("folder-search")).toBeFocused();
};
const results = (page: Page) => page.getByTestId("folder-results").getByTestId("folder-item");

for (const query of ["met", "météo", "meto"]) {
  test(`"${query}" finds meteo and Enter goes there with a written command`, async ({ page }) => {
    await start(page);
    await open(page);
    await page.getByTestId("folder-search").fill(query);
    await expect(results(page).first()).toContainText("meteo");
    await page.getByTestId("folder-search").press("Enter");
    await expect(page.getByTestId("panel-folders")).toHaveCount(0);
    await expect.poll(() => cwd(page)).toBe("C:\\Projets\\meteo");
    expect((await blocks(page)).at(-1)?.command).toContain("C:\\Projets\\meteo");
  });
}

test("part of two words finds a folder", async ({ page }) => {
  await start(page);
  await open(page);
  await page.getByTestId("folder-search").fill("jard con");
  await expect(results(page).first()).toContainText("jardin-connecte");
});

test("Git Bash gets the path in its own syntax", async ({ page }) => {
  await start(page, "gitbash");
  await open(page);
  await page.getByTestId("folder-search").fill("carnet");
  await results(page).first().click();
  await expect.poll(async () => (await blocks(page)).at(-1)?.command ?? "").toContain("/c/Projets/carnet");
});

test("a busy terminal is left alone: a new one opens in the folder", async ({ page }) => {
  await start(page);
  await run(page, "sleep 60", { wait: false });
  await open(page);
  await page.getByTestId("folder-search").fill("carnet");
  await results(page).first().click();
  await expect(page.getByTestId("pane")).toHaveCount(2);
  await expect.poll(() => cwd(page)).toBe("C:\\Projets\\carnet");
});

test("pinning survives a reload; no match is said; Escape closes", async ({ page }) => {
  await start(page);
  await open(page);
  await page.getByTestId("folder-search").fill("carnet");
  await results(page).first().locator("..").getByTestId("folder-pin").click();
  await page.getByTestId("folder-search").fill("zzzzqq");
  await expect(page.getByTestId("panel-folders")).toContainText("No folder matches “zzzzqq”.");
  await page.keyboard.press("Escape");
  await expect(page.getByTestId("panel-folders")).toHaveCount(0);
  await page.reload();
  await page.getByTestId("strip-folders").click();
  await expect(page.getByTestId("panel-folders")).toContainText("Pinned");
  await expect(page.getByTestId("panel-folders").getByTestId("folder-item").first()).toContainText("carnet");
});

test("the file tree follows the terminal, inserts a path without running it, and cannot delete", async ({ page }) => {
  await start(page);
  await run(page, "cd C:\\Projets\\meteo");
  await page.getByTestId("strip-folders").click();
  await page.getByTestId("tree-toggle").click();
  const tree = page.getByTestId("file-tree");
  await expect(tree).toContainText("package.json");
  await tree.getByText("src", { exact: true }).click();
  await expect(tree).toContainText("stations.ts");
  const before = (await blocks(page)).length;
  await tree.getByText("stations.ts", { exact: true }).click();
  await expect(page.getByRole("menu")).not.toContainText(/delete|remove/i);
  await page.getByRole("menuitem", { name: "Insert the path" }).click();
  await expect.poll(() => boxText(page)).toContain("C:\\Projets\\meteo\\src\\stations.ts");
  expect((await blocks(page)).length).toBe(before);
  await expect(box(page)).toBeVisible();
});

test("a new folder is created from the tree", async ({ page }) => {
  await start(page);
  await run(page, "cd C:\\Projets\\brouillon");
  await page.getByTestId("strip-folders").click();
  await page.getByTestId("tree-toggle").click();
  await page.getByTestId("new-folder").click();
  await page.getByRole("textbox", { name: "Folder name" }).fill("relevés d'été");
  await page.getByRole("button", { name: "Create" }).click();
  await expect(page.getByTestId("file-tree")).toContainText("relevés d'été");
});
