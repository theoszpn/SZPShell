// Said once: where the ready-made commands are. Gone for good at the first use or when closed.
import { X } from "lucide-react";
import { IconButton } from "../components/Button";
import { t } from "../i18n";
import styles from "./TitleStrip.module.css";

const SEEN = "szpshell.commands-hint";

export function hintSeen(): boolean {
  try {
    return localStorage.getItem(SEEN) !== null;
  } catch {
    return true;
  }
}

export function rememberHint(): void {
  try {
    localStorage.setItem(SEEN, "seen");
  } catch {
    // It will be said again: nothing is lost.
  }
}

export function CommandsHint({ onClose }: { onClose: () => void }) {
  return (
    <div className={styles.hint} role="status" data-testid="commands-hint">
      <span>{t("strip.commandsHint")}</span>
      <IconButton size="s" label={t("action.dismiss")} onClick={onClose}>
        <X />
      </IconButton>
    </div>
  );
}
