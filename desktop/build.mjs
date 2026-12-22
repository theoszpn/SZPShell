// Bundles the main process, the preload script and the terminal host.
// node-pty and serialport stay outside the bundles: electron-builder copies them, unpacked,
// next to the asar (asarUnpack), and the host loads them from there at run time.
import { build } from "esbuild";
import { existsSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const here = path.dirname(fileURLToPath(import.meta.url));
const entries = ["src/main.ts", "src/preload.ts", "src/host/index.ts", "src/proof/host.ts"].filter((f) =>
  existsSync(path.join(here, f)),
);

await build({
  absWorkingDir: here,
  entryPoints: entries.map((f) => ({ in: f, out: f.replace(/^src\//, "").replace(/\/index\.ts$/, "").replace(/\.ts$/, "").replace(/\//g, "-") })),
  bundle: true,
  platform: "node",
  format: "cjs",
  target: "node24",
  external: ["electron", "node-pty", "serialport"],
  outdir: "dist",
  outExtension: { ".js": ".cjs" },
  sourcemap: true,
  logLevel: "info",
});
