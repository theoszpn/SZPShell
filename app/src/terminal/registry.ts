// The controllers, and the single subscription that brings terminal output to them.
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
  platform.terminals.onInfo((info) => {
    useTerminals.getState().put(info);
    controllers.get(info.id)?.info(info);
  });
  platform.terminals.onClosed((id) => {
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
