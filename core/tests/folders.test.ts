import { describe, expect, it } from "vitest";
import { findFolders, fold, isSkippedFolder, prepareFolders, withinOneEdit, type FolderRecord } from "../src/folders/rank";

const NOW = 1_800_000_000_000;
const rec = (path: string, source: FolderRecord["source"] = "index", uses = 0, lastUsed = 0): FolderRecord => ({ path, source, uses, lastUsed });
const index = prepareFolders([
  rec("C:\\SZPFlow", "project", 12, NOW - 3_600_000),
  rec("C:\\SZPMath", "project", 30, NOW - 86_400_000),
  rec("C:\\SZPMath\\docs"),
  rec("C:\\Projets\\meteo", "visited", 4, NOW - 7 * 86_400_000),
  rec("C:\\Projets\\météo-archive"),
  rec("C:\\Users\\sam\\Documents"),
  rec("C:\\Users\\sam\\Documents\\Études\\Mathématiques"),
  rec("C:\\Users\\sam\\Downloads"),
  rec("C:\\Projets\\flow-demo"),
  rec("D:\\Musique\\Été 2026", "pinned"),
]);
const paths = (q: string, n = 5) => findFolders(index, q, n, NOW).map((h) => h.path);

describe("folder jump", () => {
  it("finds by part of a name", () => {
    expect(paths("szpfl")[0]).toBe("C:\\SZPFlow");
    expect(paths("szp").slice(0, 2).sort()).toEqual(["C:\\SZPFlow", "C:\\SZPMath"]);
  });
  it("uses every word, across the path", () => {
    expect(paths("math doc")[0]).toBe("C:\\SZPMath\\docs");
  });
  it("ignores accents both ways", () => {
    expect(paths("meteo")).toEqual(expect.arrayContaining(["C:\\Projets\\meteo", "C:\\Projets\\météo-archive"]));
    expect(paths("été")[0]).toBe("D:\\Musique\\Été 2026");
    expect(paths("mathematiques")[0]).toBe("C:\\Users\\sam\\Documents\\Études\\Mathématiques");
  });
  it("tolerates one typing error", () => {
    expect(paths("docuemnts")[0]).toBe("C:\\Users\\sam\\Documents");
    expect(paths("downlods")[0]).toBe("C:\\Users\\sam\\Downloads");
    expect(paths("zzzz")).toEqual([]);
  });
  it("ranks used folders first", () => {
    expect(paths("szpm")[0]).toBe("C:\\SZPMath");
    expect(paths("meteo")[0]).toBe("C:\\Projets\\meteo");
  });
  it("returns nothing for an empty query and respects the limit", () => {
    expect(paths("")).toEqual([]);
    expect(paths("s", 2)).toHaveLength(2);
  });
  it("answers in under 100 ms on 50,000 folders", () => {
    const many: FolderRecord[] = [];
    for (let i = 0; i < 50000; i++) many.push(rec(`C:\\data\\group${i % 300}\\projet-${i}-${(i * 7919) % 1000}`));
    many.push(rec("C:\\data\\cible-unique"));
    const big = prepareFolders(many);
    const t0 = performance.now();
    const hits = findFolders(big, "cible uniq", 10, NOW);
    const typo = findFolders(big, "cibel", 10, NOW);
    const ms = (performance.now() - t0) / 2;
    expect(hits[0]!.path).toBe("C:\\data\\cible-unique");
    expect(typo[0]!.path).toBe("C:\\data\\cible-unique");
    expect(ms).toBeLessThan(100);
  });
});

describe("helpers", () => {
  it("folds accents and case", () => {
    expect(fold("Études Été")).toBe("etudes ete");
  });
  it("accepts one edit", () => {
    expect(withinOneEdit("docuemnts", "documents")).toBe(true);
    expect(withinOneEdit("abc", "abcd")).toBe(true);
    expect(withinOneEdit("abc", "axc")).toBe(true);
    expect(withinOneEdit("abc", "xyz")).toBe(false);
    expect(withinOneEdit("abcd", "ab")).toBe(false);
  });
  it("skips system and dependency folders", () => {
    for (const n of ["node_modules", "Windows", "$Recycle.Bin", ".git", "AppData", "Program Files"]) expect(isSkippedFolder(n)).toBe(true);
    for (const n of ["Projets", "src", "Documents", ".github"]) expect(isSkippedFolder(n)).toBe(false);
  });
});
