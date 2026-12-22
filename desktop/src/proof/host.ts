// S0 proof runner. Runs inside an Electron utilityProcess of the packaged app (or under
// plain node while iterating). It starts real shells through node-pty, feeds a headless
// xterm, and writes what it observed as JSON. It only runs harmless commands.
import { createRequire } from "node:module";
import crypto from "node:crypto";
import fs from "node:fs";
import net from "node:net";
import os from "node:os";
import path from "node:path";
import { Terminal } from "@xterm/headless";
import type * as PtyModule from "node-pty";

const nativeDir = process.env.SZP_NATIVE_DIR ?? "";
const integrationDir = process.env.SZP_INTEGRATION_DIR ?? "";
const outFile = process.env.SZP_PROOF_OUT ?? "";
const only = (process.env.SZP_PROOF_ONLY ?? "").split(",").filter(Boolean);
const req = createRequire(path.join(nativeDir, "index.js"));

const ESC = "\x1b";
const BEL = "\x07";
const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

interface Mark {
  kind: string;
  data: string;
  at: number;
  t: number;
}

function cleanEnv(extra: Record<string, string>): Record<string, string> {
  const env: Record<string, string> = {};
  for (const [k, v] of Object.entries(process.env)) {
    if (v === undefined) continue;
    if (/^(ELECTRON_|CLAUDE_CODE_|CLAUDECODE$|SZP_|NODE_OPTIONS$|ORIGINAL_XDG_|CHROME_)/i.test(k)) continue;
    env[k] = v;
  }
  return { ...env, ...extra };
}

function strip(s: string): string {
  return s
    .replace(/\x1b\][^\x07\x1b]*(\x07|\x1b\\)/g, "")
    .replace(/\x1b\[[0-9;?<>=!]*[ -/]*[@-~]/g, "")
    .replace(/\x1b[=>]/g, "");
}

class T {
  raw = "";
  marks: Mark[] = [];
  nonce = crypto.randomBytes(12).toString("hex");
  pipeName = `szp-${crypto.randomBytes(12).toString("hex")}`;
  x: Terminal;
  p: PtyModule.IPty;
  started = Date.now();
  exited: number | null = null;
  private pending: string[] = [];
  private server: net.Server;
  private scan = 0;

  constructor(
    public name: string,
    file: string,
    args: string[],
    env: Record<string, string>,
    opts: { useConptyDll: boolean; cwd?: string; cols?: number; rows?: number },
  ) {
    const pty = req("node-pty") as typeof PtyModule;
    const cols = opts.cols ?? 120;
    const rows = opts.rows ?? 30;
    this.x = new Terminal({ cols, rows, scrollback: 10000, allowProposedApi: true });
    this.server = net.createServer((sock) => {
      const text = this.pending.shift() ?? "";
      sock.end(Buffer.from(text, "utf8"));
    });
    this.server.listen(`\\\\.\\pipe\\${this.pipeName}`);
    this.p = pty.spawn(file, args, {
      name: "xterm-256color",
      cols,
      rows,
      cwd: opts.cwd ?? os.homedir(),
      env: cleanEnv({ ...env, SZP_NONCE: this.nonce, SZP_PIPE: this.pipeName }),
      useConptyDll: opts.useConptyDll,
    } as PtyModule.IWindowsPtyForkOptions);
    this.p.onData((d) => {
      this.raw += d;
      this.x.write(d);
      this.parse();
    });
    // The bundled ConPTY asks the terminal who it is (ESC [ c) and waits up to 3 s for the
    // answer before the shell may start: the headless terminal must reply.
    this.x.onData((d) => this.p.write(d));
    this.p.onExit((e) => {
      this.exited = e.exitCode;
    });
  }

  private parse(): void {
    const re = /\x1b\](133|7717);([^\x07\x1b]*)(\x07|\x1b\\)/g;
    re.lastIndex = this.scan;
    let m: RegExpExecArray | null;
    while ((m = re.exec(this.raw))) {
      this.scan = re.lastIndex;
      const body = m[2] ?? "";
      if (m[1] === "133") {
        const parts = body.split(";");
        const kind = parts[0] ?? "";
        const tagged = parts.some((p) => p === `szp=${this.nonce}`);
        if (!tagged) {
          this.marks.push({ kind: "FORGED", data: body, at: m.index, t: Date.now() - this.started });
          continue;
        }
        const data = kind === "D" ? (parts[1] ?? "") : "";
        this.marks.push({ kind, data, at: m.index, t: Date.now() - this.started });
      } else {
        const i = body.indexOf(";");
        const j = body.indexOf(";", i + 1);
        const nonce = body.slice(0, i);
        const kind = j < 0 ? body.slice(i + 1) : body.slice(i + 1, j);
        const data = j < 0 ? "" : body.slice(j + 1);
        if (nonce !== this.nonce) {
          this.marks.push({ kind: "FORGED", data: body, at: m.index, t: Date.now() - this.started });
          continue;
        }
        this.marks.push({ kind, data, at: m.index, t: Date.now() - this.started });
      }
    }
  }

  async waitMark(kind: string, from: number, timeout = 15000): Promise<Mark | null> {
    const end = Date.now() + timeout;
    while (Date.now() < end) {
      for (let i = from; i < this.marks.length; i++) if (this.marks[i]!.kind === kind) return this.marks[i]!;
      await sleep(15);
    }
    return null;
  }

  async waitRaw(text: string, fromAt: number, timeout = 15000): Promise<boolean> {
    const end = Date.now() + timeout;
    while (Date.now() < end) {
      if (this.raw.indexOf(text, fromAt) >= 0) return true;
      await sleep(15);
    }
    return false;
  }

  queueBox(text: string): void {
    this.pending.push(text);
  }

  async screen(): Promise<string[]> {
    await new Promise<void>((r) => this.x.write("", r));
    const b = this.x.buffer.active;
    const lines: string[] = [];
    for (let i = 0; i < b.length; i++) lines.push(b.getLine(i)?.translateToString(true) ?? "");
    while (lines.length > 0 && lines[lines.length - 1] === "") lines.pop();
    return lines;
  }

  dispose(): void {
    try {
      this.server.close();
    } catch {
      /* already closed */
    }
    if (this.exited === null) {
      try {
        this.p.kill();
      } catch {
        /* already gone */
      }
    }
  }
}

type Send = (t: T, text: string) => void;

const sendPs: Send = (t, text) => {
  t.queueBox(text);
  t.p.write(`${ESC}[24;6~`);
};
const sendPaste: Send = (t, text) => {
  t.p.write(`${ESC}[200~${text}${ESC}[201~\r`);
};
const sendTyped: Send = (t, text) => {
  t.p.write(`${text}\r`);
};

interface Step {
  label: string;
  sent: string;
  echoed: string | null;
  exit: string | null;
  output: string;
  order: string;
  ms: number;
}

/** Sends one command and reports what the markers and the stream said about it. */
async function step(t: T, send: Send, label: string, text: string, timeout = 20000): Promise<Step> {
  const from = t.marks.length;
  const at = t.raw.length;
  const t0 = Date.now();
  send(t, text);
  const d = await t.waitMark("D", from, timeout);
  await t.waitMark("B", from, 5000);
  const mine = t.marks.slice(from);
  const e = mine.find((m) => m.kind === "E");
  const c = mine.find((m) => m.kind === "C");
  let echoed: string | null = null;
  if (e) echoed = t.name.startsWith("ps") || t.name.startsWith("pwsh") ? Buffer.from(e.data, "base64").toString("utf8") : e.data.replace(/\\n/g, "\n").replace(/\\\\/g, "\\");
  const outStart = c ? c.at : at;
  const outEnd = d ? d.at : t.raw.length;
  return {
    label,
    sent: text,
    echoed,
    exit: d ? d.data : null,
    output: strip(t.raw.slice(outStart, outEnd)).trim().slice(0, 600),
    order: mine.map((m) => m.kind).join(""),
    ms: Date.now() - t0,
  };
}

const results: Record<string, unknown> = {};
const log = (m: string) => {
  const line = `[${new Date().toISOString().slice(11, 23)}] ${m}`;
  console.log(line);
  if (outFile) fs.appendFileSync(`${outFile}.log`, `${line}\n`);
};

const PS51 = "C:\\Windows\\System32\\WindowsPowerShell\\v1.0\\powershell.exe";
const CMD = "C:\\Windows\\System32\\cmd.exe";
const GITBASH = "C:\\Program Files\\Git\\bin\\bash.exe";
const WSL = "C:\\Windows\\System32\\wsl.exe";
const psBoot = ". ([scriptblock]::Create([IO.File]::ReadAllText($env:SZP_INTEGRATION)))";
const psEnv = () => ({ SZP_INTEGRATION: path.join(integrationDir, "szp.ps1") });
const AZERTY = "@#{}[]|\\~€éèàùçâêîôûäëïöü";

async function startPs(name: string, dll: boolean, extraEnv: Record<string, string> = {}, pre = ""): Promise<{ t: T; readyMs: number; hasBox: boolean }> {
  const t = new T(name, PS51, ["-NoLogo", "-NoExit", "-Command", pre + psBoot], { ...psEnv(), ...extraEnv }, { useConptyDll: dll });
  const b = await t.waitMark("B", 0, 30000);
  const hasBox = t.marks.some((m) => m.kind === "F");
  return { t, readyMs: b ? b.t : -1, hasBox };
}

async function proofPowerShell(dll: boolean): Promise<unknown> {
  const { t, readyMs, hasBox } = await startPs(`ps51-dll${dll}`, dll);
  const out: Record<string, unknown> = { readyMs, hasBox };
  if (readyMs < 0) {
    out.error = "no prompt marker";
    out.screen = await t.screen();
    t.dispose();
    return out;
  }
  const send = hasBox ? sendPs : sendTyped;
  const steps: Step[] = [];
  steps.push(await step(t, send, "simple", "Write-Output 'hello'"));
  steps.push(await step(t, send, "accents-azerty", `Write-Output '${AZERTY} "dq" ''sq'''`));
  steps.push(await step(t, send, "multi-line", "$a = 20\n$b = 22\n\"sum=$($a + $b)\""));
  const long = "x".repeat(1800);
  steps.push(await step(t, send, "long", `('${long}').Length`));
  steps.push(await step(t, send, "native-exit-3", "cmd /c exit 3"));
  steps.push(await step(t, send, "lastexitcode-kept", "\"code=$LASTEXITCODE\""));
  steps.push(await step(t, send, "ps-error", "Get-Item C:\\szp-does-not-exist-proof"));
  steps.push(await step(t, send, "dollar-question-kept", "Get-Item C:\\szp-does-not-exist-proof 2>$null; \"ok=$?\""));
  const wFrom = t.marks.length;
  steps.push(await step(t, send, "cd", "Set-Location $env:WINDIR"));
  const w = t.marks.slice(wFrom).find((m) => m.kind === "W");
  out.cwdAfterCd = w ? Buffer.from(w.data, "base64").toString("utf8") : null;
  // A program that asks a question: keys go straight to it.
  {
    const from = t.marks.length;
    const at = t.raw.length;
    send(t, "$n = Read-Host 'name'; \"got=$n\"");
    await t.waitRaw("name:", at, 10000);
    t.p.write("Zoé\r");
    const d = await t.waitMark("D", from, 10000);
    out.question = { exit: d?.data ?? null, sawAnswer: strip(t.raw.slice(at)).includes("got=Zoé") };
  }
  // Ctrl+C interrupts a running program.
  {
    const from = t.marks.length;
    const at = t.raw.length;
    send(t, "ping -t 127.0.0.1");
    await t.waitRaw("TTL=", at, 15000);
    const t0 = Date.now();
    t.p.write("\x03");
    const d = await t.waitMark("D", from, 10000);
    out.ctrlC = { exit: d?.data ?? null, msToPrompt: d ? Date.now() - t0 : -1 };
  }
  out.steps = steps;
  out.forged = t.marks.filter((m) => m.kind === "FORGED").length;
  // Forged markers printed by a program must be ignored (no nonce).
  {
    const before = t.marks.filter((m) => m.kind === "D").length;
    await step(t, send, "forge", "Write-Host \"$([char]27)]133;D;0$([char]7)$([char]27)]133;D;0;szp=0000$([char]7)\"");
    out.forgeAttempt = {
      forgedSeen: t.marks.filter((m) => m.kind === "FORGED").length,
      realDCount: t.marks.filter((m) => m.kind === "D").length - before,
    };
  }
  out.screenTail = (await t.screen()).slice(-12);
  t.p.write("exit\r");
  await sleep(1500);
  out.exitCode = t.exited;
  t.dispose();
  return out;
}

async function proofPsVariants(): Promise<unknown> {
  const out: Record<string, unknown> = {};
  // Restricted policy for this one process only (an environment variable, nothing saved).
  {
    const { t, readyMs, hasBox } = await startPs("ps51-restricted", false, { PSExecutionPolicyPreference: "Restricted" });
    const send = hasBox ? sendPs : sendTyped;
    const steps: Step[] = [];
    if (readyMs >= 0) {
      steps.push(await step(t, sendTyped, "policy", "Get-ExecutionPolicy"));
      steps.push(await step(t, send, "accents", `Write-Output '${AZERTY}'`));
      steps.push(await step(t, send, "exit-5", "cmd /c exit 5"));
    }
    out.restricted = { readyMs, hasBox, steps, screen: (await t.screen()).slice(0, 12) };
    t.dispose();
  }
  // A customised prompt, as conda or a theme would install: it must be wrapped, not replaced.
  {
    const pre = "function prompt { \"(base) CUSTOM $($executionContext.SessionState.Path.CurrentLocation)> \" }; ";
    const { t, readyMs, hasBox } = await startPs("ps51-custom", false, {}, pre);
    const steps: Step[] = [];
    if (readyMs >= 0) steps.push(await step(t, hasBox ? sendPs : sendTyped, "after-custom", "Write-Output 'kept'"));
    const screen = await t.screen();
    out.customPrompt = { readyMs, hasBox, steps, promptShown: screen.some((l) => l.includes("(base) CUSTOM")), screen: screen.slice(-4) };
    t.dispose();
  }
  // Without integration: start time of the bare shell, for the 300 ms budget.
  {
    const t = new T("ps51-bare", PS51, ["-NoLogo"], {}, { useConptyDll: false });
    const ok = await t.waitRaw("PS ", 0, 30000);
    out.bare = { promptMs: ok ? Date.now() - t.started : -1 };
    t.dispose();
  }
  return out;
}

async function proofCmd(dll: boolean): Promise<unknown> {
  const term = await startCmd(dll);
  const out: Record<string, unknown> = { readyMs: term.readyMs };
  const t3 = term.t;
  const steps: Step[] = [];
  steps.push(await step(t3, sendTyped, "echo-accents", `echo ${AZERTY}`));
  const wFrom = t3.marks.length;
  steps.push(await step(t3, sendTyped, "cd", "cd /d C:\\Windows"));
  out.cwdAfterCd = t3.marks.slice(wFrom).find((m) => m.kind === "W")?.data ?? null;
  steps.push(await step(t3, sendTyped, "exit-code-unknown", "cmd /c exit 4"));
  out.steps = steps;
  out.screenTail = (await t3.screen()).slice(-8);
  t3.dispose();
  return out;
}

async function startCmd(dll: boolean): Promise<{ t: T; readyMs: number }> {
  // cmd has no hook: PROMPT itself carries the marks. $e is ESC, "$e\" is the string terminator.
  const nonce = crypto.randomBytes(12).toString("hex");
  const prompt = `$e]133;D;;szp=${nonce}$e\\$e]7717;${nonce};W;$P$e\\$e]133;A;szp=${nonce}$e\\$P$G$e]133;B;szp=${nonce}$e\\`;
  const t = new T(`cmd-dll${dll}`, CMD, [], { PROMPT: prompt }, { useConptyDll: dll });
  t.nonce = nonce;
  const b = await t.waitMark("B", 0, 15000);
  return { t, readyMs: b ? b.t : -1 };
}

async function proofBash(name: string, file: string, args: string[], env: Record<string, string>, dll: boolean): Promise<unknown> {
  const t = new T(name, file, args, env, { useConptyDll: dll });
  const b = await t.waitMark("B", 0, 40000);
  const out: Record<string, unknown> = { readyMs: b ? b.t : -1 };
  if (!b) {
    out.screen = await t.screen();
    t.dispose();
    return out;
  }
  const steps: Step[] = [];
  steps.push(await step(t, sendPaste, "simple", "echo hello"));
  steps.push(await step(t, sendPaste, "accents-azerty", `echo '${AZERTY}' "dq"`));
  steps.push(await step(t, sendPaste, "multi-line", "a=20\nb=22\necho sum=$((a+b))"));
  steps.push(await step(t, sendPaste, "false", "false"));
  steps.push(await step(t, sendPaste, "exit-7", "(exit 7)"));
  steps.push(await step(t, sendPaste, "true", "true"));
  const wFrom = t.marks.length;
  steps.push(await step(t, sendPaste, "cd", "cd /tmp"));
  out.cwdAfterCd = t.marks.slice(wFrom).find((m) => m.kind === "W")?.data ?? null;
  // Full-screen program: alternate screen on, then back to a prompt.
  {
    const from = t.marks.length;
    const at = t.raw.length;
    sendPaste(t, "less /etc/profile");
    const alt = await t.waitRaw(`${ESC}[?1049h`, at, 8000);
    await sleep(400);
    t.p.write("q");
    const d = await t.waitMark("D", from, 8000);
    out.fullScreen = { altOn: alt, altOff: t.raw.indexOf(`${ESC}[?1049l`, at) >= 0, exit: d?.data ?? null };
  }
  // Ctrl+C
  {
    const from = t.marks.length;
    const at = t.raw.length;
    sendPaste(t, "sleep 30");
    await t.waitMark("C", from, 5000);
    void at;
    await sleep(300);
    const t0 = Date.now();
    t.p.write("\x03");
    const d = await t.waitMark("D", from, 8000);
    out.ctrlC = { exit: d?.data ?? null, msToPrompt: d ? Date.now() - t0 : -1 };
  }
  out.steps = steps;
  out.screenTail = (await t.screen()).slice(-8);
  t.dispose();
  return out;
}

/** What does ConPTY send again when the window size changes, or on clear? Decides the fold method. */
async function proofFold(dll: boolean): Promise<unknown> {
  const { t, hasBox } = await startPs(`fold-dll${dll}`, dll);
  const send = hasBox ? sendPs : sendTyped;
  const out: Record<string, unknown> = {};
  await step(t, send, "fill", "1..12 | ForEach-Object { \"fold-line-$_\" }");
  await sleep(500);
  const count = (s: string) => (s.match(/fold-line-\d+/g) ?? []).length;
  const probe = async (label: string, act: () => void) => {
    const at = t.raw.length;
    act();
    await sleep(1500);
    const emitted = t.raw.slice(at);
    out[label] = { bytes: emitted.length, linesRepainted: count(emitted), sample: JSON.stringify(emitted.slice(0, 300)) };
  };
  await probe("resizeNarrower", () => {
    t.p.resize(100, 30);
    t.x.resize(100, 30);
  });
  await probe("resizeTaller", () => {
    t.p.resize(100, 40);
    t.x.resize(100, 40);
  });
  await probe("resizeShorter", () => {
    t.p.resize(100, 20);
    t.x.resize(100, 20);
  });
  await probe("resizeBack", () => {
    t.p.resize(120, 30);
    t.x.resize(120, 30);
  });
  {
    const at = t.raw.length;
    await step(t, send, "clear", "Clear-Host");
    out.clear = { sample: JSON.stringify(t.raw.slice(at, at + 400)) };
  }
  // Progress bar style output (carriage returns) stays inside one block.
  const s = await step(t, send, "progress", "1..20 | ForEach-Object { Write-Host -NoNewline \"`rprogress $_/20\"; Start-Sleep -Milliseconds 20 }; Write-Host ''");
  out.progress = { exit: s.exit, order: s.order, lastLine: s.output.split(/\r/).pop() };
  // Output larger than the screen: do marks stay in order, and does the headless buffer keep every line?
  const big = await step(t, send, "big", "1..3000 | ForEach-Object { \"row-$_\" }", 60000);
  const lines = await t.screen();
  out.big = { exit: big.exit, order: big.order, ms: big.ms, bufferHasFirst: lines.includes("row-1"), bufferHasLast: lines.includes("row-3000"), rowsKept: lines.filter((l) => /^row-\d+$/.test(l)).length };
  t.dispose();
  return out;
}

async function proofSerial(): Promise<unknown> {
  const sp = req("serialport") as { SerialPort: { list(): Promise<Array<Record<string, unknown>>> } };
  const ports = await sp.SerialPort.list();
  return { loaded: true, count: ports.length, ports: ports.map((p) => ({ path: p.path, friendlyName: p.friendlyName ? "(present)" : null })) };
}

async function run(name: string, fn: () => Promise<unknown>): Promise<void> {
  if (only.length > 0 && !only.includes(name)) return;
  log(`start ${name}`);
  try {
    results[name] = await fn();
    log(`done ${name}`);
  } catch (err) {
    results[name] = { error: String(err instanceof Error ? (err.stack ?? err.message) : err) };
    log(`FAILED ${name}: ${String(err)}`);
  }
  if (outFile) fs.writeFileSync(outFile, JSON.stringify(results, null, 2));
}

async function main(): Promise<void> {
  results.meta = {
    electron: process.versions.electron ?? null,
    node: process.versions.node,
    type: (process as unknown as { type?: string }).type ?? "node",
    packagedNativeDir: nativeDir.includes("resources"),
    nativeFiles: fs.readdirSync(path.join(nativeDir, "node_modules", "node-pty", "prebuilds", "win32-x64")),
    conptyFiles: fs.readdirSync(path.join(nativeDir, "node_modules", "node-pty", "prebuilds", "win32-x64", "conpty")),
  };
  await run("serial", proofSerial);
  await run("ps51-inbox", () => proofPowerShell(false));
  await run("ps51-dll", () => proofPowerShell(true));
  await run("ps-variants", proofPsVariants);
  await run("cmd-inbox", () => proofCmd(false));
  await run("cmd-dll", () => proofCmd(true));
  const bashInit = path.join(integrationDir, "szp.bash").replace(/\\/g, "/");
  if (fs.existsSync(GITBASH)) {
    await run("gitbash-inbox", () => proofBash("gitbash", GITBASH, ["--init-file", bashInit, "-i"], { CHERE_INVOKING: "1" }, false));
    await run("gitbash-dll", () => proofBash("gitbash", GITBASH, ["--init-file", bashInit, "-i"], { CHERE_INVOKING: "1" }, true));
  }
  if (fs.existsSync(WSL)) {
    const wslInit = bashInit.replace(/^([A-Za-z]):/, (_m, d: string) => `/mnt/${d.toLowerCase()}`);
    await run("wsl", () => proofBash("wsl", WSL, ["--", "bash", "--init-file", wslInit, "-i"], { WSLENV: "SZP_NONCE/u" }, false));
  }
  await run("fold-inbox", () => proofFold(false));
  await run("fold-dll", () => proofFold(true));
  log("all done");
}

main()
  .catch((err) => log(`fatal ${String(err)}`))
  .finally(() => {
    setTimeout(() => process.exit(0), 300);
  });
