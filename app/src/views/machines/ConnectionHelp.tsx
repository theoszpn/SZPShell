// Why an SSH connection ended, in words, when its output says so (SPEC 10.2).
import { explainError } from "@szpshell/core/shell/errors/index";
import type { TerminalInfo } from "@szpshell/core/types";
import { TriangleAlert } from "lucide-react";
import { useEffect, useState } from "react";
import { currentLanguage } from "../../i18n";
import { insertText } from "../../state/active";
import { existingController } from "../../terminal/registry";
import { Button } from "../../components/Button";
import { t } from "../../i18n";
import styles from "./machines.module.css";

export function ConnectionHelp({ info }: { info: TerminalInfo }) {
  const [found, setFound] = useState<ReturnType<typeof explainError>>(null);
  const lang = currentLanguage();
  useEffect(() => {
    if (!info.exitCode) return;
    // The last lines arrive with the end of the program.
    const timer = setTimeout(() => {
      const output = existingController(info.id)?.text().split("\n").slice(-20).join("\n") ?? "";
      setFound(explainError({ output, command: "ssh", exitCode: info.exitCode, shell: "powershell" }));
    }, 200);
    return () => clearTimeout(timer);
  }, [info.id, info.exitCode]);
  if (!found) return null;
  return (
    <div className={styles.help} data-testid="connection-help" role="status">
      <TriangleAlert aria-hidden />
      <div>
        <p className={styles.what}>{found.what[lang]}</p>
        {found.risk && <p>{found.risk[lang]}</p>}
        <p>{found.fix[lang]}</p>
        {found.insert && (
          <Button size="s" data-testid="insert-fix" onClick={() => void insertText(found.insert!)}>
            {t("ssh.insertFix")}
          </Button>
        )}
      </div>
    </div>
  );
}
