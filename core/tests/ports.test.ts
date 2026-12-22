import { describe, expect, it } from "vitest";
import { isSystemProcess, parseListeners, parseProcessFacts } from "../src/projects/ports";

// Shaped like `netstat -ano`, with invented addresses and process numbers.
const NETSTAT = `
Connexions actives

  Proto  Adresse locale         Adresse distante       État            PID
  TCP    0.0.0.0:135            0.0.0.0:0              LISTENING       1200
  TCP    127.0.0.1:5173         0.0.0.0:0              LISTENING       4242
  TCP    127.0.0.1:5173         127.0.0.1:51000        ESTABLISHED     4242
  TCP    127.0.0.1:51000        127.0.0.1:5173         ESTABLISHED     777
  TCP    [::1]:8000             [::]:0                 LISTENING       99
  TCP    0.0.0.0:15173          0.0.0.0:0              LISTENING       31
  UDP    0.0.0.0:5173           *:*                                    55
`;

describe("parseListeners", () => {
  it("finds only the listener of that exact port", () => {
    expect(parseListeners(NETSTAT, 5173)).toEqual([{ pid: 4242, address: "127.0.0.1" }]);
    expect(parseListeners(NETSTAT, 8000)).toEqual([{ pid: 99, address: "[::1]" }]);
    expect(parseListeners(NETSTAT, 51000)).toEqual([]);
    expect(parseListeners("garbage\r\n", 80)).toEqual([]);
  });
});

describe("isSystemProcess", () => {
  const mine = { name: "node", path: "C:\\Tools\\node.exe", startedAt: 1, owner: "Camille" };
  const system = (pid: number, facts: Partial<typeof mine> | Record<string, null>) => isSystemProcess(pid, { ...mine, ...facts }, "camille", "C:\\Windows");
  it("allows only a known program of the current user", () => {
    expect(system(4242, {})).toBe(false);
    expect(system(4, {})).toBe(true);
    expect(system(0, {})).toBe(true);
    expect(system(50, { owner: "SYSTEM" })).toBe(true);
    expect(system(50, { owner: null })).toBe(true);
    expect(system(50, { path: null })).toBe(true);
    expect(system(50, { path: "c:\\windows\\System32\\thing.exe" })).toBe(true);
    expect(system(50, { name: "svchost" })).toBe(true);
  });
});

describe("parseProcessFacts", () => {
  it("tolerates anything", () => {
    expect(parseProcessFacts('\uFEFF{"name":"node","owner":"Camille","extra":1}\r\n')).toEqual({ name: "node", path: null, startedAt: null, owner: "Camille" });
    expect(parseProcessFacts("Get-Process : nope")).toEqual({ name: null, path: null, startedAt: null, owner: null });
  });
});
