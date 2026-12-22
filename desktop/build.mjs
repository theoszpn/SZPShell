// Bundles the main process, the preload script and the terminal host.
// node-pty and serialport stay outside the bundles: electron-builder copies them, unpacked,
// next to the asar (asarUnpack), and the host loads them from there at run time.
import { build } from "esbuild";
import { rmSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const here = path.dirname(fileURLToPath(import.meta.url));
rmSync(path.join(here, "dist"), { recursive: true, force: true });

await build({
  absWorkingDir: here,
  entryPoints: [
    { in: "src/main.ts", out: "main" },
    { in: "src/preload.ts", out: "preload" },
    { in: "src/host/index.ts", out: "host" },
    { in: "src/folders/worker.ts", out: "folderWorker" },
  ],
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
