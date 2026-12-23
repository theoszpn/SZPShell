// Renders the artwork of the Windows installer to desktop/installer: the side panel of the welcome
// and finish pages (164 x 314), the one of the uninstaller, and the page header (150 x 57), as the
// 24-bit bitmaps NSIS asks for. The colours are read from the application's tokens and the mark from
// desktop/icons/icon.svg, so nothing about the brand is written twice. PNG previews go to
// .tmp/installer-art, to be looked at.
import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
process.env.PLAYWRIGHT_BROWSERS_PATH ??= path.join(root, ".playwright-browsers");
const { chromium } = await import("@playwright/test");
const out = path.join(root, "desktop/installer");
const previews = path.join(root, ".tmp/installer-art");
mkdirSync(out, { recursive: true });
mkdirSync(previews, { recursive: true });

const tokens = readFileSync(path.join(root, "app/src/design/tokens.css"), "utf8");
/** The first declaration after `scope` of a custom property: the light theme comes first in the file. */
function token(name, scope = ":root") {
  const from = tokens.indexOf(`\n${scope} {`);
  const found = from < 0 ? null : tokens.slice(from).match(new RegExp(`--${name}:\\s*([^;]+);`));
  if (!found) throw new Error(`token --${name} not found under ${scope}`);
  return found[1].trim();
}
const dark = '[data-theme="dark"]';
const colour = {
  from: token("logo-from"),
  to: token("logo-to"),
  ink: token("logo-ink"),
  muted: token("color-text-tertiary", dark),
  accent: token("color-brand", dark),
  paper: token("color-surface"),
  text: token("color-text"),
};
const font = token("font-title");
const icon = readFileSync(path.join(root, "desktop/icons/icon.svg"), "utf8");
const mark = (size) => `data:image/svg+xml;base64,${Buffer.from(icon.replace('width="1024" height="1024"', `width="${size}" height="${size}"`)).toString("base64")}`;
/** The sigma alone, for the large faint one that bleeds off the panel. */
const sigma = icon.match(/<polygon points="([^"]+)"/)[1];

function sidebar(accent) {
  return `<svg xmlns="http://www.w3.org/2000/svg" width="164" height="314" viewBox="0 0 164 314" font-family='${font}'>
  <defs>
    <linearGradient id="bg" x1="0" y1="0" x2="0.7" y2="1"><stop offset="0" stop-color="${colour.from}"/><stop offset="1" stop-color="${colour.to}"/></linearGradient>
    <radialGradient id="glow" cx="0" cy="1" r="1"><stop offset="0" stop-color="${accent}" stop-opacity="0.22"/><stop offset="1" stop-color="${accent}" stop-opacity="0"/></radialGradient>
  </defs>
  <rect width="164" height="314" fill="url(#bg)"/>
  <rect y="114" width="164" height="200" fill="url(#glow)"/>
  <polygon points="${sigma}" fill="${colour.ink}" fill-opacity="0.05" transform="translate(12 130) scale(2.1)"/>
  <image href="${mark(56)}" x="20" y="28" width="56" height="56"/>
  <text x="19" y="122" font-size="25" font-weight="700" fill="${colour.ink}">SZPShell</text>
  <rect x="20" y="134" width="26" height="3" rx="1.5" fill="${accent}"/>
  <text x="20" y="292" font-size="11" letter-spacing="2" fill="${colour.muted}">SZP</text>
</svg>`;
}

// The wizard's header is white, so this one is too: a dark block would look pasted on.
const header = `<svg xmlns="http://www.w3.org/2000/svg" width="150" height="57" viewBox="0 0 150 57" font-family='${font}'>
  <rect width="150" height="57" fill="${colour.paper}"/>
  <image href="${mark(32)}" x="22" y="12" width="32" height="32"/>
  <text x="62" y="34" font-size="17" font-weight="700" fill="${colour.text}">SZPShell</text>
</svg>`;

/** A 24-bit bitmap: rows bottom-up, BGR, each padded to four bytes. */
function bmp(width, height, rgba) {
  const stride = Math.ceil((width * 3) / 4) * 4;
  const data = Buffer.alloc(stride * height);
  for (let y = 0; y < height; y++) {
    for (let x = 0; x < width; x++) {
      const from = (y * width + x) * 4;
      const to = (height - 1 - y) * stride + x * 3;
      data[to] = rgba[from + 2];
      data[to + 1] = rgba[from + 1];
      data[to + 2] = rgba[from];
    }
  }
  const head = Buffer.alloc(54);
  head.write("BM", 0);
  head.writeUInt32LE(head.length + data.length, 2);
  head.writeUInt32LE(head.length, 10);
  head.writeUInt32LE(40, 14);
  head.writeInt32LE(width, 18);
  head.writeInt32LE(height, 22);
  head.writeUInt16LE(1, 26);
  head.writeUInt16LE(24, 28);
  head.writeUInt32LE(data.length, 34);
  head.writeInt32LE(2835, 38);
  head.writeInt32LE(2835, 42);
  return Buffer.concat([head, data]);
}

// Greyscale smoothing: coloured ClearType fringes do not belong in a picture.
const browser = await chromium.launch({ args: ["--disable-lcd-antialiasing", "--font-render-hinting=none"] });
const page = await browser.newPage();
const art = [
  ["installerSidebar", 164, 314, sidebar(colour.accent)],
  // Removing is not a moment for the accent colour.
  ["uninstallerSidebar", 164, 314, sidebar(colour.muted)],
  ["installerHeader", 150, 57, header],
];
for (const [name, width, height, svg] of art) {
  await page.setViewportSize({ width, height });
  await page.setContent(`<body style="margin:0"><style>text{opacity:.99;will-change:transform}svg{display:block;will-change:transform}</style>${svg}</body>`, { waitUntil: "load" });
  const png = await page.screenshot({ clip: { x: 0, y: 0, width, height } });
  const rgba = await page.evaluate(async (dataUrl) => {
    const image = new Image();
    image.src = dataUrl;
    await image.decode();
    const canvas = document.createElement("canvas");
    canvas.width = image.width;
    canvas.height = image.height;
    const context = canvas.getContext("2d");
    context.drawImage(image, 0, 0);
    return Array.from(context.getImageData(0, 0, image.width, image.height).data);
  }, "data:image/png;base64," + png.toString("base64"));
  writeFileSync(path.join(out, `${name}.bmp`), bmp(width, height, rgba));
  writeFileSync(path.join(previews, `${name}.png`), png);
}
// The three together, enlarged, so that each pixel can be judged.
const images = art
  .map(([name, width]) => `<img width="${width * 2}" style="image-rendering:pixelated" src="data:image/bmp;base64,${readFileSync(path.join(out, `${name}.bmp`)).toString("base64")}">`)
  .join("");
await page.setViewportSize({ width: 1020, height: 660 });
await page.setContent(`<body style="margin:0;padding:16px;display:flex;gap:16px;align-items:flex-start;background:#8a8a8a">${images}</body>`, { waitUntil: "load" });
await page.screenshot({ path: path.join(previews, "all-x2.png") });
await browser.close();
console.log(`installer artwork written to ${out}; previews in ${previews}`);
