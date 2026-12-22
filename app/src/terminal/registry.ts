// The controllers, and the single subscription that brings terminal output to them.
import type { TerminalInfo } from "@szpshell/core/types";
import { platform } from "../platform";
import { useSettings } from "../state/settings";
import { useTerminals } from "../state/terminals";
import { TerminalController } from "./controller";

const controllers = new Map<string, TerminalController>();

export function controller(id: string): TerminalController {
  let found = controllers.get(id);
  if (!found) {
    found = new TerminalController(id);
    controllers.set(id, found);
  }
  return found;
}

export function existingController(id: string): TerminalController | undefined {
  return controllers.get(id);
}

export function connectTerminals(): void {
  platform.terminals.onData((id, data) => controllers.get(id)?.receive(data));
  const latest = new Map<string, TerminalInfo>();
  platform.terminals.onInfo((info) => {
    const found = controllers.get(info.id);
    latest.set(info.id, info);
    const publish = () => {
      // Whatever arrived since wins: a prompt is never shown after the next command started.
      const now = latest.get(info.id);
      if (!now) return;
      useTerminals.getState().put(now);
      found?.info(now);
    };
    // A new prompt is announced once what came before it is drawn, so that the box never shows up
    // while the command above it still looks unfinished.
    if (found && info.state === "prompt") found.term.write("", publish);
    else publish();
  });
  platform.terminals.onClosed((id) => {
    latest.delete(id);
    controllers.get(id)?.dispose();
    controllers.delete(id);
    useTerminals.getState().drop(id);
  });
  useSettings.subscribe((s, before) => {
    const { terminalFont, terminalFontSize, scrollback } = s.settings;
    const old = before.settings;
    if (terminalFont !== old.terminalFont || terminalFontSize !== old.terminalFontSize || scrollback !== old.scrollback) {
      for (const each of controllers.values()) each.applyFont(terminalFont, terminalFontSize, scrollback);
    }
  });
}
