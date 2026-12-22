// The global shortcut of the quick terminal (SPEC 7.5): one registration, held while SZPShell runs.
import { globalShortcut } from "electron";
import { accelerator } from "../validate";

export class QuickShortcut {
  private registered: string | null = null;

  constructor(private readonly pressed: () => void) {}

  set(enabled: boolean, chord: string): { ok: boolean; reason?: "taken" | "invalid" } {
    this.stop();
    if (!enabled) return { ok: true };
    const keys = accelerator(chord);
    if (!keys) return { ok: false, reason: "invalid" };
    try {
      if (!globalShortcut.register(keys, this.pressed)) return { ok: false, reason: "taken" };
    } catch {
      return { ok: false, reason: "invalid" };
    }
    this.registered = keys;
    return { ok: true };
  }

  stop(): void {
    if (this.registered) globalShortcut.unregister(this.registered);
    this.registered = null;
  }
}
