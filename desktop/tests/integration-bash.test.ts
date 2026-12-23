// szp.bash in a real bash, with a user's setup that is strict (`set -u`) and has a PROMPT_COMMAND
// ending in ";". On macOS this is bash 3.2, on Windows Git's bash. No terminal is needed: bash reads
// the lines from a pipe and prints the marks all the same.
import { spawnSync } from "node:child_process";
import { existsSync, mkdirSync, mkdtempSync, readFileSync, writeFileSync } from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";
import { MAC } from "../src/os";

const bash = MAC ? "/bin/bash" : [process.env.ProgramFiles, process.env["ProgramFiles(x86)"]].map((root) => path.join(root ?? "", "Git", "bin", "bash.exe")).find((f) => existsSync(f));
const base = path.resolve(__dirname, "../../.tmp/desktop-unit");
mkdirSync(base, { recursive: true });
const script = path.resolve(__dirname, "../integration/szp.bash");

/** Runs the lines and returns the marks in order, without the nonce. `old` forces the bash 3.2 way. */
function marks(lines: string[], old: boolean): { marks: string[]; errors: string } {
  const home = mkdtempSync(path.join(base, "bash-"));
  writeFileSync(path.join(home, ".bash_profile"), "set -u\nPROMPT_COMMAND='true;'\n");
  let file = script;
  if (old) {
    file = path.join(home, "szp-old.bash");
    const text = readFileSync(script, "utf8");
    // As bash 3.2 would take it: no PS0, no `${x@P}`, no array of prompt commands.
    writeFileSync(file, text.replace(/^\(\(BASH_VERSINFO.*__szp_old=1$/m, "__szp_old=1").replace(/if \(\(BASH_VERSINFO\[0\] > [45].*; then/g, "if ((0)); then"));
  }
  const done = spawnSync(bash!, ["--init-file", file.replace(/\\/g, "/"), "-i"], {
    input: `${lines.join("\n")}\nexit\n`,
    encoding: "utf8",
    timeout: 20_000,
    env: { ...process.env, HOME: home, SZP_NONCE: "abc", SZP_NO_HISTORY: "1", BASH_SILENCE_DEPRECATION_WARNING: "1" },
  });
  const found = [...done.stdout.matchAll(/\x1b\](?:133;([^\x07]*);szp=abc|7717;abc;(E;[^\x07]*))\x07/g)].map((m) => m[1] ?? m[2]!);
  return { marks: found, errors: done.stderr };
}

describe.runIf(!!bash)("szp.bash under a strict setup", () => {
  for (const old of [false, true]) {
    it(`keeps its marks, without an error${old ? ", the bash 3.2 way" : ""}`, { timeout: 30_000 }, () => {
      const { marks: seen, errors } = marks(["true", "false", "(exit 7)"], old);
      expect(errors).not.toMatch(/unbound variable|syntax error/);
      expect(seen.filter((mark) => /^D;\d/.test(mark))).toEqual(["D;0", "D;1", "D;7"]);
    });
  }

  it("gives a comment typed after a failure no result of its own, the bash 3.2 way", { timeout: 30_000 }, () => {
    const { marks: seen } = marks(["false", "# a note", ""], true);
    expect(seen.filter((mark) => /^D;\d/.test(mark))).toEqual(["D;1"]);
    expect(seen.filter((mark) => mark.includes("a note"))).toEqual([]);
  });
});
