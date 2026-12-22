/// <reference types="node" />
// Every ANSI colour used as text must be readable on its terminal surface (SPEC 11).
import { readFileSync } from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";

const css = readFileSync(path.join(__dirname, "../src/design/tokens.css"), "utf8");

function block(selector: string): Record<string, string> {
  const start = css.indexOf(`${selector} {`);
  const body = css.slice(start, css.indexOf("}", start));
  return Object.fromEntries([...body.matchAll(/--([\w-]+):\s*(#[0-9a-f]{6});/g)].map((m) => [m[1]!, m[2]!]));
}

const luminance = (hex: string) =>
  [1, 3, 5]
    .map((i) => parseInt(hex.slice(i, i + 2), 16) / 255)
    .map((c) => (c <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4))
    .reduce((sum, c, i) => sum + c * [0.2126, 0.7152, 0.0722][i]!, 0);

const contrast = (a: string, b: string) => {
  const [light, dark] = [luminance(a), luminance(b)].sort((x, y) => y - x) as [number, number];
  return (light + 0.05) / (dark + 0.05);
};

describe.each(["dark", "light"])("the %s terminal surface", (surface) => {
  const tokens = block(`[data-term="${surface}"]`);
  const background = tokens["term-bg"]!;
  // Colour 0 on the near-black surface is a background tone, never text.
  const colours = Array.from({ length: 16 }, (_, i) => i).filter((i) => !(surface === "dark" && i === 0));

  it("has sixteen colours", () => {
    for (let i = 0; i < 16; i++) expect(tokens[`ansi-${i}`]).toBeDefined();
  });

  it.each(colours)("keeps ANSI colour %i at 4.5:1 or more", (i) => {
    expect(contrast(tokens[`ansi-${i}`]!, background)).toBeGreaterThanOrEqual(4.5);
  });

  it("keeps the text colours readable", () => {
    for (const name of ["term-fg", "term-muted"]) expect(contrast(tokens[name]!, background)).toBeGreaterThanOrEqual(4.5);
  });
});
