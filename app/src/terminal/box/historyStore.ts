// Says when the history changed, so that the boxes read it again. The history itself stays in the platform.
import { create } from "zustand";
import { platform } from "../../platform";

export const useHistoryVersion = create<{ version: number }>(() => ({ version: 0 }));

export function remember(text: string, cwd: string | null): void {
  void platform.state.addHistory(text, cwd).then(
    () => useHistoryVersion.setState((s) => ({ version: s.version + 1 })),
    () => {},
  );
}
