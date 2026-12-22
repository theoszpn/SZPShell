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

  r = await run(id, s.multi);
  await atPrompt(id);
  await sleep(500);
  const after = await attach(id);
  check(`${profile}: several lines`, after.screen.includes("sum=42"), `blocks now ${after.blocks.length}, last ${JSON.stringify(after.blocks.at(-1)?.command)}`);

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
    for (const profile of only) {
      if (!profiles.some((p) => p.id === profile)) check(`${profile}: available`, false);
      else await scenario(profile);
    }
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
