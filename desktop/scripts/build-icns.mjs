// desktop/icons/icon.icns from the 1024 px mark, with macOS's own tools. Run on macOS only.
import { execFileSync } from "node:child_process";
import { mkdirSync, rmSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const desktop = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const source = path.join(desktop, "icons", "icon.png");
const set = path.resolve(desktop, "../.tmp/icon.iconset");
rmSync(set, { recursive: true, force: true });
mkdirSync(set, { recursive: true });
for (const size of [16, 32, 128, 256, 512]) {
  for (const scale of [1, 2]) {
    const pixels = String(size * scale);
    const name = `icon_${size}x${size}${scale === 2 ? "@2x" : ""}.png`;
    execFileSync("/usr/bin/sips", ["-z", pixels, pixels, source, "--out", path.join(set, name)], { stdio: "ignore" });
  }
}
execFileSync("/usr/bin/iconutil", ["-c", "icns", set, "-o", path.join(desktop, "icons", "icon.icns")]);
