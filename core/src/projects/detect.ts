// Project detection (SPEC 9): what can be started in a folder, and why we think so.
// Pure: the caller lists the folder and reads small text files. Nothing is ever run here.
import type { Os } from "../os";
import type { Project, ProjectAction, ProjectActionRole } from "../types";

export interface FolderView {
  /** Entries directly in the folder. */
  entries: Array<{ name: string; dir: boolean }>;
  /** Text of a small file directly in the folder (or one level down), null when missing or too large. */
  read(relative: string): string | null;
  /** True when the relative path exists. */
  exists(relative: string): boolean;
}

/**
 * Detected commands are written for PowerShell, which every Windows has: the interface runs project
 * actions in that shell whatever the default terminal is (in Git Bash `.venv\\Scripts\\python.exe`
 * would lose its backslashes). Windows only: macOS uses the login shell, see `projectShell` in os.ts.
 */
export const PROJECT_SHELL = "powershell";

export type Detected = Pick<Project, "types" | "packageManager" | "pythonEnv" | "detected" | "mainActionId">;

const START_SCRIPTS = ["dev", "start", "serve", "develop", "preview"];

function roleOfScript(name: string): ProjectActionRole {
  const n = name.toLowerCase();
  if (START_SCRIPTS.includes(n) || /^(dev|start|serve)[:-]/.test(n)) return "start";
  if (/^(test|e2e|unit|verify|check)([:-]|$)/.test(n)) return "test";
  if (/^(build|dist|pack|compile)([:-]|$)/.test(n)) return "build";
  if (/^(install|setup|bootstrap)([:-]|$)/.test(n)) return "install";
  return "other";
}

function slug(text: string): string {
  return text.toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "").slice(0, 60);
}

function safeJson(text: string | null): Record<string, unknown> | null {
  if (text === null) return null;
  try {
    const value: unknown = JSON.parse(text);
    return typeof value === "object" && value !== null && !Array.isArray(value) ? (value as Record<string, unknown>) : null;
  } catch {
    return null;
  }
}

/** A name that is safe to put on a command line without quotes. Anything else is left out. */
const SAFE_NAME = /^[A-Za-z0-9][A-Za-z0-9._:-]{0,80}$/;
const SAFE_FILE = /^[A-Za-z0-9_][A-Za-z0-9._ -]{0,100}$/;
const quoteIfNeeded = (file: string) => (file.includes(" ") ? `"${file}"` : file);

export function detectProject(view: FolderView, os: Os = "windows"): Detected {
  const mac = os === "macos";
  const types = new Set<string>();
  const actions: ProjectAction[] = [];
  const names = new Map(view.entries.map((e) => [e.name.toLowerCase(), e]));
  const has = (name: string) => names.has(name.toLowerCase());
  const add = (label: string, command: string, role: ProjectActionRole, key: string, detail: string) => {
    const base = `${role}-${slug(label)}`;
    let id = base;
    for (let n = 2; actions.some((a) => a.id === id); n++) id = `${base}-${n}`;
    actions.push({ id, label, command, role, cwd: "", reason: { key, detail }, source: "detected", hidden: false, confirmed: false });
  };

  // ── Node ────────────────────────────────────────────────────────────────
  let packageManager: Project["packageManager"] = null;
  const pkg = safeJson(has("package.json") ? view.read("package.json") : null);
  if (pkg) {
    types.add("node");
    packageManager = has("pnpm-lock.yaml") ? "pnpm" : has("yarn.lock") ? "yarn" : has("bun.lockb") || has("bun.lock") ? "bun" : "npm";
    const deps = { ...(pkg.dependencies as object | undefined), ...(pkg.devDependencies as object | undefined) } as Record<string, unknown>;
    if ("vite" in deps || view.entries.some((e) => /^vite\.config\./.test(e.name))) types.add("vite");
    if ("electron" in deps) types.add("electron");
    if ("next" in deps) types.add("next");
    const scripts = typeof pkg.scripts === "object" && pkg.scripts !== null ? (pkg.scripts as Record<string, unknown>) : {};
    // bun is a real program; npm, pnpm and yarn are script launchers with a `.cmd` twin.
    const tool = packageManager === "bun" || mac ? packageManager : `${packageManager}.cmd`;
    const scriptNames = Object.keys(scripts).filter((s) => SAFE_NAME.test(s) && typeof scripts[s] === "string");
    scriptNames.sort((a, b) => {
      const ia = START_SCRIPTS.indexOf(a);
      const ib = START_SCRIPTS.indexOf(b);
      return (ia < 0 ? 99 : ia) - (ib < 0 ? 99 : ib);
    });
    for (const script of scriptNames.slice(0, 40)) {
      const direct = packageManager === "npm" ? script === "start" || script === "test" : true;
      // In PowerShell `npm` is `npm.ps1`, which the default Restricted policy refuses to run. The
      // `.cmd` launcher installed beside it is not a PowerShell script and works under any policy.
      const command = packageManager === "npm" ? (direct ? `${tool} ${script}` : `${tool} run ${script}`) : `${tool} ${packageManager === "yarn" || script === "start" || script === "test" ? script : `run ${script}`}`;
      add(script, command, roleOfScript(script), "projects.reason.packageScript", script);
    }
    if (!view.exists("node_modules")) add("install", `${tool} install`, "install", "projects.reason.noNodeModules", packageManager);
  }

  // ── Python ──────────────────────────────────────────────────────────────
  const pyproject = has("pyproject.toml") ? view.read("pyproject.toml") : null;
  const requirements = has("requirements.txt") ? view.read("requirements.txt") : null;
  const pyFiles = view.entries.filter((e) => !e.dir && /\.py$/i.test(e.name) && SAFE_FILE.test(e.name)).map((e) => e.name);
  const notebooks = view.entries.some((e) => !e.dir && /\.ipynb$/i.test(e.name));
  let pythonEnv: Project["pythonEnv"] = null;
  if (pyproject !== null || requirements !== null || pyFiles.length > 0 || notebooks) {
    types.add("python");
    const venvDir = [".venv", "venv", "env"].find((d) => (!mac && view.exists(`${d}/Scripts/python.exe`)) || view.exists(`${d}/bin/python`));
    const condaFile = ["environment.yml", "environment.yaml"].find((f) => has(f));
    const condaName = condaFile ? /^name:\s*([A-Za-z0-9._-]+)\s*$/m.exec(view.read(condaFile) ?? "")?.[1] ?? null : null;
    pythonEnv = venvDir ? { kind: "venv", path: venvDir } : condaName ? { kind: "conda", path: condaName } : { kind: "none", path: null };
    // macOS has no `python`, only `python3`, until an environment is active.
    const python = venvDir ? (!mac && view.exists(`${venvDir}/Scripts/python.exe`) ? `${venvDir}\\Scripts\\python.exe` : `${venvDir}/bin/python`) : condaName ? `conda run -n ${condaName} --no-capture-output python` : mac ? "python3" : "python";
    const envReason = venvDir ? venvDir : condaName ? `conda ${condaName}` : "python";
    const mentions = (lib: string) => new RegExp(`(^|[\\s"'\\[,])${lib}([\\s"'\\]<>=~!,;\\[]|$)`, "im").test(`${requirements ?? ""}\n${pyproject ?? ""}`);
    const fileHas = (file: string, re: RegExp) => pyFiles.includes(file) && re.test(view.read(file) ?? "");

    if (pyFiles.includes("manage.py")) {
      types.add("django");
      add("runserver", `${python} manage.py runserver`, "start", "projects.reason.django", "manage.py");
      add("test", `${python} manage.py test`, "test", "projects.reason.django", "manage.py");
    }
    const fastapiFile = ["main.py", "app.py", "api.py"].find((f) => fileHas(f, /\bFastAPI\s*\(/));
    if (fastapiFile) {
      types.add("fastapi");
      add("uvicorn", `${python} -m uvicorn ${fastapiFile.replace(/\.py$/, "")}:app --reload`, "start", "projects.reason.fastapi", fastapiFile);
    }
    const flaskFile = ["app.py", "wsgi.py", "main.py"].find((f) => fileHas(f, /\bFlask\s*\(/));
    if (flaskFile) {
      types.add("flask");
      add("flask", `${python} -m flask --app ${flaskFile.replace(/\.py$/, "")} run --debug`, "start", "projects.reason.flask", flaskFile);
    }
    const streamlitFile = pyFiles.find((f) => /^(streamlit_app|app|main|home)\.py$/i.test(f) && /\bimport streamlit\b|\bfrom streamlit\b/.test(view.read(f) ?? ""));
    if (streamlitFile) {
      types.add("streamlit");
      add("streamlit", `${python} -m streamlit run ${quoteIfNeeded(streamlitFile)}`, "start", "projects.reason.streamlit", streamlitFile);
    }
    if (notebooks || mentions("jupyterlab") || mentions("notebook") || mentions("jupyter")) {
      types.add("jupyter");
      add("jupyter", `${python} -m jupyter lab`, notebooks && !flaskFile && !fastapiFile && !streamlitFile && !pyFiles.includes("manage.py") ? "start" : "other", "projects.reason.jupyter", notebooks ? "*.ipynb" : "requirements");
    }
    const entry = ["main.py", "app.py", "run.py", "__main__.py"].find((f) => pyFiles.includes(f) && f !== fastapiFile && f !== flaskFile && f !== streamlitFile);
    if (entry) add(entry, `${python} ${entry}`, "start", "projects.reason.pythonEntry", `${entry} (${envReason})`);
    if (view.exists("tests") || view.exists("test") || mentions("pytest") || pyFiles.some((f) => /^test_/.test(f))) add("pytest", `${python} -m pytest`, "test", "projects.reason.pytest", envReason);
    if (requirements !== null) add("install requirements", `${python} -m pip install -r requirements.txt`, "install", "projects.reason.requirements", "requirements.txt");
    else if (pyproject !== null && /^\[project\]/m.test(pyproject)) add("install", `${python} -m pip install -e .`, "install", "projects.reason.pyproject", "pyproject.toml");
  }

  // ── Docker, make ────────────────────────────────────────────────────────
  const compose = ["docker-compose.yml", "docker-compose.yaml", "compose.yml", "compose.yaml"].find((f) => has(f));
  if (compose) {
    types.add("docker");
    add("compose up", "docker compose up", actions.some((a) => a.role === "start") ? "other" : "start", "projects.reason.compose", compose);
    add("compose down", "docker compose down", "other", "projects.reason.compose", compose);
  }
  if (has("Makefile")) {
    types.add("make");
    const text = view.read(names.get("makefile")!.name) ?? "";
    const targets = [...text.matchAll(/^([A-Za-z0-9][A-Za-z0-9_.-]*):(?!=)/gm)].map((m) => m[1]!).filter((t, i, all) => all.indexOf(t) === i && !t.startsWith("."));
    for (const target of targets.slice(0, 20)) add(`make ${target}`, `make ${target}`, roleOfScript(target === "run" ? "start" : target), "projects.reason.makeTarget", target);
  }

  // ── Boards ──────────────────────────────────────────────────────────────
  if (has("platformio.ini")) {
    types.add("platformio");
    add("build", "pio run", "build", "projects.reason.platformio", "platformio.ini");
    add("upload", "pio run -t upload", "other", "projects.reason.platformio", "platformio.ini");
    add("monitor", "pio device monitor", "other", "projects.reason.platformio", "platformio.ini");
  }
  const sketch = view.entries.find((e) => !e.dir && /\.ino$/i.test(e.name));
  if (sketch) {
    types.add("arduino");
    add("compile", "arduino-cli compile --fqbn <board> .", "build", "projects.reason.arduino", sketch.name);
    add("upload", "arduino-cli upload -p <port> --fqbn <board> .", "other", "projects.reason.arduino", sketch.name);
  }

  // ── Scripts of the project itself ───────────────────────────────────────
  const scriptName = mac ? /\.(sh|command)$/i : /\.(bat|cmd|ps1)$/i;
  const scriptFiles = view.entries.filter((e) => !e.dir && scriptName.test(e.name) && SAFE_FILE.test(e.name)).slice(0, 12);
  if (scriptFiles.length > 0) types.add("scripts");
  for (const file of scriptFiles) {
    const role = roleOfScript(file.name.replace(/\.[^.]+$/, "").replace(/^run$/i, "start"));
    // Project actions always run in PowerShell (see PROJECT_SHELL): a quoted path alone would only
    // print its text there, so a name with spaces is called with the call operator.
    const script = `.\\${file.name}`;
    if (mac) {
      // Through bash: a checked-out script often has no permission to run by itself.
      add(file.name, `bash ${quoteIfNeeded(`./${file.name}`)}`, role, "projects.reason.scriptFile", file.name);
      continue;
    }
    add(file.name, /\.ps1$/i.test(file.name) ? `powershell -File ${quoteIfNeeded(script)}` : file.name.includes(" ") ? `& "${script}"` : script, role, "projects.reason.scriptFile", file.name);
  }

  const main = actions.find((a) => a.role === "start") ?? null;
  return { types: [...types], packageManager, pythonEnv, detected: actions, mainActionId: main?.id ?? null };
}

/**
 * Keeps the user's choices when a project is detected again: renamed, reordered, hidden,
 * edited and added actions stay; actions no longer detected disappear unless the user made them.
 */
export function mergeChosen(detected: ProjectAction[], chosen: ProjectAction[]): ProjectAction[] {
  const byId = new Map(detected.map((a) => [a.id, a]));
  const kept: ProjectAction[] = [];
  for (const c of chosen) {
    if (c.source === "user") {
      kept.push(c);
      // A detected command the user rewrote keeps its id: his version replaces the detected one.
      byId.delete(c.id);
    }
    else if (byId.has(c.id)) {
      const d = byId.get(c.id)!;
      // A detected command that changed underneath must be confirmed again.
      // The interface marks a command the user edited as his own (source "user"), so a difference
      // here means the project changed: take the new command and ask again before it runs.
      kept.push(c.command === d.command ? { ...d, ...c } : { ...c, command: d.command, reason: d.reason, confirmed: false });
      byId.delete(c.id);
    }
  }
  return [...kept, ...byId.values()];
}

/** First address printed by a dev server, for "Open in browser". Only local addresses. */
export function findLocalAddress(output: string): string | null {
  const m = /\bhttps?:\/\/(?:localhost|127\.0\.0\.1|0\.0\.0\.0|\[::1?\])(?::\d{2,5})?(?:\/[^\s"'<>)\]]*)?/i.exec(output);
  if (!m) return null;
  return m[0].replace("0.0.0.0", "localhost").replace(/\[::1?\]/, "localhost").replace(/[.,;]+$/, "");
}

/** Port named in a "port already in use" message, or null. */
export function findBusyPort(output: string): number | null {
  const m = /(?:EADDRINUSE[^\n]*?[:\s](\d{2,5})\b|port\s+(\d{2,5})\s+is\s+(?:already\s+)?in\s+use|address\s+already\s+in\s+use[^\n]*?[:\s](\d{2,5})\b|(\d{2,5})\s+is\s+already\s+in\s+use|Only one usage of each socket address[^\n]*?:(\d{2,5}))/i.exec(output);
  if (!m) return null;
  const port = Number(m[1] ?? m[2] ?? m[3] ?? m[4] ?? m[5]);
  return port >= 1 && port <= 65535 ? port : null;
}
