import { describe, expect, it } from "vitest";
import { isRunnable } from "../src/runnable";
import * as check from "../src/validate";
import { MAC } from "../src/os";

describe.runIf(MAC)("paths on macOS", () => {
  it("accepts absolute paths, normalised, and nothing else", () => {
    expect(check.localPath("/Users/ada/a/../b")).toBe("/Users/ada/b");
    for (const bad of ["a/b", "../x", "~/x", "//server/share", "/net/host/x", "/a\nb", "/a\0", "C:\\x", "", 4, null]) {
      expect(() => check.localPath(bad), String(bad)).toThrow(check.InvalidArgument);
    }
  });
});

describe.runIf(!MAC)("paths", () => {
  it("accepts local absolute paths and WSL, normalised", () => {
    expect(check.localPath("C:/work/a/../b")).toBe("C:\\work\\b");
    expect(check.localPath("\\\\wsl.localhost\\Ubuntu\\home")).toBe("\\\\wsl.localhost\\Ubuntu\\home");
  });
  it("refuses relative, network, device and stream paths", () => {
    for (const bad of ["a\\b", "..\\x", "C:x", "\\\\server\\share\\f", "//server/share", "\\\\?\\C:\\x", "\\\\.\\pipe\\x", "C:\\a.txt:evil", "C:\\a\nb", "C:\\a\0", "", 4, null]) {
      expect(() => check.localPath(bad), String(bad)).toThrow(check.InvalidArgument);
    }
  });
});

describe("opening", () => {
  it("refuses anything that could run", () => {
    for (const name of ["a.exe", "a.BAT", "a.cmd", "a.ps1", "a.vbs", "a.js", "a.msi", "a.lnk", "a.com", "a.scr", "a.py", "a.sh", "a.exe.", "a.exe  ", "a.txt.cmd"]) {
      expect(isRunnable(`C:\\x\\${name}`), name).toBe(true);
    }
    for (const name of ["a.txt", "a.md", "a.png", "a.ts", "a.json", "Makefile", "a.pdf"]) expect(isRunnable(`C:\\x\\${name}`), name).toBe(false);
  });
  it("opens only web addresses", () => {
    expect(check.httpUrl("https://example.com/a")).toBe("https://example.com/a");
    for (const bad of ["file:///c:/x", "javascript:alert(1)", "ms-settings:power", "example.com", ""]) expect(() => check.httpUrl(bad), bad).toThrow();
  });
});

describe("arguments", () => {
  it("checks ids and sizes", () => {
    expect(() => check.terminalId("t-1")).toThrow();
    expect(check.terminalId("t-12345678-1234-1234-1234-123456789012")).toBeTruthy();
    for (const bad of [1, 1001, 2.5, "80", Number.NaN]) expect(() => check.size(bad, "cols"), String(bad)).toThrow();
    expect(check.input("\0", "data")).toBe("\0");
    expect(() => check.input("x".repeat(check.MAX_INPUT + 1), "data")).toThrow();
  });
  it("checks the options of a new terminal", () => {
    expect(check.createOptions({ profileId: "cmd", cols: 80, rows: 24, cwd: null, extra: 1 })).toEqual({ profileId: "cmd", cols: 80, rows: 24, cwd: null });
    expect(() => check.createOptions({ profileId: "cmd", cols: 80, rows: 24, cwd: "\\\\evil\\x" })).toThrow();
    expect(() => check.createOptions(null)).toThrow();
  });
});

describe("settings", () => {
  it("keeps each good field and the old value of each bad one", () => {
    const merged = check.mergeSettings(check.DEFAULT_SETTINGS, {
      theme: "dark",
      terminalFontSize: 999,
      terminalFont: "x; } body {",
      shortcuts: { palette: "Ctrl+Shift+P" },
      startFolder: "\\\\server\\share",
      schema: 99,
      unknown: true,
    });
    expect(merged).toEqual({ ...check.DEFAULT_SETTINGS, theme: "dark", shortcuts: { palette: "Ctrl+Shift+P" } });
  });
  it("accepts only a boolean for welcomeSeen", () => {
    expect(check.DEFAULT_SETTINGS.welcomeSeen).toBe(false);
    const seen = check.mergeSettings(check.DEFAULT_SETTINGS, { welcomeSeen: true });
    expect(seen.welcomeSeen).toBe(true);
    for (const bad of ["false", 0, null, {}]) expect(check.mergeSettings(seen, { welcomeSeen: bad }).welcomeSeen).toBe(true);
  });
  it("cannot be used to change prototypes", () => {
    const merged = check.mergeSettings(check.DEFAULT_SETTINGS, JSON.parse('{"shortcuts":{"__proto__":"x"}}'));
    expect(Object.getPrototypeOf(merged.shortcuts)).toBe(Object.prototype);
  });
});

describe("layouts and lists", () => {
  const pane = { type: "pane", pane: { id: "p", profileId: "cmd", kind: "cmd", cwd: "\\\\evil\\s", title: null, claudeSessionId: null, lastCommand: "dir", mode: null } };
  it("accepts a layout and forgets a folder that is not local", () => {
    const ws = check.workspace({ id: "w", name: "One", root: pane, activePaneId: "p", maximizedPaneId: null });
    expect(ws.root).toMatchObject({ pane: { cwd: null, lastCommand: "dir" } });
  });
  it("refuses a layout that is too deep or inconsistent", () => {
    let deep: unknown = pane;
    for (let i = 0; i < 20; i++) deep = { type: "split", id: "s", direction: "row", sizes: [1], children: [deep] };
    expect(() => check.workspace({ id: "w", name: "", root: deep })).toThrow();
    expect(() => check.workspace({ id: "w", name: "", root: { type: "split", id: "s", direction: "row", sizes: [], children: [pane] } })).toThrow();
  });
  it("refuses an SSH host that ssh would read as an option", () => {
    const host = { id: "h", name: "Pi", host: "-oProxyCommand=x", user: "ada", port: 22, keyFile: null, integration: false };
    expect(() => check.sshHosts([host])).toThrow();
    expect(check.sshHosts([{ ...host, host: "raspberrypi.local" }])).toHaveLength(1);
  });
});

describe("serial, ssh and project arguments", () => {
  const serial = { path: "COM3", baudRate: 115200, lineEnding: "lf", timestamps: false, reconnect: true };
  const base = { cols: 80, rows: 24 };
  it("accepts a COM port only, with its own profile", () => {
    expect(check.createOptions({ ...base, profileId: "serial", serial }).serial).toEqual(serial);
    for (const bad of ["\\\\.\\pipe\\x", "C:\\file", "COM0", "/dev/tty"]) expect(() => check.serialOptions({ ...serial, path: bad })).toThrow();
    expect(() => check.createOptions({ ...base, profileId: "powershell", serial })).toThrow();
    expect(() => check.createOptions({ ...base, profileId: "ssh" })).toThrow();
    expect(check.createOptions({ ...base, profileId: "ssh", sshHostId: "h1" }).sshHostId).toBe("h1");
  });
  it("refuses a user or host that could carry a command", () => {
    const host = { id: "h", name: "Pi", host: "pi.local", user: "ada", port: 22, keyFile: null, integration: true };
    for (const bad of [{ user: "a;b" }, { user: "-l" }, { host: "a$(b)" }, { host: "a b" }]) expect(() => check.sshHosts([{ ...host, ...bad }])).toThrow();
  });
  it("refuses a project action that climbs out or hides a second line", () => {
    const action = { id: "a", label: "dev", command: "npm run dev", role: "start", cwd: "", reason: { key: "k", detail: "d" }, source: "user", hidden: false, confirmed: false };
    const project = { id: "p-1", path: MAC ? "/Users/ada/demo" : "C:\\Projets\\demo", name: "demo", types: ["node"], packageManager: "npm", pythonEnv: null, detected: [], chosen: [action], groups: [], mainActionId: null, addedAt: 1 };
    expect(check.project(project).chosen).toEqual([action]);
    expect(() => check.project({ ...project, chosen: [{ ...action, command: "npm run dev\nwhoami" }] })).toThrow();
    expect(() => check.project({ ...project, chosen: [{ ...action, cwd: "..\\ailleurs" }] })).toThrow();
    expect(() => check.project({ ...project, path: MAC ? "//serveur/partage" : "\\\\serveur\\partage" })).toThrow();
  });
  it("validates a global shortcut and never accepts Ctrl+Alt", () => {
    expect(check.accelerator("Ctrl+Shift+Space")).toBe("Control+Shift+Space");
    for (const bad of ["Ctrl+Alt+T", "Shift+A", "A", "Space", "Ctrl+Ctrl+A", "Ctrl+Nope", ""]) expect(check.accelerator(bad)).toBeNull();
  });
});
