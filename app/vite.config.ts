import react from "@vitejs/plugin-react";
import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { defineConfig } from "vite";

const { version } = JSON.parse(readFileSync(new URL("./package.json", import.meta.url), "utf8")) as { version: string };
const core = fileURLToPath(new URL("../core/src/", import.meta.url));

// Relative base: the same build is served from app:// in Electron and from any path on the web.
export default defineConfig({
  base: "./",
  plugins: [react()],
  resolve: { alias: [{ find: /^@szpshell\/core\/(.*)$/, replacement: `${core}$1` }] },
  define: { __APP_VERSION__: JSON.stringify(version) },
  build: { target: "es2022", sourcemap: true, chunkSizeWarningLimit: 1200 },
});
