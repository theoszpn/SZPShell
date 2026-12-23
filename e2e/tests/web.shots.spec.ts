// Captures every view for the eye (SPEC 14.5): e2e/shots/<theme>-<lang>/<nn>-<name>.png.
// The views are listed in support/views.ts.
import { expect } from "@playwright/test";
import path from "node:path";
import { LANGUAGES, openApp, shots, test, THEMES } from "./support/web";
import { VIEWS } from "./support/views";

const SIZES = [
  { width: 1440, height: 900, suffix: "", views: VIEWS },
  { width: 1000, height: 600, suffix: "-1000", views: VIEWS.filter((view) => view.main) },
];

for (const theme of THEMES) {
  for (const language of LANGUAGES) {
    for (const size of SIZES) {
      for (const view of size.views) {
        const number = String(VIEWS.indexOf(view) + 1).padStart(2, "0");
        test(`${theme} ${language} ${size.width}: ${view.name}`, async ({ page }) => {
          await openApp(page, { theme, language, size, query: view.query, welcome: view.welcome, defaults: view.defaults });
          await view.show(page);
          await expect(page.locator("body")).toBeVisible();
          await page.screenshot({ path: path.join(shots, `${theme}-${language}`, `${number}-${view.name}${size.suffix}.png`), animations: "disabled" });
        });
      }
    }
  }
}
