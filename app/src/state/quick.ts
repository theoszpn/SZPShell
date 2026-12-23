// The quick terminal (SPEC 7.5): one terminal that drops over whatever is on screen and hides again.
import { create } from "zustand";
import { isFolderGone } from "../lib/paths";
import { platform } from "../platform";
import { attempt } from "./attempt";
import { useSettings } from "./settings";
import { useTerminals } from "./terminals";
import { useUi } from "./ui";
import { QUICK_PANE } from "./workspaces";
import { t } from "../i18n";

interface Quick {
  open: boolean;
  terminalId: string | null;
  toggle: () => Promise<void>;
  hide: () => void;
  /** Ends the terminal; the next toggle starts a fresh one. */
  end: () => void;
}

export const useQuick = create<Quick>((set, get) => ({
  open: false,
  terminalId: null,
  async toggle() {
    if (get().open) return set({ open: false });
    const known = get().terminalId;
    if (!known || !useTerminals.getState().infos[known]) {
      const { settings } = useSettings.getState();
      try {
        // After a reload of the window the quick terminal may still be running.
        const live = (await platform.terminals.list()).find((i) => i.paneId === QUICK_PANE && i.state !== "exited");
        const create = (cwd: string | null) => platform.terminals.create({ profileId: settings.defaultProfileId, cwd, cols: 80, rows: 24, mode: settings.defaultMode, paneId: QUICK_PANE });
        const info =
          live ??
          (await create(settings.startFolder).catch((error: unknown) => {
            if (!isFolderGone(error)) throw error;
            useUi.getState().tell(t("quick.startFolderGone"));
            return create(null);
          }));
        useTerminals.getState().put(info);
        set({ terminalId: info.id });
      } catch {
        return useUi.getState().fail(t("pane.failed"));
      }
    }
    set({ open: true });
  },
  hide: () => set({ open: false }),
  end() {
    const id = get().terminalId;
    if (id) void attempt(platform.terminals.close(id, true));
    set({ open: false, terminalId: null });
  },
}));
