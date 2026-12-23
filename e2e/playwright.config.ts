import { defineConfig, devices } from "@playwright/test";
import path from "node:path";
import { fileURLToPath } from "node:url";

// The test browser lives inside the project, so nothing is downloaded or installed elsewhere.
const here = path.dirname(fileURLToPath(import.meta.url));
process.env["PLAYWRIGHT_BROWSERS_PATH"] ??= path.resolve(here, "../.playwright-browsers");

// Another checkout or session may hold the default port: set SZP_ORIGIN to use another one.
const origin = process.env["SZP_ORIGIN"] ?? "http://localhost:4327";

// Only the web tests need a server. Without "--project" every project runs, so it is needed too.
// Playwright reads this file again in each worker, whose arguments differ: the choice is inherited.
const asked = process.argv.flatMap((argument, i) =>
  argument.startsWith("--project=") ? [argument.slice("--project=".length)] : argument === "--project" ? [process.argv[i + 1] ?? ""] : [],
);
process.env["SZP_NO_WEB_SERVER"] ??= asked.length > 0 && !asked.includes("web") ? "1" : "";

export default defineConfig({
  testDir: "./tests",
  timeout: 120_000,
  workers: 1,
  forbidOnly: true,
  reporter: [["list"]],
  outputDir: "./test-results",
  projects: [
    { name: "web", testMatch: /web\..*\.spec\.ts/, timeout: 45_000, use: { ...devices["Desktop Chrome"], viewport: { width: 1440, height: 900 }, baseURL: origin } },
    // Drives the packaged app: run "npm run pack" first. One at a time.
    { name: "desktop", testMatch: /desktop\..*\.spec\.ts/ },
    // A handful of tests of the packaged app on macOS: run "npm run pack:mac" first.
    { name: "mac-smoke", testMatch: /mac\..*\.spec\.ts/ },
    // Real Claude Code, run by hand only, never part of verify.
    { name: "claude", testMatch: /claude\..*\.spec\.ts/ },
  ],
  ...(process.env["SZP_NO_WEB_SERVER"]
    ? {}
    : {
        webServer: {
          command: `npx vite preview --port ${new URL(origin).port} --strictPort --bypass-lock`,
          cwd: "../app",
          url: origin,
          reuseExistingServer: false,
          timeout: 60_000,
        },
      }),
});
