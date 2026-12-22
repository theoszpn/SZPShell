// Suggestions in the input box (SPEC 6.6).
import { expect } from "@playwright/test";
import type { Page } from "@playwright/test";
import { activePane, blocks, box, newTerminal, openApp, run, screen, test } from "./support/web";

async function start(page: Page): Promise<void> {
  await openApp(page);
  await newTerminal(page);
  await run(page, "cd C:\\Projets\\meteo");
  await box(page).click();
}
const list = (page: Page) => page.getByTestId("suggest-list");
const items = (page: Page) => page.getByTestId("suggest-item");
/** Where the text stands: the box's left and top, and the terminal's. */
const places = async (page: Page) => {
  const a = (await box(page).boundingBox())!;
  const b = (await screen(page).boundingBox())!;
  return [Math.round(a.x), Math.round(a.y), Math.round(b.x), Math.round(b.y), Math.round(b.height)];
};

test("npm scripts are listed; the list never moves the text", async ({ page }) => {
  await start(page);
  await page.keyboard.type("npm run");
  const before = await places(page);
  await page.keyboard.type(" ");
  await expect(list(page)).toBeVisible();
  for (const script of ["dev", "build", "test"]) await expect(list(page)).toContainText(script);
  expect(await places(page)).toEqual(before);
  await page.keyboard.type("bu");
  await expect(items(page)).toHaveCount(1);
  expect(await places(page)).toEqual(before);
});

for (const key of ["Tab", "ArrowRight"]) {
  test(`${key} accepts the suggestion without running it`, async ({ page }) => {
    await start(page);
    const count = (await blocks(page)).length;
    await page.keyboard.type("npm run bu");
    await expect(list(page)).toBeVisible();
    await page.keyboard.press(key);
    await expect(box(page)).toHaveValue("npm run build");
    expect((await blocks(page)).length).toBe(count);
  });
}

test("Escape closes the list and keeps the text; Enter runs what is written, not a suggestion", async ({ page }) => {
  await start(page);
  await page.keyboard.type("npm run bu");
  await expect(list(page)).toBeVisible();
  await page.keyboard.press("Escape");
  await expect(list(page)).toHaveCount(0);
  await expect(box(page)).toHaveValue("npm run bu");
  await page.keyboard.press("Enter");
  await expect.poll(async () => (await blocks(page)).at(-1)?.command).toBe("npm run bu");
});

test("folders and files of this folder are offered", async ({ page }) => {
  await start(page);
  await page.keyboard.type("cd sr");
  await expect(list(page)).toContainText("src");
  await page.keyboard.press("Tab");
  await expect(box(page)).toHaveValue(/^cd src/);
});

test("grey completion from history: Tab takes it", async ({ page }) => {
  await start(page);
  await run(page, "echo relevé du matin");
  await box(page).click();
  await page.keyboard.type("echo rel");
  await expect(activePane(page).getByTestId("box-colours")).toContainText("echo relevé du matin");
  await page.keyboard.press("Tab");
  await expect(box(page)).toHaveValue("echo relevé du matin");
});
