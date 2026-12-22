// Renders the SZPShell mark to desktop/icons: the master SVG, a 1024 px PNG and a Windows .ico.
// The mark is exactly SZPMath's (sigma, cursor bar, 22.5 % corner radius); only the colours differ,
// plus a thin light inner edge without which a black square disappears on a dark taskbar.
import { mkdirSync, writeFileSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
// Playwright reads this variable when it is imported, so it is set first and imported after.
process.env.PLAYWRIGHT_BROWSERS_PATH ??= path.join(root, ".playwright-browsers");
const { chromium } = await import("@playwright/test");
const out = path.join(root, "desktop/icons");
const previews = path.join(root, ".tmp/icon-preview");
mkdirSync(out, { recursive: true });
mkdirSync(previews, { recursive: true });

/**
 * The edge is 1 unit of the 120 box in the master. Below 120 px that is less than a pixel and
 * fades away, so each small size gets an edge of one device pixel, a little stronger.
 */
function svg(size) {
  const unit = 120 / size;
  const width = Math.max(1, unit);
  const opacity = size <= 32 ? 0.34 : size <= 64 ? 0.28 : 0.2;
  const n = (value) => Number(value.toFixed(3));
  return `<svg xmlns="http://www.w3.org/2000/svg" width="${size}" height="${size}" viewBox="0 0 120 120">
  <defs><linearGradient id="bg" x1="0" y1="0" x2="0.6" y2="1"><stop offset="0" stop-color="#2a2a2d"/><stop offset="1" stop-color="#050506"/></linearGradient></defs>
  <rect width="120" height="120" rx="27" fill="url(#bg)"/>
  <rect x="${n(width / 2)}" y="${n(width / 2)}" width="${n(120 - width)}" height="${n(120 - width)}" rx="${n(27 - width / 2)}" fill="none" stroke="#ffffff" stroke-opacity="${opacity}" stroke-width="${n(width)}"/>
  <polygon points="30,27 76,27 76,40 48,40 66,60 48,80 76,80 76,93 30,93 30,86 52,60 30,34" fill="#ffffff"/>
  <rect x="86" y="27" width="6" height="66" rx="3" fill="#e5e5e7"/>
</svg>
`;
}

writeFileSync(path.join(out, "icon.svg"), svg(1024));
const browser = await chromium.launch();
const page = await browser.newPage();
async function render(size) {
  await page.setViewportSize({ width: size, height: size });
  await page.setContent(`<body style="margin:0;background:transparent">${svg(size)}</body>`);
  return page.screenshot({ omitBackground: true, clip: { x: 0, y: 0, width: size, height: size } });
}
writeFileSync(path.join(out, "icon.png"), await render(1024));

// Windows .ico, written by hand so that no native tool is needed: classic 32-bit bitmaps for the
// small sizes (the installer builder and old shells expect them) and a PNG for 256 px.
const sizes = [16, 24, 32, 48, 64, 128, 256];
const entries = [];
const small = new Map();
for (const size of sizes) {
  const png = await render(size);
  if (size <= 32) small.set(size, png);
  if (size === 256) {
    entries.push({ size, data: png });
    continue;
  }
  const rgba = Buffer.from(
    await page.evaluate(async (dataUrl) => {
      const image = new Image();
      image.src = dataUrl;
      await image.decode();
      const canvas = document.createElement("canvas");
      canvas.width = image.width;
      canvas.height = image.height;
      const context = canvas.getContext("2d");
      context.drawImage(image, 0, 0);
      return Array.from(context.getImageData(0, 0, image.width, image.height).data);
    }, "data:image/png;base64," + png.toString("base64")),
  );
  const header = Buffer.alloc(40);
  header.writeUInt32LE(40, 0);
  header.writeInt32LE(size, 4);
  header.writeInt32LE(size * 2, 8); // colour rows plus mask rows
  header.writeUInt16LE(1, 12);
  header.writeUInt16LE(32, 14);
  const pixels = Buffer.alloc(size * size * 4);
  for (let y = 0; y < size; y++) {
    for (let x = 0; x < size; x++) {
      const from = (y * size + x) * 4;
      const to = ((size - 1 - y) * size + x) * 4; // bitmaps are stored bottom-up, as BGRA
      pixels[to] = rgba[from + 2];
      pixels[to + 1] = rgba[from + 1];
      pixels[to + 2] = rgba[from];
      pixels[to + 3] = rgba[from + 3];
    }
  }
  const mask = Buffer.alloc(Math.ceil(size / 32) * 4 * size); // all zero: alpha decides
  entries.push({ size, data: Buffer.concat([header, pixels, mask]) });
}
const directory = Buffer.alloc(6 + 16 * entries.length);
directory.writeUInt16LE(1, 2);
directory.writeUInt16LE(entries.length, 4);
let offset = directory.length;
entries.forEach((entry, index) => {
  const at = 6 + 16 * index;
  directory.writeUInt8(entry.size === 256 ? 0 : entry.size, at);
  directory.writeUInt8(entry.size === 256 ? 0 : entry.size, at + 1);
  directory.writeUInt16LE(1, at + 4);
  directory.writeUInt16LE(32, at + 6);
  directory.writeUInt32LE(entry.data.length, at + 8);
  directory.writeUInt32LE(offset, at + 12);
  offset += entry.data.length;
});
writeFileSync(path.join(out, "icon.ico"), Buffer.concat([directory, ...entries.map((entry) => entry.data)]));

// Previews of the small sizes on a dark and a light taskbar, to be looked at: once at real size,
// once enlarged without smoothing so that each pixel can be judged.
for (const [name, background] of [["dark", "#1c1c1c"], ["light", "#f3f3f3"]]) {
  for (const zoom of [1, 8]) {
    await page.setViewportSize({ width: (16 + 24 + 32) * zoom + 64, height: 32 * zoom + 32 });
    const images = [...small]
      .map(([size, png]) => `<img width="${size * zoom}" height="${size * zoom}" style="image-rendering:pixelated" src="data:image/png;base64,${png.toString("base64")}">`)
      .join("");
    await page.setContent(`<body style="margin:0;padding:16px;display:flex;gap:16px;align-items:center;background:${background}">${images}</body>`);
    await page.screenshot({ path: path.join(previews, `${name}-x${zoom}.png`) });
  }
}
await browser.close();
console.log(`icon written to ${out} (ico: ${sizes.join(", ")} px); previews in ${previews}`);
