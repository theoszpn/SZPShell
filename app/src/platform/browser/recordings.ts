// What the simulated shell prints for a few familiar commands. Invented content, plain English output
// as the real tools would give it.
const E = "\x1b[";
const red = (s: string) => `${E}31m${s}${E}0m`;
const green = (s: string) => `${E}32m${s}${E}0m`;
const yellow = (s: string) => `${E}33m${s}${E}0m`;
const blue = (s: string) => `${E}34m${s}${E}0m`;
const magenta = (s: string) => `${E}35m${s}${E}0m`;
const cyan = (s: string) => `${E}36m${s}${E}0m`;
const bold = (s: string) => `${E}1m${s}${E}0m`;
const dim = (s: string) => `${E}90m${s}${E}0m`;

export interface Recording {
  lines: string[];
  code: number;
  /** Stays running until Ctrl+C, like a development server. */
  forever?: boolean;
}

export const RECORDINGS: Record<string, Recording> = {
  "git status": {
    code: 0,
    lines: [
      "On branch releves",
      "Your branch is ahead of 'origin/releves' by 1 commit.",
      "",
      "Changes not staged for commit:",
      dim('  (use "git add <file>..." to update what will be committed)'),
      `\t${red("modified:   src/stations.ts")}`,
      `\t${red("modified:   tests/stations.test.ts")}`,
      "",
      "Untracked files:",
      `\t${red("src/pages/home.ts")}`,
      "",
    ],
  },
  "git diff": {
    code: 0,
    lines: [
      bold("diff --git a/src/stations.ts b/src/stations.ts"),
      bold("index 41c2a9e..9d03b7f 100644"),
      bold("--- a/src/stations.ts"),
      bold("+++ b/src/stations.ts"),
      `${cyan("@@ -12,6 +12,7 @@")} export function nearest(stations: Station[]) {`,
      "   const here = position();",
      red("-  return stations[0];"),
      green("+  const sorted = byDistance(stations, here);"),
      green("+  return sorted.find((station) => station.online);"),
      " }",
    ],
  },
  "npm test": {
    code: 1,
    lines: [
      "",
      dim("> meteo@0.3.0 test"),
      dim("> vitest run"),
      "",
      ` ${green("✓")} tests/units.test.ts ${dim("(8 tests)")}`,
      ` ${red("✗")} tests/stations.test.ts ${dim("(3 tests | 1 failed)")}`,
      `   ${red("✗ picks the nearest station that answers")}`,
      `     ${red("AssertionError: expected 'Col-Nord' to be 'Vallon'")}`,
      "",
      ` Tests  ${red("1 failed")} | ${green("10 passed")} ${dim("(11)")}`,
    ],
  },
  "npm run dev": {
    code: 0,
    forever: true,
    lines: [
      "",
      dim("> meteo@0.3.0 dev"),
      dim("> vite"),
      "",
      `  ${green(bold("VITE v8.4.2"))}  ${dim("ready in 214 ms")}`,
      "",
      `  ${green("➜")}  Local:   ${cyan("http://localhost:5190/")}`,
      `  ${green("➜")}  ${dim("Network: use --host to expose")}`,
      `${dim("10:42:07")} ${cyan("[vite]")} hmr update ${dim("/src/stations.ts")}`,
    ],
  },
  "python app.py": {
    code: 1,
    lines: [
      "Traceback (most recent call last):",
      `  File ${magenta('"C:\\Projets\\carnet\\app.py"')}, line ${magenta("3")}, in <module>`,
      "    from flask import Flask",
      `${magenta("ModuleNotFoundError")}: ${magenta("No module named 'flask'")}`,
    ],
  },
  "npm run build": {
    code: 2,
    lines: [
      "",
      dim("> meteo@0.3.0 build"),
      dim("> tsc && vite build"),
      "",
      `src/stations.ts(12,5): ${red("error")} TS2322: Type 'string' is not assignable to type 'number'.`,
      `src\\pages\\home.ts:4:10 - ${red("error")} TS2304: Cannot find name 'Station'.`,
      "",
      "Found 2 errors in the files src/stations.ts and src/pages/home.ts, see README.md",
    ],
  },
  // Familiar failures, to see how they are explained.
  "fail notfound": { code: 1, lines: [red("pyhton : The term 'pyhton' is not recognized as the name of a cmdlet, function, script file, or operable program.")] },
  "fail scripts": {
    code: 1,
    lines: [red("npm : File C:\\Program Files\\nodejs\\npm.ps1 cannot be loaded because running scripts is disabled on this system.")],
  },
  "fail port": { code: 1, lines: [red("Error: listen EADDRINUSE: address already in use :::5190"), dim("    at src/app.ts:12:5")] },
  "fail module": { code: 1, lines: ["Traceback (most recent call last):", `  File "app.py", line 3, in <module>`, "    from flask import Flask", "ModuleNotFoundError: No module named 'flask'"] },
  "fail git": { code: 128, lines: ["fatal: not a git repository (or any of the parent directories): .git"] },
  "fail ssh": { code: 255, lines: [red("@@@ WARNING: REMOTE HOST IDENTIFICATION HAS CHANGED! @@@"), "Host key verification failed."] },
  claude: {
    code: 0,
    lines: [
      "",
      `${magenta("✻")} ${bold("Claude Code")} ${dim("(demonstration)")}`,
      "",
      `${dim(">")} fix the test that picks the nearest station`,
      "",
      `● I read ${blue("src/stations.ts")} and ran the tests.`,
      `● ${yellow("Edit")}(src/stations.ts)`,
      `  ${dim("└ 2 lines added, 1 removed")}`,
      `● ${green("All 11 tests pass.")}`,
      "",
    ],
  },
};

export function colourChart(): string[] {
  const names = ["black", "red", "green", "yellow", "blue", "magenta", "cyan", "white"];
  const row = (base: number, prefix: string) => names.map((name, i) => `${E}${base + i}m${(prefix + name).padEnd(15)}${E}0m`).join("");
  return [row(30, ""), row(90, "bright "), names.map((name, i) => `${E}${40 + i}m ${name.padEnd(8)}${E}0m`).join(" ")];
}
