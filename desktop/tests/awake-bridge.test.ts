// Keeping the computer awake, the local probe, and what the registry does with a resumed session.
import { execFileSync } from "node:child_process";
import { existsSync, mkdirSync, mkdtempSync, readFileSync } from "node:fs";
import http from "node:http";
import https from "node:https";
import type { AddressInfo } from "node:net";
import path from "node:path";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { MAC } from "../src/os";
import type { ClaudeSession } from "@szpshell/core/types";
import { AwakeGuard } from "../src/claude/awake";
import { Registry } from "../src/claude/registry";
import { EventStore } from "../src/claude/store";
import { probe } from "../src/projects/processes";
import { Storage } from "../src/storage";

const base = path.resolve(__dirname, "../../.tmp/unit");
mkdirSync(base, { recursive: true });
const fresh = () => mkdtempSync(path.join(base, "awake-"));

describe("keeping the computer awake", () => {
  let running: number[] = [];
  let started = 0;
  const power = { start: () => (running.push(++started), started), stop: (id: number) => void (running = running.filter((x) => x !== id)) };
  beforeEach(() => {
    vi.useFakeTimers();
    running = [];
    started = 0;
  });
  afterEach(() => vi.useRealTimers());

  it("holds for a night session at work with no window asking, and lets go 2 minutes after", () => {
    const guard = new AwakeGuard(power, 120_000);
    guard.update(false);
    expect(guard.held).toBe(false);
    guard.update(true);
    guard.update(true);
    expect([guard.held, running.length]).toEqual([true, 1]);
    guard.update(false);
    vi.advanceTimersByTime(119_000);
    guard.update(false);
    expect(guard.held).toBe(true);
    vi.advanceTimersByTime(1000);
    expect([guard.held, running]).toEqual([false, []]);
  });

  it("is not taken away by the window while a night session works, nor in its grace period", () => {
    const guard = new AwakeGuard(power, 120_000);
    guard.update(true);
    expect(guard.ask(false)).toBe(true);
    guard.update(false);
    expect(guard.ask(false)).toBe(true);
    vi.advanceTimersByTime(120_000);
    expect(guard.held).toBe(false);
  });

  it("goes on when the work resumes within the grace period", () => {
    const guard = new AwakeGuard(power, 120_000);
    guard.update(true);
    guard.update(false);
    vi.advanceTimersByTime(60_000);
    guard.update(true);
    vi.advanceTimersByTime(600_000);
    expect([guard.held, started]).toEqual([true, 1]);
  });

  it("follows the window when no night session works", () => {
    const guard = new AwakeGuard(power, 120_000);
    expect(guard.ask(true)).toBe(true);
    guard.update(false);
    vi.advanceTimersByTime(600_000);
    expect(guard.held).toBe(true);
    expect(guard.ask(false)).toBe(false);
    guard.ask(true);
    guard.dispose();
    expect(running).toEqual([]);
  });
});

describe("probing a local address", () => {
  const listen = async (server: http.Server | https.Server, host: string) => {
    await new Promise<void>((resolve) => server.listen(0, host, resolve));
    return (server.address() as AddressInfo).port;
  };
  const close = (server: http.Server | https.Server) => {
    server.closeAllConnections();
    server.close();
  };
  // Git for Windows brings openssl, macOS has its own: the self-signed certificate is made for this run only.
  const openssl = MAC ? "/usr/bin/openssl" : [process.env.ProgramFiles, process.env["ProgramFiles(x86)"]].map((root) => path.join(root ?? "", "Git", "usr", "bin", "openssl.exe")).find((f) => existsSync(f));

  it("accepts a self-signed certificate on this computer's addresses", { timeout: 30_000 }, async () => {
    const folder = fresh();
    const [key, cert] = [path.join(folder, "key.pem"), path.join(folder, "cert.pem")];
    execFileSync(openssl!, ["req", "-x509", "-newkey", "rsa:2048", "-nodes", "-keyout", key, "-out", cert, "-days", "1", "-subj", "/CN=localhost"], { stdio: "pipe" });
    const tls = { key: readFileSync(key), cert: readFileSync(cert) };
    for (const [host, name] of [["127.0.0.1", "127.0.0.1"], ["127.0.0.1", "localhost"], ["::1", "[::1]"]] as const) {
      const server = https.createServer(tls, (_request, response) => response.writeHead(302, { location: "https://example.com/" }).end());
      const port = await listen(server, host);
      // A redirect elsewhere counts as an answer and is not followed.
      expect(await probe(`https://${name}:${port}/`), name).toBe(true);
      close(server);
      expect(await probe(`https://${name}:${port}/`), `${name} closed`).toBe(false);
    }
  });

  it("answers for plain http too, and gives up after 1.5 s", async () => {
    const server = http.createServer((_request, response) => response.end());
    expect(await probe(`http://[::1]:${await listen(server, "::1")}/`)).toBe(true);
    close(server);
    const silent = http.createServer(() => undefined);
    const port = await listen(silent, "127.0.0.1");
    const before = Date.now();
    expect(await probe(`https://127.0.0.1:${port}/`)).toBe(false);
    expect(await probe(`http://127.0.0.1:${port}/`)).toBe(false);
    expect(Date.now() - before).toBeLessThan(4000);
    close(silent);
  });

  it.each(["https://example.com/", "http://192.168.1.10/", "https://0.0.0.0/", "https://localhost.example.com/", "https://user:pw@localhost/", "file:///C:/x", "ftp://127.0.0.1/", "nonsense"])("refuses %s", async (address) => {
    expect(await probe(address)).toBe(false);
  });
});

describe("a session that starts again", () => {
  const released: string[] = [];
  const make = (folder = fresh()) => {
    const output = { session: () => undefined, event: () => undefined, limits: () => undefined, release: (id: string) => void released.push(id), discovered: () => undefined };
    return new Registry(new EventStore(folder), new Storage(folder), output);
  };
  const [a, b] = ["t-a", "t-b"];
  const send = (registry: Registry, name: string, terminal: string, extra: Record<string, unknown> = {}, request: string | null = null) =>
    registry.hook({ hook_event_name: name, session_id: "s1", cwd: "C:\\p", ...extra }, terminal, request, terminal);
  const state = (registry: Registry) => registry.get("s1")?.tracked.session.state.value;

  it("moves to the terminal that resumed it, and ignores the late end of the earlier life", () => {
    const registry = make();
    send(registry, "SessionStart", a, { source: "resume" });
    send(registry, "PermissionRequest", a, { tool_name: "Bash", tool_input: { command: "echo 1" } }, "r-1");
    // The same words as before, from another terminal: not a repeat.
    send(registry, "SessionStart", b, { source: "resume" });
    expect(released).toContain("r-1");
    expect([state(registry), registry.get("s1")?.tracked.session.terminalId]).toEqual(["done", b]);
    send(registry, "SessionEnd", a, { reason: "other" });
    expect(state(registry)).toBe("done");
    send(registry, "PermissionRequest", b, { tool_name: "Bash", tool_input: { command: "echo 1" } }, "r-2");
    expect(registry.get("s1")?.tracked.session.pending.map((p) => [p.id, p.answerable])).toEqual([["r-2", true]]);
    send(registry, "SessionEnd", b, { reason: "other" });
    expect(state(registry)).toBe("ended");
  });

  it("stays \"limited\" after a restart of SZPShell", async () => {
    const folder = fresh();
    const first = make(folder);
    first.register("s2", "C:\\p", { source: "limited" }, null);
    await first.flush();
    const second = make(folder);
    await second.load(90);
    expect(second.get("s2")?.tracked.session.source).toBe("limited");
  });
});

describe("a terminal whose session changes (/clear, /resume)", () => {
  const announced: [string, string | null][] = [];
  const make = () => {
    const folder = fresh();
    const output = { session: (s: ClaudeSession) => void announced.push([s.id, s.terminalId]), event: () => undefined, limits: () => undefined, release: () => undefined, discovered: () => undefined };
    return new Registry(new EventStore(folder), new Storage(folder), output);
  };
  const send = (registry: Registry, id: string, name: string, extra: Record<string, unknown> = {}) =>
    registry.hook({ hook_event_name: name, session_id: id, cwd: "C:\\p", ...extra }, "t-a", null, "t-a");
  const terminals = (registry: Registry) => Object.fromEntries(registry.list().map((s) => [s.id, s.terminalId]));

  it("passes to the new record, and says so for the old one", async () => {
    const registry = make();
    send(registry, "old", "SessionStart", { source: "startup" });
    announced.length = 0;
    send(registry, "new", "SessionStart", { source: "clear" });
    expect(terminals(registry)).toEqual({ old: null, new: "t-a" });
    expect(announced).toContainEqual(["old", null]);
    // The old session's end arrives late: it does not take the terminal back.
    send(registry, "old", "SessionEnd", { reason: "clear" });
    expect(terminals(registry)).toEqual({ old: null, new: "t-a" });
    registry.statusLine({ session_id: "old", cwd: "C:\\p" }, "t-a");
    send(registry, "new", "SessionEnd", { reason: "other" });
    send(registry, "old", "SessionStart", { source: "resume" });
    expect(terminals(registry)).toEqual({ old: "t-a", new: null });
    await registry.flush();
  });
});
