// Fails when a raw design value appears outside app/src/design/tokens.css (CLAUDE.md):
// colours, pixel sizes and durations. Colours that xterm needs in TypeScript are read from CSS
// custom properties at run time, so no other file is excepted.
// Usage: node scripts/lint-tokens.mjs [app folder]   (the argument is for testing the lint itself)
import { existsSync, readdirSync, readFileSync, statSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const here = path.dirname(fileURLToPath(import.meta.url));
const app = path.resolve(process.argv[2] ?? path.join(here, "../app"));
const TOKENS = path.join(app, "src", "design", "tokens.css");
const COLOUR = /#(?:[0-9a-fA-F]{8}|[0-9a-fA-F]{6}|[0-9a-fA-F]{3,4})(?![0-9a-zA-Z_-])|\b(?:rgba?|hsla?|hwb|lab|lch|oklab|oklch)\(\s*[\d.]/;
/** A named colour as the value of a property that takes one. */
const NAMED = /\b(?:color|background|background-color|border(?:-[a-z]+)*|outline(?:-color)?|fill|stroke|box-shadow|text-shadow|caret-color|accent-color)\s*:[^;{}]*(?<![\w-])(?:white|black|red|green|blue|gray|grey|yellow|orange|purple|silver|navy|teal|cyan|magenta)(?![\w-])/i;
const CSS_SIZE = /(?<![\w-])\d*\.?\d+(?:px|rem|ms)\b|(?<![\w-])\d*\.?\d+s\b/;
/** In scripts, only strings are read: numbers such as timer delays or xterm's fontSize are logic. */
const SCRIPT_SIZE = /(["'`])(?:(?!\1).)*?(?<![\w-])\d*\.?\d+(?:px|rem|ms)\b(?:(?!\1).)*?\1/;
const problems = [];
let files = 0;

function walk(dir) {
  for (const name of readdirSync(dir)) {
    const file = path.join(dir, name);
    if (statSync(file).isDirectory()) walk(file);
    else if (/\.(css|tsx?|jsx?|mjs|html)$/.test(name) && file !== TOKENS) check(file);
  }
}

/** Removes comments but keeps the line numbers. A "//" after ":" is part of an address. */
function withoutComments(text, css) {
  const blank = (match) => match.replace(/[^\n]/g, " ");
  const stripped = text.replace(/\/\*[\s\S]*?\*\//g, blank).replace(/<!--[\s\S]*?-->/g, blank);
  return css ? stripped : stripped.replace(/(?<![:\\"'`/])\/\/.*$/gm, blank);
}

function check(file) {
  files++;
  const css = /\.(css|html)$/.test(file);
  const source = readFileSync(file, "utf8");
  const original = source.split("\n");
  withoutComments(source, css)
    .split("\n")
    .forEach((line, i) => {
      const code = line.replace(/url\([^)]*\)/g, "");
      const at = `${path.relative(app, file).replaceAll("\\", "/")}:${i + 1}`;
      const shown = (original[i] ?? "").trim().slice(0, 90);
      if (COLOUR.test(code) || (css && NAMED.test(code))) problems.push(`${at}  colour literal: ${shown}`);
      else if ((css ? CSS_SIZE : SCRIPT_SIZE).test(code)) problems.push(`${at}  size or duration literal: ${shown}`);
    });
}

const src = path.join(app, "src");
if (existsSync(src)) walk(src);
if (existsSync(app)) for (const name of readdirSync(app)) if (name.endsWith(".html")) check(path.join(app, name));

if (problems.length) {
  console.error(`lint-tokens: ${problems.length} raw design value(s) outside app/src/design/tokens.css\n` + problems.join("\n"));
  process.exit(1);
}
console.log(`lint-tokens: ok (${files} files)`);
