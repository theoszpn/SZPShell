// The host's copy of a screen is emptied with the window's, so that a reload does not bring it back.
import type { TerminalSnapshot } from "@szpshell/core/api";
import type * as NodePty from "node-pty";
import { describe, expect, it } from "vitest";
import { Session, type SessionOwner } from "../src/host/session";
import type { HostConfig } from "../src/hostProtocol";

describe("clearing a terminal", () => {
  it("forgets the screen and scrollback the host keeps, and keeps the line at the cursor", async () => {
    let output: (data: string) => void = () => undefined;
    // No program: the test plays the pty.
    const pty = {
      spawn: () => ({
        pid: 1,
        onData: (listener: (data: string) => void) => void (output = listener),
        onExit: () => undefined,
        write: () => undefined,
        resize: () => undefined,
        pause: () => undefined,
        resume: () => undefined,
        kill: () => undefined,
      }),
    } as unknown as typeof NodePty;
    const config = { integrationDir: "missing", scrollback: 1000, notifications: false, home: ".", nativeDir: "." } as HostConfig;
    const owner: SessionOwner = { config: () => config, data: () => undefined, info: () => undefined };
    const session = new Session(
      { id: "t-1", shell: { profile: { id: "zsh", kind: "zsh", label: "zsh" }, executable: "/bin/zsh" }, cwd: ".", cols: 80, rows: 5, mode: "improved", paneId: null, title: "zsh", pty },
      owner,
    );
    const screen = () => new Promise<string>((resolve) => session.attach("r", (_id, snapshot: TerminalSnapshot | null) => resolve(snapshot?.screen ?? "")));
    try {
      output(Array.from({ length: 30 }, (_, i) => `old-line-${i}`).join("\r\n") + "\r\nprompt> ");
      expect(await screen()).toContain("old-line-3");
      session.detach();
      session.clear();
      const after = await screen();
      expect(after).not.toContain("old-line");
      expect(after).toContain("prompt>");

      // A full-screen program owns the screen: nothing is forgotten then, or behind it.
      output("\r\nkept-line\r\n\x1b[?1049hfull screen program");
      await screen();
      session.detach();
      session.clear();
      const during = await screen();
      expect([during.includes("kept-line"), during.includes("full screen program")]).toEqual([true, true]);
    } finally {
      await session.dispose();
    }
  });
});
