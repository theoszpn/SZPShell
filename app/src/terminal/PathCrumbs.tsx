// The pane's folder: every part is a place to go. When there is no room, parts in the middle fold into "…".
import { useLayoutEffect, useRef, useState } from "react";
import { cx } from "../components/cx";
import { Menu, MenuItem } from "../components/Menu";
import { t } from "../i18n";
import { isMac } from "../lib/os";
import { segments, type Segment } from "../lib/paths";
import { useSettings } from "../state/settings";
import styles from "./PathCrumbs.module.css";

export function PathCrumbs({ path, onGo }: { path: string; onGo: (path: string) => void }) {
  const home = useSettings((s) => s.info?.home);
  const parts = segments(path, isMac() ? home : undefined);
  const ref = useRef<HTMLDivElement>(null);
  const [folded, setFolded] = useState(0);
  const [width, setWidth] = useState(0);
  const [menu, setMenu] = useState<HTMLElement | null>(null);

  useLayoutEffect(() => {
    const element = ref.current!;
    const observer = new ResizeObserver(() => setWidth(element.clientWidth));
    observer.observe(element);
    return () => observer.disconnect();
  }, []);
  useLayoutEffect(() => setFolded(0), [path, width]);
  // Folds one more part until the path fits. The first and the last part always stay.
  useLayoutEffect(() => {
    const element = ref.current!;
    if (element.scrollWidth > element.clientWidth && folded < parts.length - 2) setFolded(folded + 1);
  });

  const hidden = parts.slice(1, 1 + folded);
  const shown = folded ? [parts[0]!, null, ...parts.slice(1 + folded)] : parts;

  const crumb = (part: Segment, last: boolean) => (
    <button type="button" className={cx(styles.crumb, last && styles.last)} aria-label={t("pane.goTo", { path: part.path })} title={part.path} onClick={() => onGo(part.path)}>
      {part.label}
    </button>
  );

  return (
    <div ref={ref} className={styles.path} data-testid="pane-path">
      {shown.map((part, i) => (
        <span key={part?.path ?? "folded"} className={cx(styles.part, i === shown.length - 1 && styles.lastPart)}>
          {i > 0 && (
            <span className={styles.separator} aria-hidden>
              ›
            </span>
          )}
          {part ? (
            crumb(part, i === shown.length - 1)
          ) : (
            <button type="button" className={styles.crumb} aria-label={t("pane.hidden")} title={t("pane.hidden")} onClick={(event) => setMenu(event.currentTarget)}>
              …
            </button>
          )}
        </span>
      ))}
      <Menu open={menu !== null} onClose={() => setMenu(null)} anchor={menu} label={t("pane.hidden")}>
        {hidden.map((part) => (
          <MenuItem
            key={part.path}
            onSelect={() => {
              setMenu(null);
              onGo(part.path);
            }}
          >
            {part.label}
          </MenuItem>
        ))}
      </Menu>
    </div>
  );
}
