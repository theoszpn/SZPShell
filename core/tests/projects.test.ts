import { describe, expect, it } from "vitest";
import { detectProject, findBusyPort, findLocalAddress, mergeChosen, type FolderView } from "../src/projects/detect";

/** A small folder described by its files: `name/` is a folder, content null means "exists". */
function view(files: Record<string, string | null>): FolderView {
  const top = new Map<string, boolean>();
  for (const key of Object.keys(files)) {
    const first = key.split("/")[0]!;
    top.set(first, key.includes("/") || top.get(first) === true);
  }
  return {
    entries: [...top].map(([name, dir]) => ({ name, dir })),
    read: (rel) => files[rel] ?? null,
    exists: (rel) => Object.keys(files).some((k) => k === rel || k.startsWith(`${rel}/`)),
  };
}
const commands = (d: ReturnType<typeof detectProject>) => d.detected.map((a) => `${a.role}: ${a.command}`);

describe("project detection", () => {
  it("reads npm scripts, with the start script first and why", () => {
    const d = detectProject(view({ "package.json": JSON.stringify({ scripts: { build: "vite build", dev: "vite", test: "vitest", lint: "eslint ." }, devDependencies: { vite: "^8" } }), "package-lock.json": "{}", "node_modules/x": null }));
    expect(d.types).toEqual(["node", "vite"]);
    expect(d.packageManager).toBe("npm");
    expect(commands(d)).toEqual(["start: npm.cmd run dev", "build: npm.cmd run build", "test: npm.cmd test", "other: npm.cmd run lint"]);
    expect(d.detected[0]!.reason).toEqual({ key: "projects.reason.packageScript", detail: "dev" });
    expect(d.mainActionId).toBe(d.detected[0]!.id);
    expect(d.detected.every((a) => !a.confirmed && a.source === "detected")).toBe(true);
    // bun is a program, not a script launcher: it keeps its name.
    expect(detectProject(view({ "package.json": "{\"scripts\":{\"dev\":\"x\"}}", "bun.lock": "", "node_modules/x": null })).detected[0]!.command).toBe("bun run dev");
  });

  it("chooses the package manager from the lock file and offers install without node_modules", () => {
    const d = detectProject(view({ "package.json": JSON.stringify({ scripts: { start: "node ." }, dependencies: { electron: "45" } }), "pnpm-lock.yaml": "" }));
    expect(d.packageManager).toBe("pnpm");
    expect(d.types).toContain("electron");
    expect(commands(d)).toEqual(["start: pnpm.cmd start", "install: pnpm.cmd install"]);
    expect(detectProject(view({ "package.json": "{\"scripts\":{\"dev\":\"x\"}}", "yarn.lock": "" })).detected[0]!.command).toBe("yarn.cmd dev");
  });

  it("never puts an unsafe script name on a command line", () => {
    const d = detectProject(view({ "package.json": JSON.stringify({ scripts: { "dev; calc": "x", "ok": "y", "a b": "z" } }), "node_modules/x": null }));
    expect(commands(d)).toEqual(["other: npm.cmd run ok"]);
  });

  it("survives a broken package.json", () => {
    expect(detectProject(view({ "package.json": "{ not json" })).detected).toEqual([]);
  });

  it("finds Flask in a virtual environment", () => {
    const d = detectProject(view({ "app.py": "from flask import Flask\napp = Flask(__name__)\n", "requirements.txt": "flask==3.1\npytest\n", ".venv/Scripts/python.exe": null }));
    expect(d.types).toEqual(["python", "flask"]);
    expect(d.pythonEnv).toEqual({ kind: "venv", path: ".venv" });
    expect(commands(d)).toEqual([
      "start: .venv\\Scripts\\python.exe -m flask --app app run --debug",
      "test: .venv\\Scripts\\python.exe -m pytest",
      "install: .venv\\Scripts\\python.exe -m pip install -r requirements.txt",
    ]);
  });

  it("finds FastAPI, Django, Streamlit and Jupyter", () => {
    expect(commands(detectProject(view({ "main.py": "from fastapi import FastAPI\napp = FastAPI()", "pyproject.toml": "[project]\nname='x'\ndependencies=['fastapi','uvicorn']" })))).toEqual(["start: python -m uvicorn main:app --reload", "install: python -m pip install -e ."]);
    expect(commands(detectProject(view({ "manage.py": "#!/usr/bin/env python" }))).slice(0, 2)).toEqual(["start: python manage.py runserver", "test: python manage.py test"]);
    expect(commands(detectProject(view({ "streamlit_app.py": "import streamlit as st" })))).toEqual(["start: python -m streamlit run streamlit_app.py"]);
    expect(commands(detectProject(view({ "analyse.ipynb": "{}" })))).toEqual(["start: python -m jupyter lab"]);
  });

  it("uses a conda environment named in environment.yml", () => {
    const d = detectProject(view({ "main.py": "print(1)", "environment.yml": "name: meteo\ndependencies:\n  - python=3.14\n" }));
    expect(d.pythonEnv).toEqual({ kind: "conda", path: "meteo" });
    expect(d.detected[0]!.command).toBe("conda run -n meteo --no-capture-output python main.py");
  });

  it("finds compose, make targets, PlatformIO, Arduino and script files", () => {
    const d = detectProject(view({ "docker-compose.yml": "services: {}", Makefile: "run:\n\tgo run .\ntest:\n\tgo test\n.PHONY: run\nVAR := 1\n", "platformio.ini": "[env:esp32dev]", "blink.ino": "void setup(){}", "start.bat": "@echo off", "deploy tool.ps1": "", "start server.bat": "" }));
    expect(d.types).toEqual(["docker", "make", "platformio", "arduino", "scripts"]);
    expect(commands(d)).toEqual([
      "start: docker compose up",
      "other: docker compose down",
      "start: make run",
      "test: make test",
      "build: pio run",
      "other: pio run -t upload",
      "other: pio device monitor",
      "build: arduino-cli compile --fqbn <board> .",
      "other: arduino-cli upload -p <port> --fqbn <board> .",
      "start: .\\start.bat",
      "other: powershell -File \".\\deploy tool.ps1\"",
      "other: & \".\\start server.bat\"",
    ]);
  });

  it("returns nothing for an ordinary folder", () => {
    const d = detectProject(view({ "notes.txt": "x", "photos/a.jpg": null }));
    expect(d).toEqual({ types: [], packageManager: null, pythonEnv: null, detected: [], mainActionId: null });
  });
});

describe("keeping the user's choices", () => {
  it("keeps renames, order, hidden and user actions, and drops vanished ones", () => {
    const first = detectProject(view({ "package.json": JSON.stringify({ scripts: { dev: "vite", build: "vite build", old: "x" } }), "node_modules/x": null })).detected;
    const chosen = [{ ...first[1]!, label: "Construire", confirmed: true }, { ...first[0]!, hidden: true }, { ...first[2]! }, { id: "user-1", label: "Logs", command: "Get-Content app.log -Wait", role: "other" as const, cwd: "", reason: { key: "projects.reason.user", detail: "" }, source: "user" as const, hidden: false, confirmed: true }];
    const again = detectProject(view({ "package.json": JSON.stringify({ scripts: { dev: "vite", build: "vite build", test: "vitest" } }), "node_modules/x": null })).detected;
    const merged = mergeChosen(again, chosen);
    expect(merged.map((a) => a.label)).toEqual(["Construire", "dev", "Logs", "test"]);
    expect(merged[0]!.confirmed).toBe(true);
    expect(merged[1]!.hidden).toBe(true);
    // A detected command the user rewrote appears once, as his.
    const own = mergeChosen(again, [{ ...again[0]!, command: "npm run dev -- --port 4000", source: "user" as const, confirmed: true }]);
    expect(own.filter((a) => a.id === again[0]!.id)).toHaveLength(1);
    expect(own[0]).toMatchObject({ command: "npm run dev -- --port 4000", source: "user" });
    // A detected command that changed underneath is taken, and must be confirmed again.
    const changed = detectProject(view({ "package.json": JSON.stringify({ scripts: { dev: "vite" } }), "pnpm-lock.yaml": "", "node_modules/x": null })).detected;
    const remerged = mergeChosen(changed, [{ ...first[0]!, confirmed: true }]);
    expect(remerged[0]).toMatchObject({ command: "pnpm.cmd run dev", confirmed: false });
  });
});

describe("reading output", () => {
  it("finds the local address of a dev server", () => {
    expect(findLocalAddress("  ➜  Local:   http://localhost:5173/\n  ➜  Network: use --host")).toBe("http://localhost:5173/");
    expect(findLocalAddress("Uvicorn running on http://0.0.0.0:8000 (Press CTRL+C to quit)")).toBe("http://localhost:8000");
    expect(findLocalAddress("Running on http://127.0.0.1:5000.")).toBe("http://127.0.0.1:5000");
    expect(findLocalAddress("see https://example.test/docs")).toBeNull();
  });
  it("finds the busy port in common messages", () => {
    expect(findBusyPort("Error: listen EADDRINUSE: address already in use :::3000")).toBe(3000);
    expect(findBusyPort("Port 5173 is in use, trying another one...")).toBe(5173);
    expect(findBusyPort("OSError: [Errno 98] Address already in use: ('0.0.0.0', 8000)")).toBe(8000);
    expect(findBusyPort("all good")).toBeNull();
  });
});
