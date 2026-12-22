import { ArrowDown, ArrowUp, X } from "lucide-react";
import { useState } from "react";
import { IconButton } from "../components/Button";
import { TextField } from "../components/Field";
import { t } from "../i18n";
import { useUi } from "../state/ui";
import type { TerminalController } from "./controller";
import styles from "./Pane.module.css";

export function FindBar({ terminal }: { terminal: TerminalController }) {
  const [query, setQuery] = useState("");
  const [missing, setMissing] = useState(false);
  const search = (text: string, backwards: boolean, incremental = false) => setMissing(!terminal.find(text, backwards, incremental));
  const close = () => {
    terminal.endFind();
    useUi.getState().setFindIn(null);
    terminal.focus();
  };
  return (
    <div
      className={styles.find}
      role="search"
      onKeyDown={(event) => {
        if (event.key === "Escape") {
          event.stopPropagation();
          close();
        } else if (event.key === "Enter") search(query, !event.shiftKey);
      }}
    >
      <TextField
        autoFocus
        data-testid="find-field"
        value={query}
        aria-label={t("find.field")}
        placeholder={t("find.field")}
        onChange={(text) => {
          setQuery(text);
          search(text, true, true);
        }}
      />
      {missing && query && <span className={styles.findNone}>{t("find.none")}</span>}
      <IconButton size="s" label={t("find.previous")} onClick={() => search(query, true)}>
        <ArrowUp />
      </IconButton>
      <IconButton size="s" label={t("find.next")} onClick={() => search(query, false)}>
        <ArrowDown />
      </IconButton>
      <IconButton size="s" label={t("find.close")} onClick={close}>
        <X />
      </IconButton>
    </div>
  );
}
