// A Claude session whose terminal cannot be made leaves no card that stays "starting".
import { mkdirSync, mkdtempSync, writeFileSync } from "node:fs";
import path from "node:path";
import type { ClaudeSession, NewSessionOptions, TerminalInfo } from "@szpshell/core/types";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { ClaudeBridge } from "../src/claude/bridge";
import type { Registry } from "../src/claude/registry";

const base = path.resolve(__dirname, "../../.tmp/unit");
mkdirSync(base, { recursive: true });

describe("a session whose program cannot be started", () => {
  let folder: string;
  let bridge: ClaudeBridge;
  let registry: Registry;
  let fails: boolean;
  let held: number;
  let seen: ClaudeSession[];
  const options = (more: Partial<NewSessionOptions> = {}) => ({ folder, night: true, ...more }) as NewSessionOptions;
  const start = (more?: Partial<NewSessionOptions>) => bridge.startSession(options(more), 80, 24, null);

  beforeEach(() => {
    folder = mkdtempSync(path.join(base, "start-"));
    // Only has to exist: the terminal that would run it is a stub.
    const program = path.join(folder, "claude.exe");
    writeFileSync(program, "");
    vi.stubEnv("SZPSHELL_TEST", "1");
    vi.stubEnv("SZPSHELL_CLAUDE_BIN", program);
    fails = true;
    held = 0;
    seen = [];
    bridge = new ClaudeBridge({
      userData: folder,
      home: { home: folder, claude: null, claudeJson: null, localAppData: null },
      settings: () => ({ claudeBridge: { enabled: true, keepDays: 30, wrapTypedClaude: true }, claudeDefaults: {} }) as never,
      saveSettings: async () => undefined,
      createTerminal: async () => {
        // The card exists by now.
        if (fails) throw new Error("folder-not-found");
        return { id: "t" } as TerminalInfo;
      },
      write: () => undefined,
      setClaudeSession: () => undefined,
      emit: { session: (s) => void seen.push(structuredClone(s)), event: () => undefined, limits: () => undefined },
      power: { onBattery: () => false, start: () => ++held, stop: () => void --held },
    });
    registry = (bridge as unknown as { registry: Registry }).registry;
  });
  afterEach(async () => {
    await registry.flush();
    vi.unstubAllEnvs();
  });

  it("shows a new one as ended with the error, removable, and holds nothing", async () => {
    await expect(start()).rejects.toThrow("folder-not-found");
    expect(seen.map((s) => s.state.value)).toEqual(["starting", "ended"]);
    const last = seen.at(-1)!;
    expect([last.lastError, last.terminalId, last.endedAt === null]).toEqual(["folder-not-found", null, false]);
    expect(registry.list().map((s) => s.state.value)).toEqual(["ended"]);
    expect([held, bridge.nightSessions()]).toEqual([0, 0]);
    expect(await bridge.remove(last.id)).toBe(true);
    expect(registry.list()).toEqual([]);
  });

  it("puts back the old card when a resume fails", async () => {
    fails = false;
    await start({ night: false });
    const id = seen[0]!.id;
    registry.gone(id, false);
    const old = structuredClone(registry.get(id));
    seen = [];
    fails = true;
    await expect(start({ resumeId: id })).rejects.toThrow("folder-not-found");
    expect(registry.get(id)).toEqual(old);
    expect(seen.at(-1)).toEqual(old!.tracked.session);
    expect(held).toBe(0);
  });

  it("puts back a session seen from outside", async () => {
    const outside = { id: "11111111-1111-4111-8111-111111111111", state: { value: "ended", updatedAt: 1 } } as ClaudeSession;
    const map = (bridge as unknown as { outside: Map<string, ClaudeSession> }).outside;
    map.set(outside.id, outside);
    await expect(start({ resumeId: outside.id })).rejects.toThrow();
    expect([map.get(outside.id), registry.get(outside.id), seen.at(-1), held]).toEqual([outside, null, outside, 0]);
  });

  it("keeps the computer awake for another night session that works", async () => {
    fails = false;
    await start();
    const terminals = held;
    fails = true;
    await expect(start()).rejects.toThrow();
    expect([terminals, held, bridge.nightSessions()]).toEqual([1, 1, 1]);
    // Ends the first one, so that its timer does not outlive the test.
    (bridge as unknown as { awake: { dispose(): void } }).awake.dispose();
  });
});
