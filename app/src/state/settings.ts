import type { AppInfo } from "@szpshell/core/api";
import type { Settings } from "@szpshell/core/types";
import { create } from "zustand";
import { resolveLanguage, setLanguage, t } from "../i18n";
import { platform } from "../platform";
import { DEFAULT_SETTINGS } from "./defaults";
import { useUi } from "./ui";

interface SettingsState {
  settings: Settings;
  info: AppInfo | null;
  /** The theme on screen, after "system" is resolved. */
  theme: "light" | "dark";
  load: () => Promise<void>;
  update: (patch: Partial<Settings>) => void;
}

const systemDark = () => window.matchMedia("(prefers-color-scheme: dark)").matches;

export const useSettings = create<SettingsState>((set, get) => ({
  settings: DEFAULT_SETTINGS,
  info: null,
  theme: "light",
  async load() {
    // Settings that cannot be read leave the defaults: the app must still start.
    const [settings, info] = await Promise.all([platform.state.settings().catch(() => DEFAULT_SETTINGS), platform.system.info().catch(() => null)]);
    set({ settings, info });
    setLanguage(resolveLanguage(settings.language, info?.systemLanguage ?? navigator.language));
    applyTheme();
    window.matchMedia("(prefers-color-scheme: dark)").addEventListener("change", applyTheme);
  },
  update(patch) {
    const settings = { ...get().settings, ...patch };
    set({ settings });
    if (patch.language) setLanguage(resolveLanguage(settings.language, get().info?.systemLanguage ?? "en"));
    if (patch.theme) applyTheme();
    void platform.state.saveSettings(patch).catch(() => useUi.getState().fail(t("error.save")));
  },
}));

function applyTheme(): void {
  const { theme } = useSettings.getState().settings;
  const resolved = theme === "system" ? (systemDark() ? "dark" : "light") : theme;
  useSettings.setState({ theme: resolved });
  document.documentElement.dataset["theme"] = resolved;
  platform.system.setTitleBarTheme(resolved === "dark");
}

/** Which terminal surface is on screen (SPEC 11). */
export function useSurface(): "light" | "dark" {
  return useSettings((s) => (s.settings.terminalFollowsTheme ? s.theme : "dark"));
}
