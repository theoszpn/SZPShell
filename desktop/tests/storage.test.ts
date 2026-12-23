import { existsSync, mkdirSync, readFileSync, readdirSync, rmSync, writeFileSync } from "node:fs";
import path from "node:path";
import { afterAll, describe, expect, it } from "vitest";
import { State } from "../src/state";
import { Storage } from "../src/storage";

const tmp = path.resolve(__dirname, "../../.tmp/desktop-tests");
mkdirSync(tmp, { recursive: true });
const root = (name: string) => path.join(tmp, `${name}-${process.pid}-${Math.random().toString(16).slice(2, 8)}`);
const made: string[] = [];
const fresh = (name: string) => {
  const folder = root(name);
  made.push(folder);
  return { folder, storage: new Storage(folder) };
};
afterAll(() => {
  for (const folder of made) rmSync(folder, { recursive: true, force: true });
});

describe("storage", () => {
  it("writes atomically, in order, with a schema version", async () => {
    const { folder, storage } = fresh("order");
    for (let i = 0; i < 20; i++) void storage.write("x", { i });
    await storage.settled();
    expect(JSON.parse(readFileSync(path.join(folder, "x.json"), "utf8"))).toEqual({ schema: 1, data: { i: 19 } });
    expect(readdirSync(folder)).toEqual(["x.json"]);
  });
  it("keeps a damaged file aside", async () => {
    const { folder, storage } = fresh("damaged");
    mkdirSync(folder, { recursive: true });
    writeFileSync(path.join(folder, "x.json"), "{half");
    expect(await storage.read("x")).toBeUndefined();
    expect(existsSync(path.join(folder, "x.json.corrupt"))).toBe(true);
  });
});

describe("state", () => {
  it("keeps history without secrets, this folder first", async () => {
    const { folder, storage } = fresh("history");
    const state = new State(storage);
    await state.addHistory("git status", "C:\\a", 1);
    await state.addHistory("npm test", "C:\\b", 2);
    await state.addHistory("$env:API_KEY = 'abcdef123456'", "C:\\a", 3);
    await state.addHistory("git status", "C:\\a", 4);
    expect((await state.history("c:\\a", 10)).map((e) => e.text)).toEqual(["git status", "npm test"]);
    expect((await state.history(null, 1)).map((e) => e.time)).toEqual([4]);
    await storage.settled();
    expect(readFileSync(path.join(folder, "history.json"), "utf8")).not.toContain("API_KEY");
    expect(await state.stored()).toMatchObject([{ kind: "history", items: 2 }]);
    await state.clear("history");
    expect(await state.history(null, 10)).toEqual([]);
  });

  it("does not let an empty window erase what Resume offers", async () => {
    const { storage } = fresh("snapshot");
    const state = new State(storage);
    const pane = { id: "p", profileId: "cmd", kind: "cmd", cwd: "C:\\a", title: null, claudeSessionId: null, lastCommand: null, mode: null };
    const full = { savedAt: 1, activeWorkspaceId: "w", workspaces: [{ id: "w", name: "", root: { type: "pane", pane }, activePaneId: "p", maximizedPaneId: null }] };
    await state.saveSnapshot(full);
    await state.saveSnapshot({ savedAt: 2, activeWorkspaceId: null, workspaces: [] });
    expect((await state.workspaces()).last?.savedAt).toBe(1);
  });

  it("loads saved settings over the defaults", async () => {
    const { storage } = fresh("settings");
    await new State(storage).saveSettings({ theme: "light" });
    const again = new State(storage);
    expect((await again.load()).theme).toBe("light");
    expect(again.settings.scrollback).toBe(10_000);
  });

  it("stores welcomeSeen, and loads a file written before it existed as not seen", async () => {
    const { folder, storage } = fresh("welcome");
    mkdirSync(folder, { recursive: true });
    writeFileSync(path.join(folder, "settings.json"), JSON.stringify({ schema: 1, data: { theme: "dark", tourSeen: true } }));
    const state = new State(storage);
    expect(await state.load()).toMatchObject({ theme: "dark", tourSeen: true, welcomeSeen: false });
    await state.saveSettings({ welcomeSeen: true });
    await storage.settled();
    expect((await new State(storage).load()).welcomeSeen).toBe(true);
  });
});
