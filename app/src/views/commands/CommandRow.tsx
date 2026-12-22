import { textFor } from "@szpshell/core/commands/index";
import type { SavedCommand, ShellFamily } from "@szpshell/core/types";
import { Copy, CornerDownLeft, ExternalLink, Pencil, Pin, PinOff, Play, Trash2 } from "lucide-react";
import { Button, IconButton } from "../../components/Button";
import { Tag } from "../../components/Surface";
import { currentLanguage, t } from "../../i18n";
import { platform } from "../../platform";
import { insertText, runText } from "../../state/active";
import { mustSucceed } from "../../state/attempt";
import { useCommands } from "../../state/commands";
import { useUi } from "../../state/ui";
import { closeAfterUse } from "../folders/FoldersPanel";
import { DangerMark } from "./DangerMark";
import styles from "./commands.module.css";

export function CommandRow({ command, family, open, onToggle, onEdit }: { command: SavedCommand; family: ShellFamily; open: boolean; onToggle: () => void; onEdit: () => void }) {
  const lang = currentLanguage();
  const text = textFor(command, family);
  const own = command.source === "user";
  if (text === null) return null;

  const use = (action: (text: string) => Promise<boolean>) => () => {
    closeAfterUse();
    void action(text).then((done) => done && useCommands.getState().used(command));
  };
  const erase = async () => {
    const yes = await useUi.getState().ask({ title: t("commands.deleteTitle", { name: command.title[lang] }), body: t("settings.data.confirm.body"), action: t("action.delete"), danger: true });
    if (yes) await useCommands.getState().remove(command.id);
  };

  return (
    <li className={styles.item}>
      <button type="button" className={styles.head} aria-expanded={open} data-testid="command-item" onClick={onToggle}>
        <span className={styles.title}>
          {command.pinned && <Pin aria-label={t("commands.isPinned")} />}
          <span>{command.title[lang]}</span>
          <DangerMark level={command.danger} />
        </span>
        {command.explanation[lang] && <span className={styles.about}>{command.explanation[lang]}</span>}
      </button>
      {open && (
        <div className={styles.detail} data-testid="command-detail">
          <pre className={styles.text}>{text}</pre>
          {command.options && (
            <dl className={styles.options}>
              {command.options.map((option) => (
                <div key={option.flag}>
                  <dt>{option.flag}</dt>
                  <dd>{option.about[lang]}</dd>
                </div>
              ))}
            </dl>
          )}
          {command.tags.length > 0 && (
            <span className={styles.tags}>
              {command.tags.map((tag) => (
                <Tag key={tag}>{tag}</Tag>
              ))}
            </span>
          )}
          <span className={styles.meta}>
            {command.useCount > 0 && <span>{t("commands.uses", { count: command.useCount })}</span>}
            {command.sourceUrl && (
              <button type="button" className={styles.link} title={command.sourceUrl} onClick={() => mustSucceed(platform.files.openLink(command.sourceUrl!), "link.failed")}>
                {t("commands.source")}
                <ExternalLink aria-hidden />
              </button>
            )}
          </span>
          <span className={styles.actions}>
            <Button size="s" variant="primary" icon={<CornerDownLeft />} data-testid="command-insert" onClick={use(insertText)}>
              {t("action.insert")}
            </Button>
            <Button size="s" icon={<Play />} data-testid="command-run" onClick={use(runText)}>
              {t("commands.run")}
            </Button>
            <IconButton size="s" className={styles.end} label={t(command.pinned ? "commands.unpin" : "commands.pin")} data-testid="command-pin" onClick={() => void useCommands.getState().put({ ...command, pinned: !command.pinned })}>
              {command.pinned ? <PinOff /> : <Pin />}
            </IconButton>
            <IconButton size="s" label={t(own ? "commands.edit" : "commands.copy")} data-testid="command-edit" onClick={onEdit}>
              {own ? <Pencil /> : <Copy />}
            </IconButton>
            {own && (
              <IconButton size="s" label={t("action.delete")} data-testid="command-delete" onClick={() => void erase()}>
                <Trash2 />
              </IconButton>
            )}
          </span>
        </div>
      )}
    </li>
  );
}
