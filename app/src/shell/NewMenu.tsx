// Every way to open a terminal: each shell found, a folder, Claude Code, saved workspaces.
import type { ShellProfile } from "@szpshell/core/types";
import { FolderOpen, LayoutGrid, Network, Sparkles, SquarePlus, Trash2, Usb } from "lucide-react";
import { useEffect, useState } from "react";
import { Menu, MenuItem, MenuNote, MenuTitle } from "../components/Menu";
import { t } from "../i18n";
import { platform } from "../platform";
import { useCapabilities, useSettings } from "../state/settings";
import { useUi } from "../state/ui";
import { useWorkspaces } from "../state/workspaces";
import { KIND_ICONS } from "../terminal/PaneHeader";
import { openClaude } from "./openClaude";
import { useModals } from "../state/modals";
import styles from "./NewMenu.module.css";

export function NewMenu({ anchor, onClose }: { anchor: HTMLElement | null; onClose: () => void }) {
  const [profiles, setProfiles] = useState<ShellProfile[] | "loading" | "failed">("loading");
  const [claude, setClaude] = useState(false);
  const { serial } = useCapabilities();
  const saved = useWorkspaces((s) => s.saved);
  const preferred = useSettings((s) => s.settings.defaultProfileId);
  const { open, openSaved, removeSaved, newWorkspace } = useWorkspaces.getState();

  useEffect(() => {
    if (!anchor) return;
    platform.terminals.profiles().then(setProfiles, () => setProfiles("failed"));
    void platform.claude.available().then((a) => setClaude(a.installed), () => setClaude(false));
  }, [anchor]);

  const choose = (action: () => unknown) => () => {
    onClose();
    void action();
  };
  const inFolder = async () => {
    const folder = await platform.files.pickFolder().catch(() => {
      useUi.getState().fail(t("error.folder"));
      return null;
    });
    if (folder) await open({ cwd: folder });
  };

  return (
    <Menu open={anchor !== null} onClose={onClose} anchor={anchor} label={t("new.label")} testId="new-menu-list">
      <MenuTitle>{t("new.shells")}</MenuTitle>
      {profiles === "loading" && <MenuNote>{t("new.loading")}</MenuNote>}
      {profiles === "failed" && <MenuNote error>{t("new.failed")}</MenuNote>}
      {Array.isArray(profiles) && profiles.length === 0 && <MenuNote>{t("new.none")}</MenuNote>}
      {Array.isArray(profiles) &&
        profiles.map((profile) => {
          const Icon = KIND_ICONS[profile.kind];
          return (
            <MenuItem key={profile.id} icon={<Icon />} hint={profile.id === preferred ? "✓" : undefined} testId={`new-profile-${profile.id}`} onSelect={choose(() => open({ profileId: profile.id }))}>
              {profile.label}
            </MenuItem>
          );
        })}
      {claude && (
        <MenuItem icon={<Sparkles />} testId="new-claude" onSelect={choose(openClaude)}>
          {t("new.claude")}
        </MenuItem>
      )}
      <MenuItem icon={<FolderOpen />} testId="new-in-folder" onSelect={choose(inFolder)}>
        {t("new.folder")}
      </MenuItem>
      <MenuItem icon={<Network />} testId="new-ssh" onSelect={choose(() => useModals.getState().open({ type: "ssh" }))}>
        {t("new.ssh")}
      </MenuItem>
      {serial && (
        <MenuItem icon={<Usb />} testId="new-serial" onSelect={choose(() => useModals.getState().open({ type: "serial" }))}>
          {t("new.serial")}
        </MenuItem>
      )}
      <MenuItem icon={<SquarePlus />} testId="new-workspace" onSelect={choose(newWorkspace)}>
        {t("new.newWorkspace")}
      </MenuItem>
      {saved.length > 0 && <MenuTitle>{t("new.saved")}</MenuTitle>}
      {saved.map((workspace) => (
        <div key={workspace.id} className={styles.saved}>
          <MenuItem icon={<LayoutGrid />} testId="open-saved" onSelect={choose(() => openSaved(workspace.id))}>
            {workspace.name}
          </MenuItem>
          <span className={styles.remove}>
            <MenuItem icon={<Trash2 />} label={t("new.savedRemove", { name: workspace.name })} onSelect={() => removeSaved(workspace.id)}>
              {null}
            </MenuItem>
          </span>
        </div>
      ))}
    </Menu>
  );
}
