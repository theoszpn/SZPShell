// A folder that is gone: the desktop refuses to start there, and nothing starts elsewhere by itself.
import type { CreateTerminalOptions } from "@szpshell/core/api";
import { describe, expect, it, vi } from "vitest";

const created: Array<string | null | undefined> = [];
vi.mock("../src/platform", () => ({
  platform: {
    terminals: {
      list: async () => [],
      create: async (options: CreateTerminalOptions) => {
        created.push(options.cwd);
        if (options.cwd === "C:\\Parti") throw new Error("Error invoking remote method 'terminals.create': Error: folder-not-found");
        return { id: "t1", state: "prompt", kind: "powershell", profileId: "powershell", paneId: options.paneId ?? null, cwd: options.cwd ?? "C:\\Users\\sam" };
      },
    },
    state: { sshHosts: async () => [] },
  },
}));

const { isFolderGone } = await import("../src/lib/paths");
const { useWorkspaces } = await import("../src/state/workspaces");
const { useQuick } = await import("../src/state/quick");
const { useSettings } = await import("../src/state/settings");

describe("a folder that is gone", () => {
  it("is recognised in the desktop's error", () => {
    expect(isFolderGone(new Error("x: Error: folder-not-found"))).toBe(true);
    expect(isFolderGone(new Error("unknown-profile"))).toBe(false);
  });

  it("leaves the pane saying which, with nothing started elsewhere until asked", async () => {
    const pane = await useWorkspaces.getState().open({ cwd: "C:\\Parti" });
    expect(useWorkspaces.getState().missing[pane]).toBe("C:\\Parti");
    expect(useWorkspaces.getState().terminalOf[pane]).toBeUndefined();
    expect(created).toEqual(["C:\\Parti"]);
    await useWorkspaces.getState().openInHome(pane);
    expect(useWorkspaces.getState().missing[pane]).toBeUndefined();
    expect(useWorkspaces.getState().terminalOf[pane]).toBe("t1");
    expect(created).toEqual(["C:\\Parti", null]);
  });

  it("does not stop the quick terminal", async () => {
    created.length = 0;
    useSettings.setState((s) => ({ settings: { ...s.settings, startFolder: "C:\\Parti" } }));
    await useQuick.getState().toggle();
    expect(created).toEqual(["C:\\Parti", null]);
    expect(useQuick.getState().open).toBe(true);
  });
});
