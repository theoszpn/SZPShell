// The pure logic behind suggestions, the palette, recipes, project runs, notifications and ports.
import type { TerminalState } from "@szpshell/core/types";
import { describe, expect, it } from "vitest";
import { claudeNotice, commandNotice, looksLikeQuestion } from "../src/lib/notifyRules";
import { searchPalette, type PaletteItem } from "../src/lib/palette";
import { withPort } from "../src/lib/ports";
import { actionFolder, isLive, paneChoice, runNext, sameFolder, startRun, withCommand } from "../src/lib/projectRun";
import { fillParts, recipeNext, recipeParts, startRecipe } from "../src/lib/recipe";
import { stampLines } from "../src/lib/stamps";
import { contextOf, pathValue, rank, splitPath } from "../src/lib/suggest";

const context = (text: string, family: "powershell" | "cmd" | "bash" = "powershell") => contextOf(text, text.length, family);

describe("suggestion context", () => {
  it("knows what each command wants", () => {
    expect(context("cd Pro")).toMatchObject({ kind: "folder", word: "Pro", start: 3 });
    expect(context("cd ")).toMatchObject({ kind: "folder", word: "" });
    expect(context("git switch ")).toMatchObject({ kind: "branch" });
    expect(context("npm run d")).toMatchObject({ kind: "script", word: "d" });
    expect(context("ssh pi")).toMatchObject({ kind: "host" });
    expect(context("git sta")).toMatchObject({ kind: "option", tool: "git" });
    expect(context("notepad src\\ap")).toMatchObject({ kind: "path", word: "src\\ap" });
    expect(context(":sauver")).toMatchObject({ kind: "command", word: "sauver" });
  });
  it("looks only at the last command of a line", () => {
    expect(context("echo a; cd Pr")).toMatchObject({ kind: "folder", start: 11 - 0 });
  });
  it("stays quiet for ordinary typing", () => {
    for (const line of ["echo x", "ls -l", "curl https://example.org/a", "", "a\ncd x"]) expect(context(line), line).toBeNull();
    expect(context("dir /b", "cmd")).toBeNull();
    expect(contextOf("cd Projets", 4, "powershell")).toBeNull();
  });
  it("quotes a path only when needed, in the shell's way", () => {
    expect(pathValue("Pro", "Projets", true, "powershell")).toBe("Projets\\");
    expect(pathValue("", "Mes notes", true, "powershell")).toBe("'Mes notes\\'");
    expect(pathValue("", "l'été", false, "bash")).toBe("'l'\\''été'");
    expect(pathValue("src/a", "app.ts", false, "powershell")).toBe("src/app.ts");
    expect(splitPath('"C:\\Mes documents\\no', "powershell")).toEqual({ folder: "C:\\Mes documents\\", name: "no" });
  });
  it("ranks what starts with the word first, without accents, and drops the word itself", () => {
    expect(rank(["remise", "été", "Releves", "pre-releves", "main"], "re", (v) => v)).toEqual(["remise", "Releves", "pre-releves"]);
    expect(rank(["main", "mainline"], "main", (v) => v)).toEqual(["mainline"]);
  });
});

describe("where a project action runs", () => {
  const folder = actionFolder("C:\\Projets\\meteo", "");
  it("names the folder the confirmation names", () => {
    expect(actionFolder("C:\\Projets\\meteo", "app/web")).toBe("C:\\Projets\\meteo\\app\\web");
    expect(actionFolder("C:\\", "app")).toBe("C:\\app");
  });
  const paneChoiceIn = (terminal: { state: TerminalState; cwd: string | null }) => paneChoice({ kind: "powershell", ...terminal }, folder);
  it("never reuses a pane of another shell, even in the right folder", () => {
    for (const kind of ["gitbash", "cmd", "pwsh", "wsl", "ssh"] as const) expect(paneChoice({ kind, state: "prompt", cwd: folder }, folder), kind).toBe("new");
    expect(paneChoice({ kind: "powershell", state: "prompt", cwd: folder }, folder)).toBe("reuse");
  });
  it("reuses a pane only at its prompt in that very folder", () => {
    expect(paneChoiceIn({ state: "prompt", cwd: "c:/projets/METEO/" })).toBe("reuse");
    expect(paneChoiceIn({ state: "prompt", cwd: "C:\\Projets" })).toBe("move");
    expect(paneChoiceIn({ state: "prompt", cwd: "C:\\Projets\\meteo\\src" })).toBe("move");
    expect(paneChoiceIn({ state: "prompt", cwd: null })).toBe("move");
    for (const state of ["running", "starting", "fullscreen", "exited"] as const) expect(paneChoiceIn({ state, cwd: folder }), state).toBe("new");
    expect(paneChoice(undefined, folder)).toBe("new");
    expect(sameFolder("C:\\", "c:\\")).toBe(true);
  });
});

describe("an edited project command", () => {
  const detected = { id: "start-dev", label: "dev", command: "npm run dev", role: "start" as const, cwd: "", reason: { key: "projects.reason.packageScript", detail: "dev" }, source: "detected" as const, hidden: false, confirmed: true };
  it("becomes the user's own and is shown again", () => {
    expect(withCommand(detected, "npm run dev -- --port 5200", true)).toMatchObject({ source: "user", confirmed: false });
    expect(withCommand({ ...detected, source: "user" }, "npm start", false)).toMatchObject({ source: "user", confirmed: true });
  });
  it("typed back, is the detected one again", () => {
    expect(withCommand(detected, "npm run dev", true)).toBe(detected);
  });
});

describe("palette", () => {
  const items: PaletteItem[] = [
    { id: "a", group: "command", title: "Show the status", detail: "git status" },
    { id: "b", group: "action", title: "New terminal", shortcut: "Ctrl+Shift+T" },
    { id: "c", group: "session", title: "station-api", words: "claude C:\\Projets\\meteo" },
  ];
  it("asks for every word, anywhere", () => {
    expect(searchPalette(items, "git stat").map((i) => i.id)).toEqual(["a"]);
    expect(searchPalette(items, "claude meteo").map((i) => i.id)).toEqual(["c"]);
    expect(searchPalette(items, "zzz")).toEqual([]);
  });
  it("puts actions first when nothing is typed, and title starts first otherwise", () => {
    expect(searchPalette(items, "").map((i) => i.id)).toEqual(["b", "c", "a"]);
    expect(searchPalette(items, "sta")[0]!.id).toBe("c");
  });
});

describe("recipe", () => {
  it("goes step by step and stops at the first failure", () => {
    let run = startRecipe(["a", "b", "c"]);
    run = recipeNext(run, { type: "ended", state: "ok" });
    expect(run).toMatchObject({ step: 1, phase: "running" });
    run = recipeNext(run, { type: "ended", state: "failed" });
    expect(run).toMatchObject({ step: 1, phase: "failed" });
    expect(recipeNext(run, { type: "ended", state: "ok" })).toBe(run);
  });
  it("asks when the result is unknown, and continues only on request", () => {
    let run = recipeNext(startRecipe(["a", "b"]), { type: "ended", state: "unknown" });
    expect(run.phase).toBe("ask");
    expect(recipeNext(run, { type: "ended", state: "ok" }).phase).toBe("ask");
    run = recipeNext(run, { type: "continue" });
    expect(run).toMatchObject({ step: 1, phase: "running" });
    expect(recipeNext(run, { type: "ended", state: "unknown" }).phase).toBe("done");
  });
  it("can be stopped, and a refused confirmation stops it", () => {
    expect(recipeNext(startRecipe(["a"]), { type: "stop" }).phase).toBe("stopped");
    expect(recipeNext(startRecipe(["a"]), { type: "refused" }).phase).toBe("stopped");
  });
  it("asks each part once and fills them all", () => {
    const steps = ["git commit -m \"<message>\"", "git tag <name> -m <message>"];
    expect(recipeParts(steps)).toEqual(["message", "name"]);
    expect(fillParts(steps[1]!, { name: "v1", message: "ok" })).toBe("git tag v1 -m ok");
    expect(fillParts(steps[0]!, {})).toBe(steps[0]);
  });
});

describe("project run", () => {
  it("shows an address only once it answers, and forgets it when the run ends", () => {
    let run = runNext(startRun("t1", 0), { type: "output", url: "http://localhost:5190/", busyPort: null });
    expect(run.answers).toBe(false);
    run = runNext(run, { type: "answered" });
    expect(run.answers).toBe(true);
    run = runNext(run, { type: "ended", failed: false });
    expect(run).toMatchObject({ phase: "ended", answers: false });
    expect(isLive(run)).toBe(false);
  });
  it("offers to end the tree only if Ctrl+C was not enough", () => {
    const stopping = runNext(startRun("t1", 0), { type: "stop" });
    expect(runNext(stopping, { type: "stop-timeout" }).phase).toBe("stuck");
    const stopped = runNext(stopping, { type: "ended", failed: true });
    expect(stopped.failed).toBe(false);
    expect(runNext(stopped, { type: "stop-timeout" }).phase).toBe("ended");
  });
  it("says failed when it ended by itself in error", () => {
    expect(runNext(startRun("t1", 0), { type: "ended", failed: true }).failed).toBe(true);
  });
});

describe("another port", () => {
  it("is offered only where the flag is certain", () => {
    expect(withPort("npm run dev", ["vite"], 5191)).toBe("npm run dev -- --port 5191");
    // pnpm hands options to the script without "--", npm needs it.
    expect(withPort("pnpm dev", ["next"], 3001)).toBe("pnpm dev --port 3001");
    expect(withPort("python -m flask --app app run --debug", ["flask"], 5001)).toBe("python -m flask --app app run --debug --port 5001");
    expect(withPort("python manage.py runserver", ["django"], 8001)).toBe("python manage.py runserver 8001");
    expect(withPort("python -m streamlit run app.py", ["streamlit"], 8502)).toBe("python -m streamlit run app.py --server.port 8502");
    expect(withPort("npm run dev", ["node"], 3001)).toBeNull();
    // The .cmd launchers that detected commands use are the same tools.
    expect(withPort("npm.cmd run dev", ["vite"], 5191)).toBe("npm.cmd run dev -- --port 5191");
    expect(withPort("pnpm.cmd dev", ["next"], 3001)).toBe("pnpm.cmd dev --port 3001");
    expect(withPort("docker compose up", ["docker"], 81)).toBeNull();
  });
});

describe("notifications", () => {
  const base = { enabled: true, terminalOn: true, visible: false, duration: 20_000, state: "ok" };
  it("only for long commands out of sight", () => {
    expect(commandNotice(base)).toBe("done");
    expect(commandNotice({ ...base, state: "failed" })).toBe("failed");
    for (const change of [{ enabled: false }, { terminalOn: false }, { visible: true }, { duration: 15_000 }, { state: "stopped" }]) expect(commandNotice({ ...base, ...change })).toBeNull();
  });
  it("recognises a question on the last line only", () => {
    expect(looksLikeQuestion("Continue? [y/N] ")).toBe(true);
    expect(looksLikeQuestion("\x1b[32mpi@host's password:\x1b[0m ")).toBe(true);
    expect(looksLikeQuestion("Overwrite it?")).toBe(true);
    expect(looksLikeQuestion("Why? Because.\r\nbuilding")).toBe(false);
    expect(looksLikeQuestion("compiled 12 files\r\n")).toBe(false);
  });
  it("speaks of Claude when it needs the user, errs, or finishes real work", () => {
    const work = { enabled: true, visible: false, before: "working" as const, after: "done" as const, workingFor: 20_000 };
    expect(claudeNotice(work)).toBe("done");
    expect(claudeNotice({ ...work, workingFor: 5_000 })).toBeNull();
    expect(claudeNotice({ ...work, after: "needs-you", workingFor: 0 })).toBe("needs-you");
    expect(claudeNotice({ ...work, after: "error", workingFor: 0 })).toBe("error");
    expect(claudeNotice({ ...work, before: null })).toBeNull();
    expect(claudeNotice({ ...work, visible: true })).toBeNull();
  });
});

describe("time stamps", () => {
  it("marks every line start across pieces", () => {
    const first = stampLines("a\r\nb", true, "10:00:00");
    expect(first).toEqual({ text: "[10:00:00] a\r\n[10:00:00] b", atStart: false });
    expect(stampLines("c\n", first.atStart, "10:00:01")).toEqual({ text: "c\n", atStart: true });
  });
});
