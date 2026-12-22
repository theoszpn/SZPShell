// What went wrong with a failed command, in one quiet line; the fix opens from it.
import type { ErrorExplanation } from "@szpshell/core/types";
import { ChevronDown, Lightbulb, TriangleAlert } from "lucide-react";
import { useState, type CSSProperties } from "react";
import { createPortal } from "react-dom";
import { Button } from "../components/Button";
import { cx } from "../components/cx";
import { Popover } from "../components/Popover";
import { currentLanguage, t } from "../i18n";
import type { TerminalController } from "./controller";
import styles from "./BlockLayer.module.css";

export function ErrorNote({ terminal, explanation, wide, bare, style }: { terminal: TerminalController; explanation: ErrorExplanation; wide: boolean; bare: boolean; style: CSSProperties }) {
  const [anchor, setAnchor] = useState<HTMLElement | null>(null);
  const lang = currentLanguage();
  const what = explanation.what[lang];
  return (
    <div className={cx(styles.note, wide ? styles.noteWide : styles.noteChip)} style={style}>
      <button
        type="button"
        className={styles.noteButton}
        data-testid="error-note"
        data-rule={explanation.rule}
        aria-expanded={anchor !== null}
        aria-label={wide ? undefined : what}
        title={what}
        onClick={(e) => setAnchor(anchor ? null : e.currentTarget)}
      >
        <Lightbulb aria-hidden />
        {!bare && <span className={styles.noteText}>{wide ? what : t("blocks.why")}</span>}
        {!bare && <ChevronDown aria-hidden />}
      </button>
      {createPortal(
        <Popover open={anchor !== null} onClose={() => setAnchor(null)} anchor={anchor} align={wide ? "start" : "end"} label={t("blocks.explanation")} className={styles.card}>
          <div className={styles.cardBody} data-testid="error-card">
            <p className={styles.what}>{what}</p>
            {explanation.risk && (
              <p className={styles.risk}>
                <TriangleAlert aria-hidden />
                <span>{explanation.risk[lang]}</span>
              </p>
            )}
            <p className={styles.fix}>{explanation.fix[lang]}</p>
            {explanation.insert && (
              <>
                <code className={styles.code}>{explanation.insert}</code>
                <Button
                  size="s"
                  data-testid="insert-fix"
                  disabled={!terminal.box?.active()}
                  onClick={() => {
                    setAnchor(null);
                    terminal.box?.replace(explanation.insert!);
                    terminal.box?.focus();
                  }}
                >
                  {t("blocks.insertFix")}
                </Button>
              </>
            )}
          </div>
        </Popover>,
        document.body,
      )}
    </div>
  );
}
