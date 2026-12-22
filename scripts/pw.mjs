// Runs the Playwright command line with the project's own browser folder, so that no browser
// is ever downloaded or looked for outside the project. Usage: node scripts/pw.mjs test --project=web
import { spawnSync } from "node:child_process";
import { createRequire } from "node:module";
import path from "node:path";
import { fileURLToPath } from "node:url";

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
process.env.PLAYWRIGHT_BROWSERS_PATH ??= path.join(root, ".playwright-browsers");
const cli = createRequire(import.meta.url).resolve("@playwright/test/cli");
const result = spawnSync(process.execPath, [cli, ...process.argv.slice(2)], { stdio: "inherit", cwd: path.join(root, "e2e") });
process.exit(result.status ?? 1);
