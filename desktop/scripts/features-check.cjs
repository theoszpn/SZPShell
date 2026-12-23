// End-to-end check of folders, projects, ports, SSH, serial and system calls:
// `npm run check:features -w desktop`. Loads the built main process as the app does and drives it
// from the page through the real preload. Everything is invented and lives in .tmp/; `ssh` is a
// fake, the serial port is the mock binding, and the only programs ended are ones started here.
const { app, BrowserWindow } = require("electron");
const { execFileSync, spawn } = require("node:child_process");
const fs = require("node:fs");
const path = require("node:path");

const desktop = path.resolve(__dirname, "..");
const repo = path.resolve(desktop, "..");
const base = path.join(repo, ".tmp", "features-check");
fs.mkdirSync(base, { recursive: true });
const work = fs.mkdtempSync(path.join(base, "run-"));
const userData = path.join(work, "userData");
const home = path.join(work, "home é");
const dialogs = path.join(work, "dialogs");
for (const folder of [userData, dialogs, path.join(home, "AppData", "Roaming"), path.join(home, "AppData", "Local")]) fs.mkdirSync(folder, { recursive: true });

// 20 × 50 × 20 folders, plus their parents: more than 20,000 to search.
for (let a = 0; a < 20; a++) for (let b = 0; b < 50; b++) for (let c = 0; c < 20; c++) fs.mkdirSync(path.join(home, "arbre", `groupe-${a}`, `lot-${b}`, `dossier-${a}-${b}-${c}`), { recursive: true });
const project = (name, files) => {
  const folder = path.join(home, "projets", name);
  fs.mkdirSync(folder, { recursive: true });
  for (const [file, text] of Object.entries(files)) {
    fs.mkdirSync(path.dirname(path.join(folder, file)), { recursive: true });
    fs.writeFileSync(path.join(folder, file), text);
  }
  return folder;
};
const site = project("site-vitrine é", { "package.json": JSON.stringify({ scripts: { dev: "vite", test: "vitest" }, devDependencies: { vite: "1" } }), ".git/refs/heads/main": "", ".git/HEAD": "ref: refs/heads/main\n" });
const robot = project("robot", { "requirements.txt": "flask\n", "app.py": "from flask import Flask\napp = Flask(__name__)\n" });

Object.assign(process.env, {
  SZPSHELL_USER_DATA: userData,
  SZPSHELL_HOME: home,
  SZPSHELL_TEST: "1",
  SZPSHELL_TEST_DIALOG: dialogs,
  SZPSHELL_SSH_BIN: path.join(desktop, "tests", "fixtures", "fake-ssh.mjs"),
  SZPSHELL_SERIAL_MOCK: "1",
  HOME: home,
  APPDATA: path.join(home, "AppData", "Roaming"),
  LOCALAPPDATA: path.join(home, "AppData", "Local"),
});

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
let failed = 0;
let passed = 0;
const check = (name, ok, detail = "") => {
  if (ok) passed++;
  else failed++;
  console.log(`${ok ? "PASS" : "FAIL"}  ${name}${detail === "" ? "" : `  (${detail})`}`);
};

require(path.join(desktop, "dist", "main.cjs"));

let page;
/** Calls one function of the preload from the window. */
const api = (group, method, ...args) => page.executeJavaScript(`window.szpshell.${group}.${method}(...${JSON.stringify(args)})`);
async function until(test, timeout = 60_000) {
  const end = Date.now() + timeout;
  while (Date.now() < end) {
    const value = await test();
    if (value) return value;
    await sleep(50);
  }
  return null;
}
const screen = async (id) => ((await api("terminals", "attach", id))?.screen ?? "").replace(/\x1b\[[0-9;?]*[A-Za-z]/g, " ");
const info = async (id) => (await api("terminals", "list")).find((t) => t.id === id);
const shows = (id, text, timeout = 20_000) => until(async () => (await screen(id)).includes(text), timeout);
const stateIs = (id, state, timeout = 30_000) => until(async () => (await info(id))?.state === state, timeout);
const alive = (child) => child.exitCode === null && child.signalCode === null;

async function folders() {
  const t0 = Date.now();
  const ready = await until(async () => (await api("files", "findFolders", "dossier-19-49-19", 5)).length > 0, 180_000);
  const file = path.join(userData, "folder-index.json");
  await until(() => fs.existsSync(file), 30_000);
  const stored = JSON.parse(fs.readFileSync(file, "utf8")).data.folders;
  check("the folder index is built in the background", !!ready && stored.length >= 20_000, `${stored.length} folders, ${Date.now() - t0} ms after the window`);
  const times = [];
  for (const query of ["dossier-7-3", "lot 12", "groupe-3 dossier", "vitrine", "robt", "dosier-19-49-19", "zzzz", "d"]) {
    const start = process.hrtime.bigint();
    const hits = await api("files", "findFolders", query, 20);
    times.push([query, Number(process.hrtime.bigint() - start) / 1e6, hits.length]);
  }
  const worst = Math.max(...times.map((t) => t[1]));
  check("findFolders answers under 100 ms over them", worst < 100, times.map((t) => `${t[0]}: ${t[1].toFixed(1)} ms, ${t[2]}`).join("; "));

  await page.executeJavaScript(`window.szpshell.files.visited(${JSON.stringify(path.join(home, "arbre", "groupe-5"))})`);
  await sleep(200);
  const [first] = await api("files", "findFolders", "groupe-5", 3);
  check("a visited folder comes first", first?.source === "visited", JSON.stringify(first?.source));
  const made = await api("files", "createFolder", home, "nouveau é");
  check("createFolder makes a plain folder only", made === path.join(home, "nouveau é") && fs.existsSync(made) && (await api("files", "createFolder", home, "..\\dehors")) === null && (await api("files", "createFolder", home, "CON")) === null);
  check("git branches and npm scripts", JSON.stringify([await api("files", "gitBranches", site), await api("files", "npmScripts", site)]) === JSON.stringify([["main"], ["dev", "test"]]));
  const saved = await api("files", "saveText", "sortie.cmd", "texte é\n");
  check("saveText never offers a runnable name", saved === true && fs.readFileSync(path.join(dialogs, "sortie.cmd.txt"), "utf8") === "texte é\n");
  const images = await page.executeJavaScript(`(async () => [await window.szpshell.files.saveImage("x.png", new Uint8Array([137,80,78,71,13,10,26,10,0,0]).buffer), await window.szpshell.files.saveImage("x.png", new TextEncoder().encode("not a picture").buffer)])()`);
  check("saveImage keeps pictures only, under its own name", !!images[0]?.startsWith(path.join(userData, "images")) && images[0].endsWith(".png") && images[1] === null, images.map((i) => i && path.basename(i)).join(", "));
  const command = { id: "c1", title: { fr: "Salut", en: "Hello" }, explanation: { fr: "", en: "" }, text: { all: "echo hello" }, tags: [], danger: "normal", source: "user", pinned: false, useCount: 0, lastUsed: null };
  await api("state", "saveCommands", [command]);
  const out = await api("state", "exportCommands");
  const back = await api("state", "importCommands");
  check("commands are exported and imported", out === true && back?.length === 1 && back[0].text.all === "echo hello");
}

async function projects() {
  const added = await api("projects", "add", site);
  check("add detects a node project", added?.packageManager === "npm" && added.types.includes("vite") && added.detected.some((a) => a.command === "npm.cmd run dev"), added?.types.join(","));
  const flask = await api("projects", "add", robot);
  check("add detects a Python project", !!flask?.types.includes("flask"), flask?.detected.map((a) => a.command).join(" | "));
  const chosen = added.detected.map((a) => (a.command === "npm.cmd run dev" ? { ...a, label: "Serveur", confirmed: true } : a));
  await api("projects", "save", { ...added, chosen });
  fs.writeFileSync(path.join(site, "package.json"), JSON.stringify({ scripts: { dev: "vite", test: "vitest", build: "vite build" }, devDependencies: { vite: "1" } }));
  const again = await api("projects", "refresh", added.id);
  const dev = again?.chosen.find((a) => a.command === "npm.cmd run dev");
  check("refresh keeps the user's choices and finds what is new", dev?.label === "Serveur" && dev.confirmed === true && again.chosen.some((a) => a.command === "npm.cmd run build"));
  await api("projects", "remove", flask.id);
  await until(async () => (await api("files", "findFolders", "robot", 5)).length > 0, 30_000);
  const found = await api("projects", "discover");
  check("discover proposes folders with project files, not the added ones", found.some((f) => f.path === robot) && !found.some((f) => f.path === site), found.map((f) => f.name).join(", "));
  check("the list is what was kept", (await api("projects", "list")).length === 1);
}

const SERVER = `const s=require("node:http").createServer((q,r)=>r.end("ok"));s.listen(0,"127.0.0.1",()=>console.log(s.address().port));setTimeout(()=>process.exit(0),120000)`;

async function ports() {
  const node = process.env.PATH.split(";").map((f) => path.join(f, "node.exe")).find((f) => fs.existsSync(f));
  const child = spawn(node, ["-e", SERVER], { stdio: ["ignore", "pipe", "ignore"] });
  const port = await new Promise((resolve) => child.stdout.once("data", (d) => resolve(Number(String(d).trim()))));
  try {
    const t = Date.now();
    const user = await api("projects", "portUser", port);
    check("portUser names the program holding the port", user?.pid === child.pid && user.system === false && /node/i.test(user.name ?? "") && user.startedAt > 0, `${JSON.stringify(user)} in ${Date.now() - t} ms`);
    check("probe answers for a local server only", (await api("projects", "probe", `http://127.0.0.1:${port}/`)) === true && (await api("projects", "probe", "http://127.0.0.1:1/")) === false && (await api("projects", "probe", `http://example.invalid:${port}/`)) === false);
    check("endPortUser refuses a wrong process number", (await api("projects", "endPortUser", port, child.pid + 4)) === false && (await api("projects", "endPortUser", port, process.pid)) === false && alive(child));
    const smb = await api("projects", "portUser", 445);
    if (smb) check("a port of Windows' own is marked as system and left alone", smb.system === true && (await api("projects", "endPortUser", 445, smb.pid)) === false, JSON.stringify(smb));
    const ended = await api("projects", "endPortUser", port, child.pid);
    check("endPortUser ends the program it was asked to", ended === true && !!(await until(() => !alive(child), 10_000)));
  } finally {
    if (alive(child)) child.kill();
  }
}

async function endTree() {
  for (const profile of ["powershell", "gitbash"]) {
    const { id } = await api("terminals", "create", { profileId: profile, cwd: home, cols: 120, rows: 30 });
    await api("terminals", "attach", id);
    await stateIs(id, "prompt");
    const marker = path.join(work, `sleeper-${profile}.pid`).replace(/\\/g, "/");
    await api("terminals", "submit", id, `node -e "require('fs').writeFileSync('${marker}',String(process.pid));setTimeout(()=>{},90000)"`);
    await until(() => fs.existsSync(marker), 20_000);
    const pid = Number(fs.readFileSync(marker, "utf8"));
    const t = Date.now();
    const ended = await api("projects", "endTree", id);
    const back = await stateIs(id, "prompt", 20_000);
    const gone = await until(() => {
      try {
        process.kill(pid, 0);
        return false;
      } catch {
        return true;
      }
    }, 10_000);
    check(`${profile}: endTree ends what runs and leaves the shell`, ended === true && !!back && !!gone, `${Date.now() - t} ms, state ${(await info(id))?.state}`);
    await api("terminals", "close", id, true);
  }
}

async function ssh() {
  const machine = (id, host, integration = false) => ({ id, name: `Pi ${id}`, host, user: "ada", port: 2222, keyFile: null, integration });
  await api("state", "saveSshHosts", [machine("ok", "pi.local"), machine("mark", "pi.lan", true), machine("absent", "absent.local"), machine("refused", "refused.local"), machine("user", "wronguser.local"), machine("key", "changed.local"), machine("wsl", "pi.wsl", true)]);
  const open = async (id) => {
    const terminal = await api("terminals", "create", { profileId: "ssh", sshHostId: id, cols: 120, rows: 30 });
    await api("terminals", "attach", terminal.id);
    return terminal.id;
  };
  let id = await open("ok");
  await shows(id, "ada@pi.local:~ $");
  let text = await screen(id);
  check("ssh is started with an argument array", text.includes('args=["-p","2222","ada@pi.local"]') && text.includes("remote=none"), (await info(id))?.title);
  await page.executeJavaScript(`window.szpshell.terminals.write(${JSON.stringify(id)}, "uname\\r")`);
  check("keys reach the ssh program", !!(await shows(id, "ran:uname")));
  await api("terminals", "close", id, true);
  id = await open("mark");
  await shows(id, "FAKE-SSH remote=");
  text = await screen(id);
  check("with integration, a terminal is asked for and the script is sent", text.includes('"-t"') && text.includes("remote=bash -c 'exec bash --init-file"), JSON.stringify(text.slice(0, 300)));
  await api("terminals", "close", id, true);
  for (const [host, message] of [["absent", "Could not resolve hostname"], ["refused", "Connection refused"], ["user", "Permission denied"], ["key", "REMOTE HOST IDENTIFICATION HAS CHANGED"]]) {
    id = await open(host);
    check(`ssh failure shown: ${host}`, !!(await shows(id, message)) && !!(await stateIs(id, "exited", 10_000)));
    await api("terminals", "close", id, true);
  }
  let refused = false;
  await api("terminals", "create", { profileId: "ssh", sshHostId: "nobody", cols: 80, rows: 24 }).catch(() => (refused = true));
  check("an unknown machine is refused", refused);

  const profiles = await api("terminals", "profiles");
  if (!profiles.some((p) => p.kind === "wsl")) return console.log("SKIP  the integration script in a real bash (no WSL)");
  id = await open("wsl");
  const ready = await stateIs(id, "prompt", 40_000);
  const facts = await info(id);
  check("the sent script marks prompts in a real bash", !!ready && facts.integration === "full", `${facts.state}, ${facts.integration}, folder ${facts.shellCwd}${ready ? "" : " " + JSON.stringify((await screen(id)).slice(-500))}`);
  const result = await api("terminals", "submit", id, "(exit 7)");
  await sleep(300);
  await stateIs(id, "prompt", 10_000);
  const snapshot = await api("terminals", "attach", id);
  check("and exit codes arrive", result.ok && snapshot.blocks.at(-1)?.exitCode === 7, `${result.method}, ${snapshot.blocks.at(-1)?.state}`);
  await api("terminals", "close", id, true);
}

async function serial() {
  const ports = await api("system", "serialPorts");
  check("serial ports are listed with a readable name", ports.some((p) => p.path === "COM99" && p.name.includes("SZP test board")), JSON.stringify(ports));
  const options = { path: "COM99", baudRate: 115200, lineEnding: "lf", timestamps: false, reconnect: true };
  const { id } = await api("terminals", "create", { profileId: "serial", serial: options, cols: 100, rows: 30 });
  await api("terminals", "attach", id);
  check("the port opens", !!(await stateIs(id, "running", 10_000)));
  await page.executeJavaScript(`window.szpshell.terminals.write(${JSON.stringify(id)}, "bonjour é\\n")`);
  check("what is sent comes back unchanged", !!(await shows(id, "bonjour é")));
  check("release lets go of the port", (await api("terminals", "serialRelease", id, true)) === true && !!(await stateIs(id, "starting", 5000)) && !!(await shows(id, "port")));
  check("and takes it back", (await api("terminals", "serialRelease", id, false)) === true && !!(await stateIs(id, "running", 10_000)));
  await page.executeJavaScript(`window.szpshell.terminals.write(${JSON.stringify(id)}, "!unplug\\n")`);
  const lost = await stateIs(id, "starting", 5000);
  const back = await stateIs(id, "running", 15_000);
  check("it reconnects after the board disappears", !!lost && !!back);
  await page.executeJavaScript(`window.szpshell.terminals.write(${JSON.stringify(id)}, "encore\\n")`);
  check("and receives again", !!(await shows(id, "encore")));
  check("close", (await api("terminals", "close", id, false)) === true);
}

async function system() {
  await page.executeJavaScript(`window.szpshell.system.notify("SZPShell", "check", {})`);
  check("a notification call does not throw", true);
  const set = await api("system", "setQuickTerminal", true, "Ctrl+Shift+F9");
  check("the quick terminal shortcut registers or says it is taken", set.ok === true || set.reason === "taken", JSON.stringify(set));
  check("Ctrl+Alt is refused", (await api("system", "setQuickTerminal", true, "Ctrl+Alt+T")).reason === "invalid");
  check("switching it off", (await api("system", "setQuickTerminal", false, "Ctrl+Shift+F9")).ok === true);
}

app.whenReady().then(async () => {
  try {
    const window = await until(() => BrowserWindow.getAllWindows()[0]);
    page = window.webContents;
    await until(() => page.executeJavaScript("!!window.szpshell").catch(() => false));
    const only = (process.env.SZP_ONLY ?? "folders,projects,ports,endTree,ssh,serial,system").split(",");
    for (const [name, run] of Object.entries({ folders, projects, ports, endTree, ssh, serial, system })) if (only.includes(name)) await run();
  } catch (error) {
    check("the check ran to its end", false, String(error?.stack ?? error));
  }
  console.log(`\n${passed} passed, ${failed} failed`);
  for (const t of (await api("terminals", "list").catch(() => [])) ?? []) await api("terminals", "close", t.id, true).catch(() => undefined);
  await sleep(500);
  app.exit(failed ? 1 : 0);
});
