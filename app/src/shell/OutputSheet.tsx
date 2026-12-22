// A block's output beside the terminals: selectable, with copy. Always possible, even where folding is not.
import { Copy } from "lucide-react";
import { Button } from "../components/Button";
import { SideSheet } from "../components/SideSheet";
import { t } from "../i18n";
import { platform } from "../platform";
import { useUi } from "../state/ui";
import styles from "./OutputSheet.module.css";

export function OutputSheet() {
  const output = useUi((s) => s.output);
  const close = () => useUi.getState().showOutput(null);
  return (
    <SideSheet open={output !== null} onClose={close} title={t("blocks.outputTitle")} closeLabel={t("action.close")} wide>
      {output && (
        <div data-testid="output-sheet">
          <pre className={styles.command}>{output.command}</pre>
          <Button size="s" icon={<Copy />} data-autofocus onClick={() => void platform.system.copy(output.text).catch(() => useUi.getState().fail(t("error.clipboard")))}>
            {t("blocks.copyOutput")}
          </Button>
          {output.text ? <pre className={styles.text}>{output.text}</pre> : <p className={styles.empty}>{t("blocks.outputEmpty")}</p>}
        </div>
      )}
    </SideSheet>
  );
}
