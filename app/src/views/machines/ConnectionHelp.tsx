// Why an SSH connection ended, in words, when its output says so (SPEC 10.2).
import { commandFamily, currentOs } from "../../lib/os";
import { explainError } from "@szpshell/core/shell/errors/index";
import type { TerminalInfo } from "@szpshell/core/types";
import { TriangleAlert } from "lucide-react";
import { useEffect, useState } from "react";
import { currentLanguage } from "../../i18n";
import { platform } from "../../platform";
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
      setFound(explainError({ output, command: "ssh", exitCode: info.exitCode, shell: commandFamily(undefined), os: currentOs() }));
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
          <Button size="s" data-testid="insert-fix" onClick={() => void insertFix(info.title, found.insert!)}>
            {t("ssh.insertFix")}
          </Button>
        )}
      </div>
    </div>
  );
}

/** Puts the fix on a local line, with the saved machine's name in place of `<host>`. Nothing runs. */
async function insertFix(machine: string, fix: string): Promise<void> {
  const saved = (await platform.state.sshHosts().catch(() => [])).find((each) => each.name === machine);
  // Only a plain name goes into a command line; otherwise `<host>` stays, to be filled in.
  const host = saved && /^[A-Za-z0-9._-]+$/.test(saved.host) ? (saved.port === 22 ? saved.host : `"[${saved.host}]:${saved.port}"`) : null;
  await insertText(host ? fix.replace("<host>", host) : fix);
}

