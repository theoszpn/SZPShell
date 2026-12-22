// The local server Claude Code's hooks talk to (SPEC 8.2). 127.0.0.1 only, one secret per run,
// two routes, nothing else. A permission request is held open until the card answers it or the
// session moves on; every other way out sends an empty answer, which decides nothing: the dialog in
// the terminal keeps waiting.
import { createHash, randomUUID, timingSafeEqual } from "node:crypto";
import http from "node:http";
import type { AddressInfo } from "node:net";
import type { PermissionAnswer } from "@szpshell/core/api";

export const HOOK_LIMIT = 1_000_000;
export const STATUS_LIMIT = 256_000;

export type Message = Record<string, unknown>;

export interface BridgeHandlers {
  /** `requestId` is set for a permission request the server now holds. */
  hook(message: Message, terminal: string | null, requestId: string | null): void;
  /** Returns the text to show as the status line. */
  statusLine(message: Message, terminal: string | null): Promise<string>;
  /** The program that waited for a held request is gone. */
  abandoned(requestId: string): void;
}

const digest = (text: string) => createHash("sha256").update(text).digest();

function refuse(response: http.ServerResponse, status: number): void {
  response.writeHead(status, { "content-length": "0", connection: "close" }).end();
}

function empty(response: http.ServerResponse): void {
  response.writeHead(200, { "content-length": "0" }).end();
}

function reply(response: http.ServerResponse, type: string, body: string): void {
  response.writeHead(200, { "content-type": type, "content-length": String(Buffer.byteLength(body)) }).end(body);
}

export class BridgeServer {
  private readonly server: http.Server;
  private readonly held = new Map<string, http.ServerResponse>();
  private readonly secret: Buffer;
  private port = 0;
  private closed = false;

  constructor(
    token: string,
    private readonly handlers: BridgeHandlers,
  ) {
    this.secret = digest(token);
    this.server = http.createServer((request, response) => this.receive(request, response));
    // Only the time to receive a request is limited; an answer may take hours.
    this.server.requestTimeout = 30_000;
    this.server.timeout = 0;
  }

  listen(): Promise<number> {
    return new Promise((resolve, reject) => {
      this.server.once("error", reject);
      this.server.listen(0, "127.0.0.1", () => {
        this.port = (this.server.address() as AddressInfo).port;
        this.server.on("error", (error) => console.error("bridge:", error.message));
        resolve(this.port);
      });
    });
  }

  private receive(request: http.IncomingMessage, response: http.ServerResponse): void {
    request.on("error", () => undefined);
    response.on("error", () => undefined);
    const no = (status: number) => {
      request.resume();
      refuse(response, status);
    };
    const { headers } = request;
    if (headers.host !== `127.0.0.1:${this.port}` || headers.origin !== undefined) return no(403);
    const token = headers["x-szp-token"];
    if (typeof token !== "string" || !timingSafeEqual(digest(token), this.secret)) return no(403);
    const match = /^\/(hook|statusline)(?:\?t=(t-[0-9a-f-]{36}))?$/.exec(request.url ?? "");
    if (request.method !== "POST" || !match) return no(404);
    if (!(headers["content-type"] ?? "").startsWith("application/json")) return no(403);
    const route = match[1]!;
    const terminal = match[2] ?? null;
    const limit = route === "hook" ? HOOK_LIMIT : STATUS_LIMIT;
    if (Number(headers["content-length"]) > limit) return no(413);

    const chunks: Buffer[] = [];
    let size = 0;
    request.on("data", (chunk: Buffer) => {
      size += chunk.length;
      if (size > limit) {
        chunks.length = 0;
        if (!response.headersSent) refuse(response, 413);
      } else chunks.push(chunk);
    });
    request.on("end", () => {
      if (response.headersSent) return;
      let message: unknown;
      try {
        message = JSON.parse(Buffer.concat(chunks).toString("utf8"));
      } catch {
        return refuse(response, 403);
      }
      if (typeof message !== "object" || message === null || Array.isArray(message)) return refuse(response, 403);
      this.dispatch(route, message as Message, terminal, response);
    });
  }

  private dispatch(route: string, message: Message, terminal: string | null, response: http.ServerResponse): void {
    const guard = (work: () => void) => {
      try {
        work();
      } catch (error) {
        console.error("bridge:", error instanceof Error ? error.message : error);
      }
    };
    if (route === "statusline") {
      this.handlers
        .statusLine(message, terminal)
        .catch(() => "")
        .then((text) => reply(response, "text/plain; charset=utf-8", text));
    } else if (message.hook_event_name !== "PermissionRequest") {
      // Answered before anything is done with it: a hook never waits for SZPShell.
      empty(response);
      setImmediate(() => guard(() => this.handlers.hook(message, terminal, null)));
    } else if (this.closed) empty(response);
    else {
      const id = `r-${randomUUID()}`;
      this.held.set(id, response);
      response.on("close", () => {
        if (this.held.delete(id)) guard(() => this.handlers.abandoned(id));
      });
      // In the same queue as the events, so that their order is kept.
      setImmediate(() => {
        try {
          this.handlers.hook(message, terminal, id);
        } catch (error) {
          console.error("bridge:", error instanceof Error ? error.message : error);
          this.release(id);
        }
      });
    }
  }

  private take(id: string): http.ServerResponse | null {
    const response = this.held.get(id);
    this.held.delete(id);
    return response && !response.destroyed && response.socket && !response.socket.destroyed ? response : null;
  }

  holds(id: string): boolean {
    return this.held.has(id);
  }

  /** The only way anything is ever allowed. False when nobody waits for this answer any more. */
  answer(id: string, answer: PermissionAnswer): boolean {
    const response = this.take(id);
    if (!response) return false;
    const decision =
      answer.behavior === "allow"
        ? { behavior: "allow" }
        : answer.behavior === "deny"
          ? { behavior: "deny", ...(answer.message ? { message: answer.message } : {}) }
          : null;
    if (!decision) {
      empty(response);
      return false;
    }
    reply(response, "application/json", JSON.stringify({ hookSpecificOutput: { hookEventName: "PermissionRequest", decision } }));
    return true;
  }

  /** Lets go of a held request without deciding anything. */
  release(id: string): void {
    const response = this.take(id);
    if (response) empty(response);
  }

  releaseAll(): void {
    for (const id of [...this.held.keys()]) this.release(id);
  }

  async close(): Promise<void> {
    this.closed = true;
    this.releaseAll();
    const gone = new Promise<void>((resolve) => this.server.close(() => resolve()));
    this.server.closeIdleConnections();
    const force = setTimeout(() => this.server.closeAllConnections(), 500);
    await gone;
    clearTimeout(force);
  }
}
