// End-to-end check of the built terminal host, without the interface: `npm run check:host -w desktop`.
// Electron starts dist/host.cjs as the app does, and this script plays the window. Only harmless
// commands, in .tmp/, with a throw-away home so that no history or profile of the user is written.
const { app, utilityProcess, MessageChannelMain } = require("electron");
const fs = require("node:fs");
const path = require("node:path");

const desktop = path.resolve(__dirname, "..");
const repo = path.resolve(desktop, "..");
const work = path.join(repo, ".tmp", "host-check");
const home = path.join(work, "home");
const project = path.join(work, "projet é d'essai");
fs.rmSync(work, { recursive: true, force: true });
for (const folder of [home, path.join(home, "AppData", "Roaming"), path.join(project, "sub"), path.join(project, ".git")]) fs.mkdirSync(folder, { recursive: true });
fs.writeFileSync(path.join(project, ".git", "HEAD"), "ref: refs/heads/essai/branche\n");
app.setPath("userData", path.join(work, "userData"));

const realHistory = path.join(process.env.APPDATA, "Microsoft", "Windows", "PowerShell", "PSReadLine", "ConsoleHost_history.txt");
const historyStamp = () => (fs.existsSync(realHistory) ? `${fs.statSync(realHistory).size}:${fs.statSync(realHistory).mtimeMs}` : "none");

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const results = [];
const check = (name, ok, detail = "") => {
  results.push({ name, ok });
  console.log(`${ok ? "PASS" : "FAIL"}  ${name}${detail ? `  (${detail})` : ""}`);
};

let host;
let port;
let next = 0;
const replies = new Map();
const infos = new Map();
const screens = new Map();
const snapshots = new Map();
const received = new Map();
let acking = true;

const request = (method, ...args) =>
  new Promise((resolve, reject) => {
    const id = ++next;
    replies.set(id, { resolve, reject });
    host.postMessage({ type: "request", id, method, args });
  });
const send = (method, ...args) => host.postMessage({ type: "send", method, args });

function connect() {
  port?.close();
  const channel = new MessageChannelMain();
  host.postMessage({ type: "port" }, [channel.port1]);
  port = channel.port2;
  port.on("message", ({ data: m }) => {
    if (m.type === "info") infos.set(m.info.id, m.info);
    else if (m.type === "snapshot") snapshots.get(m.reqId)?.(m.snapshot);
    else if (m.type === "data") {
      screens.set(m.id, ((screens.get(m.id) ?? "") + m.data).slice(-200_000));
      received.set(m.id, (received.get(m.id) ?? 0) + m.data.length);
      if (acking) send("ack", m.id, m.data.length);
    }
  });
  port.start();
}

async function attach(id) {
  const reqId = `a-${++next}`;
  const answer = new Promise((resolve) => snapshots.set(reqId, resolve));
  await request("attach", id, reqId);
  return answer;
}

async function until(test, timeout = 30000) {
  const end = Date.now() + timeout;
  while (Date.now() < end) {
    const value = await test();
    if (value) return value;
    await sleep(25);
  }
  return null;
}
const state = (id) => infos.get(id)?.state;
const atPrompt = (id, timeout) => until(() => state(id) === "prompt", timeout);

/** Submits, waits for the next prompt, returns the snapshot. */
async function run(id, text, timeout = 30000) {
  const before = (await attach(id)).blocks.length;
  const result = await request("submit", id, text);
  if (!result.ok) return { result, block: undefined, screen: "" };
  await sleep(50);
  await atPrompt(id, timeout);
  await sleep(120);
  const snapshot = await attach(id);
  return { result, block: snapshot.blocks.length > before ? snapshot.blocks.at(-1) : undefined, screen: snapshot.screen, snapshot };
}

const AZERTY = "@#{}[]|~€éèàùçâêîôûäëïöü";
const SHELLS = {
  powershell: {
    echo: `Write-Output '${AZERTY} "dq" ''sq'''`,
    multi: '$a = 20\n$b = 22\n"sum=$($a + $b)"',
    fail: "cmd /c exit 3",
    failed: ["failed", 3],
    okState: "ok",
    cd: "Set-Location -LiteralPath '.\\sub'",
    big: "$l = 'x' * 200; 1..25000 | ForEach-Object { $l }",
    endless: "while ($true) { 'y' * 200 }",
    ask: "$n = Read-Host 'name'; \"got=$n\"",
    typed: "Write-Output typed-ok",
  },
  cmd: {
    echo: "echo éèàùçâêîôûäëïöü @#{}[]~€",
    multi: "set A=42\necho sum=%A%",
    fail: "cmd /c exit 3",
    failed: ["unknown", null],
    okState: "unknown",
    cd: "cd sub",
    big: "for /L %i in (1,1,3000) do @echo xxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxx",
    endless: "for /L %i in (1,0,2) do @echo yyyyyyyyyyyyyyyyyyyyyyyyyyyyyyyyyyyyyyyyyyyyyyyyyyyyyyyyyyyyyyyyyyyyyyyy",
    ask: 'set /p N=name: ',
    typed: "echo typed-ok",
  },
  gitbash: {
    echo: `echo '${AZERTY} "dq"'`,
    multi: "a=20\nb=22\necho sum=$((a+b))",
    fail: "(exit 3)",
    failed: ["failed", 3],
    okState: "ok",
    cd: "cd sub",
    big: "yes xxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxx | head -n 50000",
    endless: "yes yyyyyyyyyyyyyyyyyyyyyyyyyyyyyyyyyyyyyyyyyyyyyyyyyyyyyyyyyyyyyyyyyyyyyyyy",
    ask: 'read -p "name: " n; echo "got=$n"',
    typed: "echo typed-ok",
  },
};

/** Several lines from the box: each runs once, in order, in one block that keeps the whole text. */
async function severalLines(id, profile, s) {
  // cmd has no multi-line input: it gets one line per prompt, and one block for each.
  const whole = profile !== "cmd";
  const words = ["several-one", "several-two", "several-three"];
  const echo = profile === "powershell" ? "Write-Output" : "echo";
  for (const [label, text, expected] of [
    ["several lines", s.multi, ["sum=42"]],
    ["three lines run once each", words.map((w) => `${echo} ${w}`).join("\n"), words],
  ]) {
    const before = (await attach(id)).blocks.length;
    const result = await request("submit", id, text);
    // A shell that takes the lines one by one shows a prompt between them: wait for the last one.
    await until(() => (screens.get(id) ?? "").includes(expected.at(-1)), 15000);
    await sleep(500);
    await atPrompt(id);
    await sleep(200);
    const snap = await attach(id);
    // Colours are removed without breaking the line: PSReadLine colours the words of the echoed command.
    const plain = snap.screen.replace(/\x1b\[[0-9;]*m/g, "").replace(/\x1b\[[0-9;?]*[A-Za-z]/g, "\n").split(/\r?\n/).map((l) => l.trimEnd());
    const got = plain.filter((line) => expected.includes(line));
    check(`${profile}: ${label}`, result.ok && got.join() === expected.join(), got.join(" "));
    const added = snap.blocks.slice(before);
    if (whole) check(`${profile}: ${label}, one block with the submitted text`, added.length === 1 && added[0].command === text && added[0].state === s.okState, `${added.length} new, ${JSON.stringify(added.map((b) => b.command))}`);
  }
}

async function scenario(profile) {
  const s = SHELLS[profile.startsWith("wsl:") ? "gitbash" : profile];
  const t0 = Date.now();
  const { id } = await request("create", { profileId: profile, cwd: project, cols: 120, rows: 30 });
  await attach(id);
  const ready = await atPrompt(id, 30000);
  check(`${profile}: reaches its prompt`, !!ready, `${Date.now() - t0} ms, integration ${infos.get(id)?.integration}`);
  if (!ready) {
    console.log(JSON.stringify((await attach(id)).screen.slice(-600)));
    return;
  }
  await sleep(200);
  check(`${profile}: folder and branch`, infos.get(id).cwd?.toLowerCase() === project.toLowerCase() && infos.get(id).gitBranch === "essai/branche", `${infos.get(id).cwd} @ ${infos.get(id).gitBranch}`);

  let r = await run(id, s.echo);
  const text = s.echo.slice(s.echo.indexOf("é"), s.echo.indexOf("é") + 8);
  check(`${profile}: box text runs exactly`, r.result.ok && r.block?.command === s.echo && r.screen.includes(text), `${r.result.method ?? r.result.reason}; block ${JSON.stringify(r.block?.command)}`);
  check(`${profile}: state of a good command`, r.block?.state === s.okState, r.block?.state);
  check(`${profile}: block lines`, !!r.block && r.block.outputLine > r.block.line && r.block.endLine >= r.block.outputLine, `line ${r.block?.line}, output ${r.block?.outputLine}, end ${r.block?.endLine}`);

  if (profile === "powershell") {
    // The line PSReadLine draws for the box text keeps characters outside the console code page,
    // and the user's encodings are what they were before.
    const encodings = '"enc=$([Console]::OutputEncoding.CodePage),$($OutputEncoding.CodePage)"';
    const read = (screen) => [...screen.matchAll(/enc=(\d+,\d+)/g)].map((m) => m[1]);
    send("write", id, `${encodings}\r`);
    await sleep(100);
    await atPrompt(id);
    await sleep(150);
    const before = read((await attach(id)).screen).at(-1);
    const wide = await run(id, "Write-Output 'fin € œ Ω é'");
    check(`${profile}: the echoed command keeps characters outside the code page`, wide.screen.includes("'fin € œ Ω é'"), wide.screen.match(/'fin [^']*'/g)?.join(" "));
    const after = read((await run(id, encodings)).screen).at(-1);
    check(`${profile}: the user's console encodings are unchanged`, !!before && after === before, `${before} then ${after}`);
  }

  await severalLines(id, profile, s);

  r = await run(id, s.fail);
  check(`${profile}: exit code`, r.block?.state === s.failed[0] && r.block?.exitCode === s.failed[1], `${r.block?.state} ${r.block?.exitCode}`);

  r = await run(id, s.cd);
  check(`${profile}: folder change`, infos.get(id).cwd?.toLowerCase() === path.join(project, "sub").toLowerCase(), infos.get(id).cwd);

  // Typed directly, as in plain mode.
  send("write", id, `${s.typed}\r`);
  await sleep(100);
  await atPrompt(id);
  await sleep(150);
  let snap = await attach(id);
  check(`${profile}: typed command`, snap.screen.includes("typed-ok") && snap.blocks.at(-1)?.command === s.typed, JSON.stringify(snap.blocks.at(-1)?.command));

  // Direct keys, then a box submit: the typed rest must not join the box text.
  send("write", id, "zzz");
  await sleep(200);
  r = await run(id, s.typed);
  check(`${profile}: box text is not mixed with typed keys`, r.block?.command === s.typed && !/zzzecho|zzzWrite/.test(r.screen), JSON.stringify(r.block?.command));

  // Paste inserts without running.
  const count = (await attach(id)).blocks.length;
  send("paste", id, "echo pasted-one");
  await sleep(700);
  snap = await attach(id);
  check(`${profile}: paste inserts without running`, snap.blocks.length === count && state(id) === "prompt" && snap.screen.includes("pasted-one"), state(id));
  send("write", id, s === SHELLS.gitbash ? "\x15" : "\x1b");
  await sleep(200);

  // A program that asks a question gets the keys.
  await request("submit", id, s.ask);
  await sleep(1200);
  const asking = state(id);
  const refused = await request("submit", id, "echo never");
  send("write", id, "Zoe\r");
  await atPrompt(id);
  await sleep(150);
  snap = await attach(id);
  check(`${profile}: question answered by direct keys, box refused meanwhile`, asking === "running" && refused.ok === false && (profile === "cmd" || snap.screen.includes("got=Zoe")), `${asking}, ${refused.reason}`);

  // Large output, drawn and acknowledged.
  received.set(id, 0);
  let t = Date.now();
  r = await run(id, s.big, 120000);
  check(`${profile}: large output arrives`, r.result.ok && received.get(id) > 250_000, `${(received.get(id) / 1e6).toFixed(1)} MB in ${Date.now() - t} ms`);

  // A window that stops drawing: the program is paused, then Ctrl+C still works.
  acking = false;
  received.set(id, 0);
  await request("submit", id, s.endless);
  await sleep(2500);
  const first = received.get(id);
  await sleep(1500);
  const second = received.get(id);
  check(`${profile}: flow control pauses the program`, second - first < 100_000 && second > 100_000 && second < 3_000_000, `${first} then ${second} characters`);
  const busy = await request("close", id, false);
  check(`${profile}: a running command is not closed without force`, busy === false);
  t = Date.now();
  send("write", id, "\x03");
  acking = true;
  send("ack", id, second);
  const back = await atPrompt(id, 20000);
  check(`${profile}: Ctrl+C during heavy output`, !!back, `${Date.now() - t} ms to prompt`);

  // The same with a window that keeps drawing.
  await sleep(300);
  await request("submit", id, s.endless);
  await sleep(2000);
  t = Date.now();
  send("write", id, "\x03");
  const stopped = await atPrompt(id, 20000);
  await sleep(150);
  const last = (await attach(id)).blocks.at(-1);
  check(`${profile}: Ctrl+C while drawing`, !!stopped, `${Date.now() - t} ms, block ${last?.state} ${last?.exitCode}`);

  // A window reload in the middle of a command.
  await request("submit", id, s === SHELLS.gitbash ? "echo before-reload; sleep 3; echo after-reload" : profile === "cmd" ? "echo before-reload & ping -n 4 127.0.0.1 >nul & echo after-reload" : "'before-reload'; Start-Sleep 3; 'after-reload'");
  await sleep(1000);
  screens.set(id, "");
  connect();
  const reloaded = await attach(id);
  check(`${profile}: reload keeps a running command`, reloaded.info.state === "running" && reloaded.screen.includes("before-reload"), reloaded.info.state);
  await atPrompt(id, 15000);
  await sleep(200);
  check(`${profile}: output after the reload arrives`, (screens.get(id) ?? "").includes("after-reload"));

  send("resize", id, 90, 25);
  send("write", id, profile === "powershell" ? "Clear-Host\r" : profile === "cmd" ? "cls\r" : "clear\r");
  await sleep(1500);
  snap = await attach(id);
  check(`${profile}: resize and clear keep it at its prompt`, snap.info.state === "prompt" && snap.info.cols === 90 && !snap.screen.includes("after-reload"), `${snap.info.state}, ${snap.blocks.length} blocks left ${JSON.stringify(snap.blocks.map((b) => b.command.slice(0, 30)))}${snap.screen.includes("after-reload") ? " screen " + JSON.stringify(snap.screen.slice(-600)) : ""}`);

  send("write", id, "exit\r");
  const gone = await until(() => state(id) === "exited", 10000);
  check(`${profile}: exit`, !!gone, `code ${infos.get(id).exitCode}`);
  check(`${profile}: close`, (await request("close", id, false)) === true);
}

/** Opens a shell, waits for its prompt and attaches. */
async function open(profileId, cwd = project) {
  const { id } = await request("create", { profileId, cwd, cols: 120, rows: 30 });
  await attach(id);
  const ready = await atPrompt(id, 30000);
  if (!ready) check(`${profileId}: reaches its prompt`, false);
  await sleep(300);
  return id;
}
const shut = (id) => request("close", id, true);

// ── Faults found on the packaged app ────────────────────────────────────────

/** a. Ctrl+C the moment the command starts. */
async function interruptAtStart(profile) {
  const id = await open(profile);
  const seen = [];
  for (let i = 0; i < 6; i++) {
    const before = (await attach(id)).blocks.length;
    const result = await request("submit", id, profile === "powershell" ? "ping -n 15 127.0.0.1" : "echo at-work-now; sleep 15");
    // Every other time a few milliseconds later, as a fast hand would.
    if (i % 2) await sleep(5 * i);
    send("write", id, "\x03");
    await sleep(50);
    const back = result.ok && (await atPrompt(id, 8000));
    await sleep(150);
    const snap = await attach(id);
    const block = snap.blocks.length > before ? snap.blocks.at(-1) : undefined;
    seen.push(back ? (block?.state ?? "no block") : "stuck");
    if (!back) {
      send("write", id, "\x03");
      await atPrompt(id, 20000);
    }
  }
  check(`${profile}: Ctrl+C as the command starts stops it`, seen.every((s) => s === "stopped"), seen.join(", "));
  await shut(id);
}

/** b. A prompt replaced by the user in the session. */
async function replacedPrompt() {
  const works = async (id, name, command, failing) => {
    const back = await until(() => state(id) === "prompt", 8000);
    const bad = back ? await run(id, failing, 8000) : null;
    const good = back ? await run(id, command, 8000) : null;
    check(name, !!back && bad?.block?.exitCode === 7 && good?.block?.state === "ok" && good?.block?.command === command, `${state(id)}, ${bad?.block?.state} ${bad?.block?.exitCode}, ${good?.block?.state}`);
  };
  let id = await open("powershell");
  await request("submit", id, 'function prompt { "CUSTOM> " }');
  await sleep(300);
  await works(id, "powershell: a prompt replaced outright keeps blocks and the box", "Write-Output still-here", "cmd /c exit 7");
  await request("submit", id, 'function prompt { "SECOND> " }');
  await sleep(300);
  await works(id, "powershell: replaced a second time", "Write-Output still-here", "cmd /c exit 7");
  await request("submit", id, '$function:old = $function:prompt; function global:prompt { "(base) " + (& $function:old) }');
  await sleep(300);
  await works(id, "powershell: then wrapped as conda does", "Write-Output still-here", "cmd /c exit 7");
  check("powershell: the wrapped prompt is shown once", /\(base\) SECOND> /.test((await attach(id)).screen) && !/\(base\) \(base\)/.test((await attach(id)).screen));
  await shut(id);

  for (const [name, define] of [
    ["PS1 replaced", "PS1='CUSTOM> '"],
    ["PROMPT_COMMAND replaced", "PROMPT_COMMAND='true'"],
    ["both replaced", "PROMPT_COMMAND='true'; PS1='CUSTOM> '"],
  ]) {
    id = await open("gitbash");
    await request("submit", id, define);
    await sleep(500);
    await works(id, `gitbash: ${name} keeps blocks and the box`, "echo still-here", "(exit 7)");
    await shut(id);
  }

  // Nothing of the marks is left: the terminal goes plain instead of staying "running".
  id = await open("gitbash");
  await request("submit", id, "unset PROMPT_COMMAND; PS1='x> '");
  await sleep(800);
  send("write", id, "echo plain-one\r");
  const plain = await until(() => infos.get(id)?.integration === "none", 5000);
  send("write", id, "echo plain-two\r");
  await sleep(800);
  const screen = (await attach(id)).screen;
  check("gitbash: without any prompt mark the terminal goes plain and keys work", !!plain && state(id) === "running" && /\nplain-two/.test(screen), `${state(id)}, ${infos.get(id)?.integration}`);
  await shut(id);
}

/** c. Folder changes in cmd. */
async function cmdFolders() {
  const spaced = path.join(project, "sous dossier é");
  fs.mkdirSync(spaced, { recursive: true });
  const id = await open("cmd");
  const system = process.env.SystemRoot ?? "C:\\Windows";
  for (const [command, expected] of [
    ['cd "sous dossier é"', spaced],
    [`cd /d ${system}`, system],
    [`pushd "${spaced}"`, spaced],
    ["popd", system],
    [`cd /d "${project}"`, project],
  ]) {
    await run(id, command);
    const now = infos.get(id).cwd ?? "";
    check(`cmd: ${command.slice(0, 40)} updates the folder`, now.toLowerCase() === expected.toLowerCase(), now);
  }
  await shut(id);
}

/** d. Resizes during output lose nothing on the way to the window. */
async function resizeDuringOutput(profile) {
  const id = await open(profile);
  let all = "";
  const channel = port;
  const collect = ({ data: m }) => {
    if (m.type === "data" && m.id === id) all += m.data;
  };
  channel.on("message", collect);
  const command =
    profile === "powershell" ? "1..400 | ForEach-Object { \"tick-$_-of-400\"; Start-Sleep -Milliseconds 5 }" : "for i in $(seq 1 400); do echo tick-$i-of-400; sleep 0.005; done";
  await request("submit", id, command);
  for (let i = 0; i < 20; i++) {
    await until(() => all.includes(`tick-${10 + i * 18}-of-400`), 8000);
    send("resize", id, [90, 130, 100, 140][i % 4], [25, 35, 20, 30][i % 4]);
  }
  await atPrompt(id, 30000);
  await sleep(500);
  channel.off("message", collect);
  const plain = all.replace(/\x1b\][^\x07\x1b]*(\x07|\x1b\\)/g, "").replace(/\x1b\[[0-9;?]*[A-Za-z]/g, "\n");
  const got = [...plain.matchAll(/tick-(\d+)-of-400(?!\d)/g)].map((m) => Number(m[1]));
  const missing = Array.from({ length: 400 }, (_, i) => i + 1).filter((n) => !got.includes(n));
  const ordered = [...new Set(got)].every((n, i, a) => i === 0 || n > a[i - 1]);
  check(`${profile}: 400 lines through 20 resizes all reach the window, in order`, missing.length === 0 && ordered, `${missing.length} missing ${missing.slice(0, 8)}${ordered ? "" : ", out of order"}`);
  const screen = (await attach(id)).screen.replace(/\x1b\[[0-9;?]*[A-Za-z]/g, "\n");
  const kept = new Set([...screen.matchAll(/tick-(\d+)-of-400(?!\d)/g)].map((m) => Number(m[1])));
  check(`${profile}: and are all in the host's own screen`, kept.size === 400, `${kept.size} of 400`);
  await shut(id);
}

/** d. A native program under the shell goes on printing after a burst of resizes, with no key pressed. */
async function outputAfterResizes() {
  const tick = path.join(repo, "e2e", "fixtures", "programs", "tick.mjs").replace(/\\/g, "/");
  const stalled = [];
  for (let run = 0; run < 10; run++) {
    const id = await open("gitbash");
    let all = "";
    const collect = ({ data: m }) => {
      if (m.type === "data" && m.id === id) all += m.data;
    };
    const channel = port;
    channel.on("message", collect);
    await request("submit", id, `node "${tick}" 40 100`);
    let from = [120, 30];
    for (const [i, size] of [[100, 24], [140, 40], [110, 28], [130, 34]].entries()) {
      await until(() => all.includes(`tick-${3 + i * 7}-of-40`), 3000);
      // As a window being dragged does.
      for (let b = 1; b <= 6; b++) {
        send("resize", id, Math.round(from[0] + ((size[0] - from[0]) * b) / 6), Math.round(from[1] + ((size[1] - from[1]) * b) / 6));
        await sleep(5);
      }
      from = size;
    }
    if (!(await until(() => all.includes("tick-40-of-40"), 9000))) stalled.push(`run ${run}: ${[...all.matchAll(/tick-(\d+)-of/g)].at(-1)?.[1]}`);
    channel.off("message", collect);
    await shut(id);
  }
  check("gitbash: output goes on after bursts of resizes, 10 runs, no key pressed", stalled.length === 0, stalled.join("; "));
}

/** e. No key is lost, after a resize least of all. */
async function keysAfterResize(profile) {
  const id = await open(profile);
  const lost = [];
  const submitted = async (before, line, label) => {
    // Held input reaches the shell a moment later: wait for the command itself, not for a state.
    let snap = await attach(id);
    await until(async () => {
      snap = await attach(id);
      return snap.blocks.length > before && snap.blocks.at(-1).state !== "running";
    }, 6000);
    await atPrompt(id, 8000);
    const block = snap.blocks.length > before ? snap.blocks.at(-1) : undefined;
    if (block?.command !== line) {
      lost.push(`${label}: ${JSON.stringify(block?.command)}`);
      if (process.env.SZP_DEBUG) console.log("DEBUG", label, state(id), JSON.stringify((snap.screen).slice(-260)));
    }
    if (!(state(id) === "prompt")) send("write", id, "\x03");
  };
  for (let i = 0; i < 30; i++) {
    // As a switch between improved and plain mode does: the mode, and a new size.
    if (i % 3 === 2) send("setMode", id, i % 2 ? "plain" : "improved");
    send("resize", id, i % 2 ? 120 : 100, i % 2 ? 30 : 26);
    await sleep(i % 4 < 2 ? 0 : 200);
    const before = (await attach(id)).blocks.length;
    const line = `echo key-kept-${i}`;
    // In one piece, or key by key.
    if (i % 3) send("write", id, `${line}\r`);
    else for (const c of `${line}\r`) {
      send("write", id, c);
      await sleep(10);
    }
    await submitted(before, line, i);
  }
  check(`${profile}: 30 resizes, then keys typed at once: all arrive`, lost.length === 0, `${lost.length} lost; ${lost.slice(0, 4).join("; ")}`);
  // Resized while a command ran, typed at the next prompt.
  lost.length = 0;
  for (let i = 0; i < 8; i++) {
    await request("submit", id, profile === "gitbash" ? "sleep 1" : "Start-Sleep 1");
    await sleep(300);
    send("resize", id, i % 2 ? 115 : 105, 27);
    await atPrompt(id, 8000);
    await sleep(150);
    const before = (await attach(id)).blocks.length;
    const line = `echo after-command-${i}`;
    send("write", id, `${line}\r`);
    await submitted(before, line, i);
  }
  check(`${profile}: resized during a command, typed at the next prompt: all arrive`, lost.length === 0, lost.slice(0, 4).join("; "));
  // The box text after a resize.
  const boxed = [];
  for (let i = 0; i < 8; i++) {
    send("resize", id, i % 2 ? 110 : 95, 28);
    await sleep(200);
    const r = await run(id, `echo box-after-resize-${i}`, 8000);
    if (r.block?.command !== `echo box-after-resize-${i}` || r.block?.exitCode !== 0) boxed.push(`${i}: ${r.block?.state} ${r.block?.exitCode}`);
  }
  check(`${profile}: box text right after a resize runs exactly`, boxed.length === 0, boxed.join("; "));
  await shut(id);
}

/** e. 200 characters typed just as the prompt appears. */
async function typingAtStart(profile) {
  const lost = [];
  for (let run = 0; run < 4; run++) {
    const { id } = await request("create", { profileId: profile, cwd: project, cols: 250, rows: 30, mode: "plain" });
    await attach(id);
    await atPrompt(id, 30000);
    // What a window does when the pane takes its real size.
    send("resize", id, 240, 28);
    const typed = "abcdefghij".repeat(20);
    for (const c of typed) {
      send("write", id, c);
      await sleep(20);
    }
    await sleep(1500);
    const screen = (await attach(id)).screen.replace(/\x1b\[[0-9;?]*[A-Za-z]|\r|\n/g, "");
    if (!screen.includes(`$ ${typed}`)) lost.push(`run ${run}: ${JSON.stringify((/\$ ([a-j]*)/.exec(screen)?.[1] ?? "").slice(0, 12))}`);
    await shut(id);
  }
  check(`${profile}: 200 characters typed at the first prompt are all echoed`, lost.length === 0, lost.join("; "));
}

/** Review: a line recalled while a command ran must not join the box text. */
async function recalledLine() {
  for (const [profile, wait] of [["gitbash", "sleep 2"], ["cmd", "ping -n 3 127.0.0.1 >nul"], ["powershell", "ping -n 3 127.0.0.1"]]) {
    const id = await open(profile);
    await run(id, "echo recalled-one");
    await request("submit", id, wait);
    await sleep(700);
    send("write", id, "\x1b[A");
    await atPrompt(id, 15000);
    await sleep(300);
    const r = await run(id, "echo szp-exact");
    const out = r.screen.replace(/\x1b\[[0-9;?]*[A-Za-z]/g, "\n");
    check(`${profile}: Up pressed during a command does not change what the box runs`, r.block?.command === "echo szp-exact" && /(^|\n)szp-exact\r?(\n|$)/.test(out), `${JSON.stringify(r.block?.command)} ${r.block?.state}`);
    await shut(id);
  }
}

/** Review: a command bash keeps out of its history is not given the previous one's text. */
async function unrecorded() {
  const id = await open("gitbash");
  await run(id, "HISTCONTROL=ignoreboth");
  await run(id, "echo recorded-one");
  const typed = async (line) => {
    const before = (await attach(id)).blocks.length;
    send("write", id, `${line}\r`);
    await sleep(200);
    await atPrompt(id, 8000);
    await sleep(150);
    const snap = await attach(id);
    return snap.blocks.length > before ? snap.blocks.at(-1) : undefined;
  };
  const hidden = await typed(" echo not-recorded");
  check("gitbash: a command left out of history is named from the screen", hidden?.command === "echo not-recorded" && hidden?.state === "ok", `${JSON.stringify(hidden?.command)} ${hidden?.state}`);
  const next = await typed("echo recorded-two");
  check("gitbash: the next one is recorded as usual", next?.command === "echo recorded-two", JSON.stringify(next?.command));
  await shut(id);
}

/**
 * Right after a resize, while Git Bash input is held: a box submit, and a key typed just before or
 * just after it. The key never gets into the command, and never ahead of it.
 */
async function orderAfterResize() {
  const id = await open("gitbash");
  const wrong = [];
  const lines = async () => (await attach(id)).screen.replace(/\x1b\[[0-9;?]*[A-Za-z]|\x1b\][^\x07]*\x07/g, "\n").split(/\r?\n/).filter((l) => l === "szp-order").length;
  for (let i = 0; i < 20; i++) {
    await run(id, "clear");
    const before = (await attach(id)).blocks.length;
    send("resize", id, i % 2 ? 120 : 100, i % 2 ? 30 : 26);
    await sleep((i % 5) * 10);
    // Before: the box clears it away. After: it is typed ahead of the next prompt.
    const early = i % 4 < 2;
    if (early) send("write", id, "q");
    const submitted = request("submit", id, "echo szp-order");
    if (!early) send("write", id, "q");
    const result = await submitted;
    let snap = await attach(id);
    await until(async () => {
      snap = await attach(id);
      return snap.blocks.length > before && snap.blocks.at(-1).state !== "running";
    }, 6000);
    await atPrompt(id, 8000);
    await sleep(150);
    const block = snap.blocks.length > before ? snap.blocks.at(-1) : undefined;
    const count = await lines();
    if (!result.ok || block?.command !== "echo szp-order" || block?.exitCode !== 0 || count !== 1) wrong.push(`${i}: ${result.reason ?? ""} ${JSON.stringify(block?.command)} ${block?.exitCode}, ${count} output lines`);
    send("write", id, "\x03");
    await sleep(200);
    await atPrompt(id, 8000);
  }
  check("gitbash: submit and a key right after a resize stay in order, 20 runs", wrong.length === 0, wrong.slice(0, 4).join("; "));
  await shut(id);
}

const FAULTS = {
  g: orderAfterResize,
  f: async () => {
    await recalledLine();
    await unrecorded();
  },
  a: async () => {
    await interruptAtStart("powershell");
    await interruptAtStart("gitbash");
  },
  b: replacedPrompt,
  c: cmdFolders,
  d: async () => {
    await resizeDuringOutput("powershell");
    await resizeDuringOutput("gitbash");
    await outputAfterResizes();
  },
  e: async () => {
    await keysAfterResize("gitbash");
    await keysAfterResize("powershell");
    await typingAtStart("gitbash");
  },
};

app.whenReady().then(async () => {
  const before = historyStamp();
  host = utilityProcess.fork(path.join(desktop, "dist", "host.cjs"), [], {
    stdio: "inherit",
    env: { ...process.env, SZPSHELL_TEST: "1", HOME: home, APPDATA: path.join(home, "AppData", "Roaming"), HISTFILE: path.join(home, ".bash_history") },
  });
  host.on("message", (m) => {
    const pending = replies.get(m.id);
    replies.delete(m.id);
    if (m.ok) pending?.resolve(m.value);
    else pending?.reject(new Error(m.error));
  });
  host.on("exit", (code) => console.log(`host exited ${code}`));
  host.postMessage({
    type: "config",
    config: {
      nativeDir: repo,
      integrationDir: path.join(desktop, "integration"),
      home: project,
      startFolder: null,
      scrollback: 10000,
      defaultMode: "improved",
      notifications: true,
      foreground: "#e5e5e7",
      background: "#0c0c0d",
    },
  });
  connect();
  try {
    const profiles = await request("profiles");
    console.log("profiles:", profiles.map((p) => p.id).join(", "));
    const wsl = profiles.find((p) => p.kind === "wsl");
    const only = (process.env.SZP_ONLY ?? ["powershell", "cmd", "gitbash", ...(wsl ? [wsl.id] : [])].join(",")).split(",");
    for (const profile of only.filter(Boolean)) {
      if (!profiles.some((p) => p.id === profile)) check(`${profile}: available`, false);
      else await scenario(profile);
    }
    const faults = (process.env.SZP_CASES ?? "a,b,c,d,e,f,g").split(",");
    for (const name of faults.filter((n) => FAULTS[n])) await FAULTS[name]();
    check("the user's PowerShell history file is unchanged", historyStamp() === before);
    console.log(`memory of the host: ${JSON.stringify(app.getAppMetrics().filter((m) => m.type === "Utility").map((m) => [m.name, Math.round(m.memory.peakWorkingSetSize / 1024)]))} MB peak`);
  } catch (error) {
    check("the check ran to its end", false, String(error?.stack ?? error));
  }
  send("shutdown");
  await sleep(1500);
  const failed = results.filter((r) => !r.ok).length;
  console.log(`\n${results.length - failed} passed, ${failed} failed`);
  app.exit(failed ? 1 : 0);
});
