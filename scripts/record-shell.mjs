// Records real terminal output of PowerShell 5.1, cmd and Git Bash, with the integration scripts,
// for the parser tests: core/tests/fixtures/recordings/<shell>.json.
// The shells get an invented identity and a home folder of their own, and everything that could
// still name this computer or its user is replaced before anything is written outside .tmp/.
// Usage: node scripts/record-shell.mjs [powershell] [cmd] [gitbash]
import { execFileSync } from "node:child_process";
import { randomBytes } from "node:crypto";
import { existsSync, mkdirSync, writeFileSync } from "node:fs";
import net from "node:net";
import { createRequire } from "node:module";
import os from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const require = createRequire(path.join(root, "package.json"));
const pty = require("node-pty");
const { Terminal } = require("@xterm/headless");

const integration = path.join(root, "desktop/integration");
const raw = path.join(root, ".tmp/record");
const work = path.join(raw, "travail été (démo)");
const home = path.join(raw, "home");
const out = path.join(root, "core/tests/fixtures/recordings");
for (const folder of [work, path.join(work, "sous dossier"), path.join(home, "AppData/Roaming"), path.join(home, "AppData/Local/Temp"), out]) mkdirSync(folder, { recursive: true });

const SYSTEM = process.env.SystemRoot ?? "C:\\Windows";
const SHELLS = {
  powershell: path.join(SYSTEM, "System32/WindowsPowerShell/v1.0/powershell.exe"),
  cmd: path.join(SYSTEM, "System32/cmd.exe"),
  gitbash: path.join(process.env.ProgramFiles ?? "C:\\Program Files", "Git/bin/bash.exe"),
};

// ── identity ──────────────────────────────────────────────────────────────
function environment(extra) {
  const env = {};
  for (const [key, value] of Object.entries(process.env)) {
    if (/^(ELECTRON_|CLAUDE|CONDA|SZP_|NODE_OPTIONS|GIT_|ORIGINAL_|CHROME_|npm_|ONEDRIVE|LOGONSERVER|USERDOMAIN)/i.test(key)) continue;
    env[key] = value;
  }
  // PSReadLine's history, bash's history and any profile are looked for under the invented home.
  return {
    ...env,
    USERNAME: "sam",
    USER: "sam",
    COMPUTERNAME: "atelier",
    HOSTNAME: "atelier",
    USERPROFILE: home,
    HOME: home,
    HOMEDRIVE: path.parse(home).root.replace(/\\$/, ""),
    HOMEPATH: home.slice(2),
    APPDATA: path.join(home, "AppData", "Roaming"),
    LOCALAPPDATA: path.join(home, "AppData", "Local"),
    TEMP: path.join(home, "AppData", "Local", "Temp"),
    TMP: path.join(home, "AppData", "Local", "Temp"),
    HISTFILE: "/dev/null",
    ...extra,
  };
}

/** What must not appear in a recording, with what replaces it. Longest first. */
function secrets() {
  const real = os.userInfo().username;
  const profile = os.homedir();
  const pairs = [];
  const forms = (folder) => {
    const forward = folder.replaceAll("\\", "/");
    const msys = forward.replace(/^([A-Za-z]):/, (_, drive) => `/${drive.toLowerCase()}`);
    // bash writes its command text with doubled backslashes.
    return [folder, forward, msys, folder.replaceAll("\\", "\\\\")];
  };
  for (const [from, to] of [[home, "C:\\Users\\sam"], [profile, "C:\\Users\\sam"]]) {
    forms(from).forEach((form, i) => pairs.push([form, forms(to)[i]]));
  }
  let email = null;
  try {
    email = execFileSync("git", ["config", "user.email"], { encoding: "utf8" }).trim();
  } catch {
    // No address configured: nothing to look for.
  }
  let gitName = null;
  try {
    gitName = execFileSync("git", ["config", "user.name"], { encoding: "utf8" }).trim();
  } catch {
    // Same.
  }
  if (email) pairs.push([email, "sam@example.org"]);
  if (gitName) pairs.push([gitName, "sam"]);
  pairs.push([os.hostname(), "atelier"], [real, "sam"]);
  return pairs.filter(([from]) => from && from.length >= 3 && !/^(sam|atelier)$/i.test(from)).sort((a, b) => b[0].length - a[0].length);
}

const escaped = (text) => text.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
const b64 = (text) => Buffer.from(text, "utf8").toString("base64");
const unb64 = (text) => Buffer.from(text, "base64").toString("utf8");
/** PowerShell marks carry their text in base64 (`b64:`): a name could hide inside. */
const BASE64_MARK = /(\x1b\]7717;[^;\x07]*;[WE];b64:)([A-Za-z0-9+/]+={0,2})(?=\x07)/g;
/** The text of a mark field, which says its own encoding (`b64:`, `esc:`, else raw). */
function textOf(value) {
  if (value.startsWith("b64:")) return unb64(value.slice(4));
  if (value.startsWith("esc:")) return value.slice(4).replace(/\\([\\n])/g, (_, c) => (c === "n" ? "\n" : "\\"));
  return value;
}

function replaceAll(text, pairs) {
  return pairs.reduce((result, [from, to]) => result.replace(new RegExp(escaped(from), "gi"), () => to), text);
}

/** Scrubs the chunks. A name cut between two chunks is found too: the earlier chunk keeps the replacement. */
function scrub(chunks, pairs) {
  let joined = chunks.join("");
  const boundaries = [];
  let at = 0;
  for (const chunk of chunks) boundaries.push((at += chunk.length));
  const apply = (pattern, make) => {
    const edits = [...joined.matchAll(pattern)].map((m) => ({ start: m.index, end: m.index + m[0].length, text: make(m) })).filter((e) => e.text !== joined.slice(e.start, e.end));
    for (const edit of edits.reverse()) {
      joined = joined.slice(0, edit.start) + edit.text + joined.slice(edit.end);
      const delta = edit.text.length - (edit.end - edit.start);
      for (let i = 0; i < boundaries.length; i++) {
        if (boundaries[i] >= edit.end) boundaries[i] += delta;
        else if (boundaries[i] > edit.start) boundaries[i] = edit.start + edit.text.length;
      }
    }
  };
  apply(BASE64_MARK, (m) => m[1] + b64(replaceAll(unb64(m[2]), pairs)));
  for (const [from, to] of pairs) apply(new RegExp(escaped(from), "gi"), () => to);
  return boundaries.map((end, i) => joined.slice(i === 0 ? 0 : boundaries[i - 1], end)).filter((chunk) => chunk !== "");
}

// ── marks ─────────────────────────────────────────────────────────────────
/** The marks of this terminal, in the shape of `Mark` in core/src/types.ts (docs/PROOFS.md (b)). */
function marksOf(stream, nonce) {
  const marks = [];
  for (const [, osc, body] of stream.matchAll(/\x1b\](133|7717);([^\x07\x1b]*)(?:\x07|\x1b\\)/g)) {
    if (osc === "133") {
      const parts = body.split(";");
      if (!parts.includes(`szp=${nonce}`)) continue;
      if (parts[0] === "A") marks.push({ type: "prompt-start" });
      else if (parts[0] === "B") marks.push({ type: "prompt-end" });
      else if (parts[0] === "C") marks.push({ type: "output-start" });
      else if (parts[0] === "D") marks.push({ type: "command-end", exitCode: /^-?\d+$/.test(parts[1] ?? "") ? Number(parts[1]) : null });
    } else {
      const [mine, kind, ...rest] = body.split(";");
      if (mine !== nonce) continue;
      const data = rest.join(";");
      if (kind === "W") marks.push({ type: "cwd", path: textOf(data) });
      else if (kind === "E") marks.push({ type: "command-text", text: textOf(data) });
      else if (kind === "F") marks.push({ type: "capability", name: data });
    }
  }
  return marks;
}

// ── one shell ─────────────────────────────────────────────────────────────
function launch(shell, nonce, pipe) {
  if (shell === "powershell") {
    const boot = "Set-PSReadLineOption -HistorySaveStyle SaveNothing -ErrorAction Ignore; . ([scriptblock]::Create([IO.File]::ReadAllText($env:SZP_INTEGRATION)))";
    return { args: ["-NoLogo", "-NoProfile", "-NoExit", "-Command", boot], env: { SZP_NONCE: nonce, SZP_PIPE: pipe, SZP_NO_HISTORY: "1", SZP_INTEGRATION: path.join(integration, "szp.ps1") } };
  }
  if (shell === "cmd") {
    // /d: no AutoRun from the registry (conda installs one).
    const prompt = `$e]133;D;;szp=${nonce}$e\\$e]7717;${nonce};W;$P$e\\$e]133;A;szp=${nonce}$e\\$P$G$e]133;B;szp=${nonce}$e\\`;
    return { args: ["/d"], env: { PROMPT: prompt } };
  }
  return {
    args: ["--init-file", path.join(integration, "szp.bash").replaceAll("\\", "/"), "-i"],
    env: { SZP_NONCE: nonce, SZP_NO_PROFILE: "1", SZP_NO_HISTORY: "1", CHERE_INVOKING: "1", LANG: "C.UTF-8", MSYS2_PATH_TYPE: "inherit" },
  };
}

/** The commands and what they must leave behind, written from the integration protocol. */
const PLANS = {
  powershell: [
    { send: "Write-Output 'été à Noël, ça coûte 5 €'", shows: "ça coûte 5 €", exit: 0 },
    { send: "cmd /c exit 3", exit: 3 },
    { send: "Set-Location 'sous dossier'", exit: 0, cwd: /sous dossier$/ },
    { send: '1..200 | ForEach-Object { "ligne-$_" }', shows: "ligne-200", exit: 0 },
    { send: "1..20 | ForEach-Object { Write-Host -NoNewline \"`rprogression $_/20\"; Start-Sleep -Milliseconds 10 }; Write-Host ''", shows: "20/20", exit: 0 },
    { send: "Clear-Host", exit: 0 },
    { send: "Write-Output 'après effacement'", shows: "après effacement", exit: 0 },
  ],
  cmd: [
    { send: "echo été à Noël, ça coûte 5 €", shows: "ça coûte 5 €" },
    { send: "cmd /c exit 3" },
    { send: 'cd "sous dossier"', cwd: /sous dossier$/ },
    { send: "for /l %i in (1,1,200) do @echo ligne-%i", shows: "ligne-200" },
    { send: 'for /l %i in (1,1,20) do @<nul set /p "=progression %i/20 "', shows: "20/20" },
    { send: "cls" },
    { send: "echo après effacement", shows: "après effacement" },
  ],
  gitbash: [
    { send: "echo 'été à Noël, ça coûte 5 €'", shows: "ça coûte 5 €", exit: 0 },
    { send: "(exit 7)", exit: 7 },
    { send: "cd 'sous dossier'", exit: 0, cwd: /sous dossier$/ },
    { send: 'for i in {1..200}; do echo "ligne-$i"; done', shows: "ligne-200", exit: 0 },
    { send: "for i in {1..20}; do printf '\\rprogression %s/20' \"$i\"; sleep 0.01; done; echo", shows: "20/20", exit: 0 },
    { send: "clear", exit: 0 },
    { send: "echo 'après effacement'", shows: "après effacement", exit: 0 },
  ],
};

async function record(shell) {
  const nonce = randomBytes(12).toString("hex");
  const pipeName = `szp-record-${randomBytes(8).toString("hex")}`;
  const pipe = net.createServer((socket) => socket.end());
  pipe.listen(`\\\\.\\pipe\\${pipeName}`);
  const { args, env } = launch(shell, nonce, pipeName);
  const chunks = [];
  let stream = "";
  const screen = new Terminal({ cols: 100, rows: 30, scrollback: 2000, allowProposedApi: true });
  const term = pty.spawn(SHELLS[shell], args, { name: "xterm-256color", cols: 100, rows: 30, cwd: work, env: environment(env), useConptyDll: true });
  let exitCode = null;
  term.onData((data) => {
    chunks.push(data);
    stream += data;
    screen.write(data);
  });
  // The bundled ConPTY asks the terminal who it is and waits 3 s for the answer (docs/PROOFS.md (a)).
  screen.onData((data) => term.write(data));
  term.onExit((event) => (exitCode = event.exitCode));

  const until = async (label, condition, timeout = 30_000) => {
    const end = Date.now() + timeout;
    while (Date.now() < end) {
      if (condition()) return;
      await new Promise((resolve) => setTimeout(resolve, 15));
    }
    throw new Error(`${shell}: timed out waiting for ${label}; last output: ${JSON.stringify(stream.slice(-600))}`);
  };
  const prompts = () => marksOf(stream, nonce).filter((m) => m.type === "prompt-end").length;
  const steps = [];
  const problems = [];
  try {
    await until("the first prompt", () => prompts() >= 1);
    for (const step of PLANS[shell]) {
      const before = marksOf(stream, nonce).length;
      const count = prompts();
      const from = stream.length;
      term.write(`${step.send}\r`);
      await until(`the prompt after ${step.send}`, () => prompts() > count);
      const marks = marksOf(stream, nonce).slice(before);
      const output = stream.slice(from);
      const end = marks.find((m) => m.type === "command-end");
      const cwd = marks.find((m) => m.type === "cwd")?.path ?? null;
      if (step.shows && !output.includes(step.shows)) problems.push(`${step.send}: output does not contain "${step.shows}"`);
      if (step.exit !== undefined && end?.exitCode !== step.exit) problems.push(`${step.send}: exit code ${end?.exitCode}, expected ${step.exit}`);
      // cmd cannot know an exit code: its end mark must not claim one.
      if (shell === "cmd" && end?.exitCode !== null) problems.push(`${step.send}: cmd reported exit code ${end?.exitCode}`);
      if (step.cwd && !step.cwd.test(cwd ?? "")) problems.push(`${step.send}: folder ${cwd}`);
      const text = marks.find((m) => m.type === "command-text")?.text;
      if (shell !== "cmd" && text?.trim() !== step.send) problems.push(`${step.send}: command text reported as ${JSON.stringify(text)}`);
      steps.push({ command: step.send, exitCode: shell === "cmd" ? null : step.exit });
    }
    term.write("exit\r");
    await until("the end of the shell", () => exitCode !== null);
  } finally {
    if (exitCode === null) term.kill();
    pipe.close();
  }

  writeFileSync(path.join(raw, `${shell}.raw.json`), JSON.stringify({ shell, nonce, chunks }, null, 1));
  const pairs = secrets();
  const clean = scrub(chunks, pairs);
  const recording = {
    shell,
    nonce,
    cols: 100,
    rows: 30,
    chunks: clean.map(b64),
    marks: marksOf(clean.join(""), nonce),
    steps,
  };
  // The same bytes unbroken, which core/tests/stream.test.ts cuts at every position.
  writeFileSync(path.join(out, `${shell}.bin`), Buffer.from(clean.join(""), "utf8"));
  writeFileSync(path.join(out, `${shell}.json`), `${JSON.stringify(recording, null, 1)}\n`);
  return { problems, chunks: clean.length, bytes: Buffer.byteLength(clean.join(""), "utf8"), marks: recording.marks.length };
}

/** Looks for this computer and its user in a written recording, decoded, as a reader would see it. */
function leaks(shell) {
  const file = path.join(out, `${shell}.json`);
  const recording = require(file);
  const stream = recording.chunks.map(unb64).join("");
  const decoded = [...stream.matchAll(BASE64_MARK)].map((m) => unb64(m[2]));
  // Also without escape sequences and line breaks: a long path wraps in the middle of a name.
  const flat = stream.replace(/\x1b\][^\x07\x1b]*(?:\x07|\x1b\\)/g, "").replace(/\x1b\[[0-9;?<>=!]*[ -/]*[@-~]/g, "").replace(/[\r\n]/g, "");
  const unbroken = require("node:fs").readFileSync(path.join(out, `${shell}.bin`), "utf8");
  const everything = [stream, unbroken, flat, ...decoded, JSON.stringify(recording.marks), JSON.stringify(recording.steps)].join("\n").toLowerCase();
  const found = secrets().filter(([from]) => everything.includes(from.toLowerCase())).map(() => "a real name, path or address");
  const addresses = everything.match(/[\w.+-]+@[\w-]+\.[a-z]{2,}/g)?.filter((a) => !a.endsWith("@example.org")) ?? [];
  return [...new Set(found), ...addresses.map(() => "an e-mail address")];
}

const wanted = process.argv.slice(2).length ? process.argv.slice(2) : Object.keys(SHELLS);
let failed = 0;
for (const shell of wanted) {
  if (!SHELLS[shell]) throw new Error(`unknown shell ${shell}`);
  if (!existsSync(SHELLS[shell])) {
    console.log(`${shell}: not installed, skipped`);
    continue;
  }
  try {
    const result = await record(shell);
    const leaked = leaks(shell);
    if (result.problems.length || leaked.length) failed++;
    console.log(`${shell}: ${result.chunks} chunks, ${result.bytes} bytes, ${result.marks} marks, scrub check ${leaked.length ? `FAILED (${leaked.join(", ")})` : "clean"}`);
    for (const problem of result.problems) console.log(`  unexpected: ${problem}`);
  } catch (error) {
    failed++;
    console.log(error.message);
  }
}
process.exit(failed ? 1 : 0);
