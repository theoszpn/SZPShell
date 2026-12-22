// Serves the built interface over app:// (never file://). Adapted from SZPFlow (MIT).
import { protocol } from "electron";
import { readFile } from "node:fs/promises";
import path from "node:path";

export const ORIGIN = "app://szpshell";

const MIME: Record<string, string> = {
  ".html": "text/html; charset=utf-8",
  ".js": "text/javascript; charset=utf-8",
  ".mjs": "text/javascript; charset=utf-8",
  ".css": "text/css; charset=utf-8",
  ".json": "application/json; charset=utf-8",
  ".map": "application/json; charset=utf-8",
  ".svg": "image/svg+xml",
  ".png": "image/png",
  ".ico": "image/x-icon",
  ".woff2": "font/woff2",
  ".ttf": "font/ttf",
};

/** Must be called before the app is ready. */
export function registerScheme(): void {
  protocol.registerSchemesAsPrivileged([
    { scheme: "app", privileges: { standard: true, secure: true, supportFetchAPI: true, stream: true, codeCache: true } },
  ]);
}

export function serveApp(root: string): void {
  protocol.handle("app", async (request) => {
    let file: string;
    try {
      const url = new URL(request.url);
      if (url.host !== "szpshell") return new Response("forbidden", { status: 403 });
      file = path.normalize(path.join(root, decodeURIComponent(url.pathname === "/" ? "/index.html" : url.pathname)));
    } catch {
      return new Response("bad request", { status: 400 });
    }
    if (!file.startsWith(root + path.sep)) return new Response("forbidden", { status: 403 });
    try {
      const body = await readFile(file);
      const type = MIME[path.extname(file).toLowerCase()] ?? "application/octet-stream";
      return new Response(new Uint8Array(body), { headers: { "content-type": type, "x-content-type-options": "nosniff" } });
    } catch {
      return new Response("not found", { status: 404 });
    }
  });
}
