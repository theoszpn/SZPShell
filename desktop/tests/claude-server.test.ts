import http from "node:http";
import { afterEach, describe, expect, it } from "vitest";
import { BridgeServer, type Message } from "../src/claude/server";

const TOKEN = "t".repeat(64);
let server: BridgeServer | null = null;

async function open() {
  const held: string[] = [];
  const seen: Message[] = [];
  const abandoned: string[] = [];
  server = new BridgeServer(TOKEN, {
    hook: (message, _terminal, requestId) => {
      seen.push(message);
      if (requestId) held.push(requestId);
    },
    statusLine: async () => "my status",
    abandoned: (id) => abandoned.push(id),
  });
  const port = await server.listen();
  return { server, port, held, seen, abandoned };
}

interface Options {
  method?: string;
  path?: string;
  headers?: Record<string, string>;
  body?: string;
  token?: string;
}

function send(port: number, o: Options = {}) {
  let request!: http.ClientRequest;
  const answer = new Promise<{ status: number; body: string; headers: http.IncomingHttpHeaders }>((resolve, reject) => {
    request = http.request(
      {
        host: "127.0.0.1",
        port,
        method: o.method ?? "POST",
        path: o.path ?? "/hook",
        agent: false,
        headers: { "content-type": "application/json", "x-szp-token": o.token ?? TOKEN, ...o.headers },
      },
      (response) => {
        let body = "";
        response.on("data", (d) => (body += d));
        response.on("end", () => resolve({ status: response.statusCode!, body, headers: response.headers }));
      },
    );
    request.on("error", reject);
    request.end(o.method === "GET" ? undefined : (o.body ?? '{"hook_event_name":"Stop"}'));
  });
  return { request, answer };
}

const until = async (test: () => boolean) => {
  for (let i = 0; i < 400 && !test(); i++) await new Promise((r) => setTimeout(r, 5));
  expect(test()).toBe(true);
};
const ask = '{"hook_event_name":"PermissionRequest"}';

afterEach(async () => {
  await server?.close();
  server = null;
});

describe("bridge server", () => {
  it("answers an informative hook at once with nothing, and no CORS header", async () => {
    const s = await open();
    const r = await send(s.port).answer;
    expect([r.status, r.body]).toEqual([200, ""]);
    expect(Object.keys(r.headers).filter((h) => h.startsWith("access-control"))).toEqual([]);
    await until(() => s.seen.length === 1);
    expect((await send(s.port, { path: "/statusline", body: "{}" }).answer).body).toBe("my status");
  });

  it.each<[string, Options, number]>([
    ["a wrong token", { token: "x".repeat(64) }, 403],
    ["a short token", { token: "x" }, 403],
    ["a wrong host", { headers: { host: "localhost:1" } }, 403],
    ["an origin", { headers: { origin: "http://example.org" } }, 403],
    ["a null origin", { headers: { origin: "null" } }, 403],
    ["an unknown route", { path: "/other" }, 404],
    ["a made-up terminal", { path: "/hook?t=../../x" }, 404],
    ["a GET", { method: "GET" }, 404],
    ["another content type", { headers: { "content-type": "text/plain" } }, 403],
    ["broken JSON", { body: "{" }, 403],
    ["a JSON array", { body: "[1]" }, 403],
    ["a big hook", { body: JSON.stringify({ a: "x".repeat(1_100_000) }) }, 413],
    ["a big status line", { path: "/statusline", body: JSON.stringify({ a: "x".repeat(300_000) }) }, 413],
  ])("refuses %s with an empty body", async (_name, options, status) => {
    const s = await open();
    const r = await send(s.port, options).answer.catch(() => ({ status, body: "" }));
    expect([r.status, r.body]).toEqual([status, ""]);
    expect(s.seen).toEqual([]);
  });

  it("holds a permission request and allows it only once", async () => {
    const s = await open();
    const { answer } = send(s.port, { body: ask });
    await until(() => s.held.length === 1);
    expect(s.server.answer("r-unknown", { behavior: "allow" })).toBe(false);
    expect(s.server.answer(s.held[0]!, { behavior: "allow" })).toBe(true);
    expect(s.server.answer(s.held[0]!, { behavior: "allow" })).toBe(false);
    expect(JSON.parse((await answer).body)).toEqual({ hookSpecificOutput: { hookEventName: "PermissionRequest", decision: { behavior: "allow" } } });
  });

  it("denies with the message, and never allows for anything else", async () => {
    const s = await open();
    const first = send(s.port, { body: ask });
    await until(() => s.held.length === 1);
    s.server.answer(s.held[0]!, { behavior: "deny", message: "not now" });
    expect(JSON.parse((await first.answer).body).hookSpecificOutput.decision).toEqual({ behavior: "deny", message: "not now" });
    const second = send(s.port, { body: ask });
    await until(() => s.held.length === 2);
    expect(s.server.answer(s.held[1]!, { behavior: "yes" } as never)).toBe(false);
    expect((await second.answer).body).toBe("");
  });

  it("releases empty, and refuses an answer afterwards", async () => {
    const s = await open();
    const { answer } = send(s.port, { body: ask });
    await until(() => s.held.length === 1);
    s.server.release(s.held[0]!);
    expect((await answer).body).toBe("");
    expect(s.server.answer(s.held[0]!, { behavior: "allow" })).toBe(false);
  });

  it("releases every held request empty when it closes", async () => {
    const s = await open();
    const all = [send(s.port, { body: ask }), send(s.port, { body: ask })];
    await until(() => s.held.length === 2);
    await s.server.close();
    server = null;
    for (const { answer } of all) expect((await answer).body).toBe("");
    expect(s.server.answer(s.held[0]!, { behavior: "allow" })).toBe(false);
  });

  it("notices a caller that gave up", async () => {
    const s = await open();
    const { request, answer } = send(s.port, { body: ask });
    answer.catch(() => undefined);
    await until(() => s.held.length === 1);
    request.destroy();
    await until(() => s.abandoned.length === 1);
    expect(s.server.answer(s.held[0]!, { behavior: "allow" })).toBe(false);
  });
});
