// Fails when user-facing text lives in code instead of app/locales (CLAUDE.md), when a key used in
// code is missing from a locale, or when the French and English key sets differ.
// Usage: node scripts/lint-i18n.mjs [app folder]   (the argument is for testing the lint itself)
import { existsSync, readdirSync, readFileSync, statSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const here = path.dirname(fileURLToPath(import.meta.url));
const app = path.resolve(process.argv[2] ?? path.join(here, "../app"));
const LANGUAGES = ["fr", "en"];
/** Names that are the same in every language. A string made only of these needs no translation. */
const BRANDS = /\b(?:SZPShell|SZPFlow|SZPMath|SZP|Windows PowerShell|PowerShell|Git Bash|Claude Code|Claude|VS Code|WSL|SSH|USB|Raspberry Pi|ESP32|Arduino|GitHub|Git|Python|Node|npm|cmd|Ctrl|Shift|Alt|Enter|Esc|Tab)\b/g;
/** The browser platform holds recorded terminals and a simulated Claude: their content is data. */
const DATA = /[\\/]platform[\\/]browser[\\/]/;
const problems = [];

/** Flat "a.b" keys, whether the file is flat or nested. */
function flatten(value, prefix, into) {
  for (const [key, child] of Object.entries(value)) {
    const name = prefix ? `${prefix}.${key}` : key;
    if (child && typeof child === "object" && !Array.isArray(child)) flatten(child, name, into);
    else into.push([name, child]);
  }
  return into;
}

const strings = Object.fromEntries(
  LANGUAGES.map((language) => {
    const dir = path.join(app, "locales", language);
    const all = new Map();
    if (existsSync(dir)) {
      for (const file of readdirSync(dir).filter((name) => name.endsWith(".json"))) {
        const at = `locales/${language}/${file}`;
        let json;
        try {
          json = JSON.parse(readFileSync(path.join(dir, file), "utf8"));
        } catch (error) {
          problems.push(`${at}  invalid JSON: ${error.message}`);
          continue;
        }
        for (const [key, value] of flatten(json, "", [])) {
          if (all.has(key)) problems.push(`${at}  duplicate key "${key}"`);
          if (typeof value !== "string" || value.trim() === "") problems.push(`${at}  key "${key}" has no text`);
          all.set(key, String(value));
        }
      }
    }
    return [language, all];
  }),
);

const holes = (text) => [...text.matchAll(/\{\{?\s*(\w+)\s*\}?\}/g)].map((m) => m[1]).sort().join(",");
for (const language of LANGUAGES) {
  for (const other of LANGUAGES) {
    for (const [key, value] of strings[other]) {
      const mine = strings[language].get(key);
      if (mine === undefined) problems.push(`locales/${language}  missing key "${key}" (present in ${other})`);
      // Reported once, from the French side.
      else if (language === "fr" && other === "en" && !/\{\w+,\s*plural/.test(mine + value) && holes(mine) !== holes(value)) {
        problems.push(`locales  key "${key}" does not use the same {placeholders} in French and English`);
      }
    }
  }
}

// The ">" of "=>", "->" and ">=" does not close a tag.
const JSX_TEXT = /(?<![=-])>(?!=)\s*([^<>{}]*[A-Za-zÀ-ÿ]{2}[^<>{}]*)\s*</;
/** A sentence alone on its line, as in multi-line JSX. */
const BARE_TEXT = /^\s*[A-ZÀ-Ý][a-zà-ÿ'’]*(?: [A-Za-zÀ-ÿ'’]+)+[.!?…:]?\s*$/;
/** A single word alone on its line, only when the line before closes a tag. */
const BARE_WORD = /^\s*[A-ZÀ-Ý][a-zà-ÿ'’]+[.!?…]?\s*$/;
const ATTRIBUTE_NAMES = "aria-label|aria-description|aria-valuetext|aria-roledescription|aria-placeholder|label|title|placeholder|alt|tooltip|closeLabel|retryLabel|data-tooltip";
const ATTRIBUTE = new RegExp(`(?<![\\w-])(?:${ATTRIBUTE_NAMES})=(?:"([^"]*)"|'([^']*)'|\\{((?:[^{}]|\\{[^{}]*\\})*)\\})`, "g");
const PROPERTY_TEXT = /(?<![\w-])(?:label|title|placeholder|tooltip|ariaLabel|"aria-label")\s*:\s*(["'`])((?:(?!\1).)*)\1/g;
const ACCENTED = /(["'`])((?:(?!\1).)*[À-ÖØ-öø-ÿ](?:(?!\1).)*)\1/;
const LITERAL = /(["'`])((?:(?!\1).)*)\1/g;
/** Keys written out: t("a.b"), t(cond ? "a.b" : "a.c") and labelKey: "a.b". */
const CALL = /(?<![\w.])t\(([^()]*(?:\([^()]*\)[^()]*)*)\)/g;
const PROPERTY_KEY = /\b(?:labelKey|titleKey|bodyKey)\s*[:=]\s*"([^"]+)"/g;
const KEY_LITERAL = /"([a-z][\w-]*(?:\.[\w-]+)+)"/g;
/** Keys built at run time: at least one key must start with the fixed part. */
const TEMPLATE_KEY = /(?<![\w.])t\(\s*`([^`$]*)\$\{/g;

/** True when a string still holds words once names, holes and symbols are removed. */
function isProse(text) {
  const rest = text.replace(/\$\{[^}]*\}/g, " ").replace(/&[a-z]+;/g, " ").replace(BRANDS, " ");
  return /[A-Za-zÀ-ÿ]{2}/.test(rest);
}

/** The literals of an attribute written as an expression, translation calls and comparisons left out. */
function literalsOf(expression) {
  const rest = expression.replace(CALL, " ").replace(/(?:===|!==)\s*(["'`])(?:(?!\1).)*\1/g, " ");
  return [...rest.matchAll(LITERAL)].map((m) => m[2]).filter((value) => !/^[a-z]+(?:[.\-_:/][\w-]+)+$/.test(value));
}

let files = 0;
function walk(dir) {
  for (const name of readdirSync(dir)) {
    const file = path.join(dir, name);
    if (statSync(file).isDirectory()) walk(file);
    else if (/\.(tsx?|jsx?)$/.test(name) && !name.endsWith(".d.ts")) check(file);
  }
}

function need(rel, key) {
  for (const language of LANGUAGES) {
    if (!strings[language].has(key)) problems.push(`${rel}  missing ${language} string for key "${key}"`);
  }
}

function check(file) {
  files++;
  const rel = path.relative(app, file).replaceAll("\\", "/");
  const source = readFileSync(file, "utf8").replace(/\/\*[\s\S]*?\*\//g, (m) => m.replace(/[^\n]/g, " "));
  for (const [, args] of source.matchAll(CALL)) {
    // Only the key argument: everything before the first comma that is not inside brackets.
    const first = args.split(/,(?![^[]*\])/)[0] ?? "";
    for (const [, key] of first.matchAll(KEY_LITERAL)) need(rel, key);
  }
  for (const [, key] of source.matchAll(PROPERTY_KEY)) need(rel, key);
  for (const [, prefix] of source.matchAll(TEMPLATE_KEY)) {
    for (const language of LANGUAGES) {
      if (![...strings[language].keys()].some((key) => key.startsWith(prefix))) problems.push(`${rel}  no ${language} key starts with "${prefix}"`);
    }
  }
  if (DATA.test(file)) return;
  const tsx = /\.[tj]sx$/.test(file);
  let previous = "";
  source.split("\n").forEach((line, i) => {
    const code = line.replace(/(?<![:\\"'`/])\/\/.*$/, "");
    const before = previous;
    if (code.trim()) previous = code.trim();
    if (/^\s*(import |export type|export \* |type |interface )/.test(code) || /\bconsole\.\w+\(|\bnew Error\(/.test(code)) return;
    const found = [];
    for (const [, , value] of code.matchAll(PROPERTY_TEXT)) if (isProse(value) && /^[A-ZÀ-Ý]|\s/.test(value)) found.push(value);
    if (tsx) {
      for (const match of code.matchAll(ATTRIBUTE)) {
        const values = match[3] === undefined ? [match[1] ?? match[2] ?? ""] : literalsOf(match[3]);
        found.push(...values.filter(isProse));
      }
      const text = JSX_TEXT.exec(code)?.[1] ?? BARE_TEXT.exec(code)?.[0] ?? (/(?<![=-])>$/.test(before) ? BARE_WORD.exec(code)?.[0] : undefined);
      // Only prose counts: code caught between ">" and "<" contains operators or brackets.
      if (text && /^[A-Za-zÀ-ÿ0-9 ,.'’!?:«»%…&;+/-]+$/.test(text.trim()) && !/\?\.|\.\w/.test(text) && isProse(text)) found.push(text);
    }
    const accented = ACCENTED.exec(code)?.[2];
    // Character sets used to strip accents are not text.
    if (accented && /[A-Za-zÀ-ÿ]{3}/.test(accented) && /\s/.test(accented) && !/[[\]\\]/.test(accented)) found.push(accented);
    for (const value of new Set(found.map((v) => v.trim()))) problems.push(`${rel}:${i + 1}  text in code: ${value.slice(0, 70)}`);
  });
}

const src = path.join(app, "src");
if (existsSync(src)) walk(src);
if (problems.length) {
  console.error(`lint-i18n: ${problems.length} problem(s)\n` + [...new Set(problems)].join("\n"));
  process.exit(1);
}
console.log(`lint-i18n: ok (${strings.fr.size} strings in each language, ${files} files)`);
