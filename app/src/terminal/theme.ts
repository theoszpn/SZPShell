// xterm paints on a canvas, so it needs the colour values: they are read from tokens.css.
import type { ITheme } from "@xterm/xterm";

const ANSI = ["black", "red", "green", "yellow", "blue", "magenta", "cyan", "white"] as const;

export function readTheme(surface: "light" | "dark"): ITheme {
  const probe = document.createElement("span");
  probe.dataset["term"] = surface;
  document.body.append(probe);
  const style = getComputedStyle(probe);
  const value = (name: string) => style.getPropertyValue(name).trim();
  const theme: Record<string, string> = {
    background: value("--term-bg"),
    foreground: value("--term-fg"),
    cursor: value("--term-cursor"),
    cursorAccent: value("--term-bg"),
    selectionBackground: value("--term-selection"),
  };
  ANSI.forEach((name, i) => {
    theme[name] = value(`--ansi-${i}`);
    theme[`bright${name[0]!.toUpperCase()}${name.slice(1)}`] = value(`--ansi-${i + 8}`);
  });
  probe.remove();
  return theme;
}

/** Colours of the search highlights, as the search add-on wants them (`#rrggbb`). */
export function readMatchColours(surface: "light" | "dark") {
  const probe = document.createElement("span");
  probe.dataset["term"] = surface;
  document.body.append(probe);
  const style = getComputedStyle(probe);
  const value = (name: string) => style.getPropertyValue(name).trim();
  const colours = {
    matchBackground: value("--term-match"),
    activeMatchBackground: value("--term-match-current"),
    matchOverviewRuler: value("--term-match"),
    activeMatchColorOverviewRuler: value("--term-match-current"),
  };
  probe.remove();
  return colours;
}
