// Above the box, over the terminal: it never moves the text or the caret.
import { File, Folder, GitBranch, Network, Package, SlidersHorizontal, SquareTerminal, type LucideIcon } from "lucide-react";
import { cx } from "../../components/cx";
import { t } from "../../i18n";
import type { Suggestion, SuggestKind } from "../../lib/suggest";
import styles from "./SuggestList.module.css";

const ICONS: Record<SuggestKind, LucideIcon> = { path: File, folder: Folder, branch: GitBranch, script: Package, host: Network, command: SquareTerminal, option: SlidersHorizontal };

export function SuggestList({ items, chosen, onPick }: { items: Suggestion[]; chosen: number | null; onPick: (index: number) => void }) {
  return (
    <ul className={styles.list} role="listbox" aria-label={t("box.suggestions")} data-testid="suggest-list">
      {items.map((item, i) => {
        const Icon = ICONS[item.kind];
        return (
          <li
            key={`${item.value}-${i}`}
            role="option"
            aria-selected={chosen === i}
            className={cx(styles.item, chosen === i && styles.chosen)}
            data-testid="suggest-item"
            title={item.hint ?? item.value}
            // Before the field would lose the keyboard.
            onMouseDown={(e) => {
              e.preventDefault();
              onPick(i);
            }}
          >
            <Icon aria-hidden />
            <span>{item.label}</span>
            {item.hint && <code>{item.hint}</code>}
          </li>
        );
      })}
    </ul>
  );
}
