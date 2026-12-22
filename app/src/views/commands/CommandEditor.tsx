// Writing or changing one of the user's commands. A pack command opens as a copy of his own.
import { textFor } from "@szpshell/core/commands/index";
import { dangerLevel } from "@szpshell/core/commands/danger";
import type { SavedCommand, ShellFamily } from "@szpshell/core/types";
import { useState } from "react";
import { Button } from "../../components/Button";
import { Field, TextField } from "../../components/Field";
import { Modal } from "../../components/Modal";
import { currentLanguage, t } from "../../i18n";
import { useCommands, userCommand } from "../../state/commands";
import { DangerMark } from "./DangerMark";
import styles from "./commands.module.css";

export function CommandEditor({ command, family, onClose }: { command: SavedCommand | null; family: ShellFamily; onClose: () => void }) {
  const lang = currentLanguage();
  const [title, setTitle] = useState(command?.title[lang] ?? "");
  const [explanation, setExplanation] = useState(command?.explanation[lang] ?? "");
  const [text, setText] = useState(command ? (textFor(command, family) ?? "") : "");
  const [tags, setTags] = useState(command?.tags.join(", ") ?? "");
  const ready = title.trim() !== "" && text.trim() !== "";

  const save = () => {
    const list = tags.split(",").map((tag) => tag.trim()).filter(Boolean);
    const own = command?.source === "user";
    const made = userCommand(title.trim(), explanation.trim(), text.trim(), family, list);
    void useCommands.getState().put(
      own
        ? { ...command, title: made.title, explanation: made.explanation, text: { ...command.text, [family]: text.trim() }, tags: list, danger: dangerLevel(text) }
        : made,
    );
    onClose();
  };

  return (
    <Modal
      title={t(command?.source === "user" ? "commands.edit" : command ? "commands.copy" : "commands.new")}
      onClose={onClose}
      testId="command-editor"
      footer={
        <>
          <Button onClick={onClose}>{t("action.cancel")}</Button>
          <Button variant="primary" disabled={!ready} data-testid="command-save" onClick={save}>
            {t("action.save")}
          </Button>
        </>
      }
    >
      <div className={styles.form}>
        <Field label={t("commands.field.title")} htmlFor="command-title">
          <TextField id="command-title" value={title} onChange={setTitle} data-autofocus data-testid="command-title" />
        </Field>
        <Field label={t("commands.field.text")} htmlFor="command-text" hint={t("commands.field.textHint")}>
          <textarea id="command-text" className={styles.area} data-testid="command-text" spellCheck={false} rows={3} value={text} onChange={(e) => setText(e.target.value)} />
        </Field>
        <DangerMark level={dangerLevel(text)} />
        <Field label={t("commands.field.explanation")} htmlFor="command-about">
          <TextField id="command-about" value={explanation} onChange={setExplanation} />
        </Field>
        <Field label={t("commands.field.tags")} htmlFor="command-tags">
          <TextField id="command-tags" value={tags} onChange={setTags} />
        </Field>
      </div>
    </Modal>
  );
}
