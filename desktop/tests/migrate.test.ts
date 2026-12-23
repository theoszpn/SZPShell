// The one-time copy of an earlier build's data. Everything here is invented and under .tmp/.
import { existsSync, mkdirSync, mkdtempSync, readFileSync, writeFileSync } from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";
import { MARKER, copyEarlierData } from "../src/migrate";

const base = path.resolve(__dirname, "..", "..", ".tmp", "desktop-unit");
mkdirSync(base, { recursive: true });

function folders(old: Record<string, string>, current: Record<string, string> = {}) {
  const root = mkdtempSync(path.join(base, "migrate-"));
  const from = path.join(root, "@szpshell", "desktop");
  const to = path.join(root, "SZPShell");
  for (const [folder, files] of [[from, old], [to, current]] as const) {
    for (const [name, text] of Object.entries(files)) {
      mkdirSync(path.dirname(path.join(folder, name)), { recursive: true });
      writeFileSync(path.join(folder, name), text);
    }
  }
  return { from, to };
}
const text = (folder: string, name: string) => readFileSync(path.join(folder, name), "utf8");

const OLD = {
  "settings.json": "s",
  "commands.json": "c",
  "projects.json": "p",
  "workspaces.json": "w",
  "claude-events/sessions.json": "i",
  "claude-events/a.jsonl": "e",
  "images/image-1.png": "png",
  "Cache/data_0": "chromium",
  "bridge/hdr.txt": "token",
  "Preferences": "chromium",
};

describe("data of an earlier build", () => {
  it("copies what SZPShell stored, leaves the rest and keeps the old folder", async () => {
    const { from, to } = folders(OLD);
    expect(await copyEarlierData(from, to)).toEqual({ files: 7, failed: [] });
    for (const name of ["settings.json", "commands.json", "projects.json", "workspaces.json", "claude-events/sessions.json", "claude-events/a.jsonl", "images/image-1.png"]) {
      expect(text(to, name), name).toBe(OLD[name as keyof typeof OLD]);
    }
    for (const name of ["Cache", "bridge", "Preferences"]) expect(existsSync(path.join(to, name)), name).toBe(false);
    for (const [name, value] of Object.entries(OLD)) expect(text(from, name)).toBe(value);
  });

  it("never repeats, even when the new settings are gone", async () => {
    const { from, to } = folders({ "commands.json": "c" });
    await copyEarlierData(from, to);
    writeFileSync(path.join(from, "history.json"), "h");
    expect(existsSync(path.join(to, MARKER))).toBe(true);
    expect(await copyEarlierData(from, to)).toBeNull();
    expect(existsSync(path.join(to, "history.json"))).toBe(false);
  });

  it("fills in what a new folder already in use lacks, and replaces nothing it holds", async () => {
    const { from, to } = folders(OLD, { "settings.json": "new" });
    expect(await copyEarlierData(from, to)).not.toBeNull();
    expect(text(to, "settings.json")).toBe("new");
    expect(existsSync(path.join(to, "commands.json"))).toBe(true);
    expect(existsSync(path.join(to, MARKER))).toBe(true);
  });

  it("does nothing without an old folder", async () => {
    const { from, to } = folders({});
    expect(await copyEarlierData(from, to)).toBeNull();
    expect(existsSync(to)).toBe(false);
  });

  it("keeps a file the new folder already has", async () => {
    const { from, to } = folders(OLD, { "commands.json": "newer" });
    await copyEarlierData(from, to);
    expect(text(to, "commands.json")).toBe("newer");
    expect(text(to, "projects.json")).toBe("p");
  });

  it("goes on past what cannot be copied, and says which", async () => {
    // A folder where a file should be: copying it fails.
    const { from, to } = folders({ "settings.json": "s", "history.json/inside": "x", "projects.json": "p" });
    const result = await copyEarlierData(from, to);
    expect(result).toEqual({ files: 2, failed: ["history.json"] });
    expect(text(to, "settings.json")).toBe("s");
    expect(existsSync(path.join(to, MARKER))).toBe(true);
  });
});
