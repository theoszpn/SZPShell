// Ctrl+R: past commands, this folder's first, filtered as you type.
import { useEffect, useMemo, useRef, useState, type KeyboardEvent } from "react";
import { cx } from "../../components/cx";
import { useDismiss } from "../../components/overlay";
import { t } from "../../i18n";
import { searchHistory } from "./history";
import styles from "./HistorySearch.module.css";

const SHOWN = 50;

export function HistorySearch({ entries, initial, onPick, onClose }: { entries: string[]; initial: string; onPick: (text: string) => void; onClose: () => void }) {
  const root = useRef<HTMLDivElement>(null);
  const field = useRef<HTMLInputElement>(null);
  const [query, setQuery] = useState(initial);
  const [at, setAt] = useState(0);
  const found = useMemo(() => searchHistory(entries, query, SHOWN), [entries, query]);
  useDismiss(true, onClose, root, null);
  // Braces matter: scrollIntoView returns a promise in recent Chromium, and an effect must return nothing.
  useEffect(() => {
    field.current?.focus();
  }, []);
  useEffect(() => {
    root.current?.querySelector("[aria-selected=true]")?.scrollIntoView({ block: "nearest" });
  }, [at]);

  const onKeyDown = (event: KeyboardEvent) => {
    if (event.key === "ArrowDown" || event.key === "ArrowUp" || (event.ctrlKey && !event.altKey && event.key.toLowerCase() === "r")) {
      event.preventDefault();
      // The newest is at the bottom, next to the box: up goes back in time.
      const step = event.key === "ArrowDown" ? -1 : 1;
      setAt((i) => Math.max(0, Math.min(found.length - 1, i + step)));
    } else if (event.key === "Enter") {
      event.preventDefault();
      const picked = found[at];
      if (picked !== undefined) onPick(picked);
    } else if (event.key === "Tab") event.preventDefault();
  };

  return (
    <div ref={root} className={styles.panel} data-testid="history-search">
      {found.length === 0 ? (
        <p className={styles.empty}>{t(entries.length ? "box.history.none" : "box.history.empty")}</p>
      ) : (
        <ul className={styles.list} role="listbox" id="history-list" aria-label={t("box.history.title")}>
          {found.map((text, i) => (
            <li
              key={text}
              id={`history-${i}`}
              role="option"
              aria-selected={i === at}
              className={cx(styles.item, i === at && styles.chosen)}
              onPointerDown={(event) => event.preventDefault()}
              onClick={() => onPick(text)}
              title={text}
            >
              {text.replace(/\n/g, " ⏎ ")}
            </li>
          ))}
        </ul>
      )}
      <input
        ref={field}
        className={styles.query}
        value={query}
        role="combobox"
        aria-expanded
        aria-controls="history-list"
        aria-activedescendant={found.length ? `history-${at}` : undefined}
        aria-label={t("box.history.field")}
        placeholder={t("box.history.field")}
        spellCheck={false}
        onChange={(event) => {
          setQuery(event.target.value);
          setAt(0);
        }}
        onKeyDown={onKeyDown}
      />
    </div>
  );
}
