/// <reference types="node" />
import { readdirSync, readFileSync } from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";
import { SHORTCUTS } from "../src/shortcuts";

const load = (language: string) => {
  const dir = path.join(__dirname, "../locales", language);
  const all: Record<string, string> = {};
  for (const file of readdirSync(dir)) {
    for (const [key, value] of Object.entries(JSON.parse(readFileSync(path.join(dir, file), "utf8")) as Record<string, string>)) {
      expect(all, `duplicate key ${key}`).not.toHaveProperty([key]);
      all[key] = value;
    }
  }
  return all;
};

describe("locales", () => {
  const fr = load("fr");
  const en = load("en");

  it("have the same keys, none empty", () => {
    expect(Object.keys(fr).sort()).toEqual(Object.keys(en).sort());
    expect([...Object.values(fr), ...Object.values(en)].every((s) => s.trim())).toBe(true);
  });

  it("use the same placeholders", () => {
    const names = (s: string) => (s.match(/\{\{\w+\}\}/g) ?? []).sort();
    for (const key of Object.keys(fr)) expect(names(fr[key]!), key).toEqual(names(en[key]!));
  });

  it("name every shortcut", () => {
    for (const shortcut of SHORTCUTS) expect(en).toHaveProperty([shortcut.labelKey]);
  });
});
