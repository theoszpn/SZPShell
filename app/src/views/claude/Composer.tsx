// A larger box for long prompts, with images. It sends on the button or Ctrl+Enter, never by itself, and
// keeps what was typed for each session.
import { primaryKey } from "../../lib/os";
import { ImagePlus } from "lucide-react";
import { useRef, useState, type ClipboardEvent, type DragEvent } from "react";
import { Button } from "../../components/Button";
import { Modal } from "../../components/Modal";
import { t } from "../../i18n";
import { platform } from "../../platform";
import { useClaude } from "../../state/claude";
import { useUi } from "../../state/ui";
import { sendBlock } from "./model/send";
import { sessionName } from "./model/words";
import styles from "./dialogs.module.css";

export function Composer({ sessionId, onClose }: { sessionId: string; onClose: () => void }) {
  const session = useClaude((s) => s.sessions[sessionId]);
  const draft = useClaude((s) => s.drafts[sessionId] ?? "");
  const setDraft = (text: string) => useClaude.getState().setDraft(sessionId, text);
  const [sending, setSending] = useState(false);
  const [refused, setRefused] = useState(false);
  const field = useRef<HTMLTextAreaElement>(null);
  if (!session) return null;
  const blocked = sendBlock(session);

  const insert = (text: string) => {
    const element = field.current!;
    const current = useClaude.getState().drafts[sessionId] ?? "";
    const at = element.selectionStart ?? current.length;
    const before = current.slice(0, at);
    setDraft(`${before}${before && !/\s$/.test(before) ? " " : ""}${text} ${current.slice(element.selectionEnd ?? at)}`);
  };

  const images = async (files: FileList | File[]) => {
    for (const file of [...files].filter((f) => f.type.startsWith("image/"))) {
      const path = await platform.files.saveImage(file.name || "image.png", await file.arrayBuffer()).catch(() => null);
      if (path) insert(/\s/.test(path) ? `"${path}"` : path);
      else useUi.getState().fail(t("claude.composer.imageFailed"));
    }
  };

  const paste = (event: ClipboardEvent) => {
    if (![...event.clipboardData.files].some((f) => f.type.startsWith("image/"))) return;
    event.preventDefault();
    void images(event.clipboardData.files);
  };
  const drop = (event: DragEvent) => {
    event.preventDefault();
    event.stopPropagation();
    void images(event.dataTransfer.files);
  };

  const send = async () => {
    const text = draft.trim();
    if (!text || blocked || sending) return;
    setSending(true);
    setRefused(false);
    const sent = await platform.claude.sendPrompt(sessionId, text).catch(() => false);
    setSending(false);
    // Said quietly beside the button; the draft stays.
    if (!sent) return setRefused(true);
    setDraft("");
    onClose();
  };

  return (
    <Modal
      title={t("claude.composer.title", { name: sessionName(session) })}
      onClose={onClose}
      testId="composer"
      footer={
        <>
          <span className={styles.hint} role="status">
            {t(blocked ?? (refused ? "claude.composer.refused" : "claude.composer.hint"))}
          </span>
          <Button variant="primary" data-testid="composer-send" loading={sending} disabled={!draft.trim() || blocked !== null} onClick={() => void send()}>
            {t("claude.composer.send")}
          </Button>
        </>
      }
    >
      <div className={styles.form} onDragOver={(e) => e.preventDefault()} onDrop={drop}>
        <textarea
          ref={field}
          className={`${styles.textarea} ${styles.tall}`}
          value={draft}
          data-testid="composer-text"
          data-autofocus
          aria-label={t("claude.composer.field")}
          placeholder={t("claude.composer.placeholder")}
          onChange={(e) => setDraft(e.target.value)}
          onPaste={paste}
          onKeyDown={(e) => {
            if (e.key === "Enter" && primaryKey(e) && !e.altKey && !e.repeat) {
              e.preventDefault();
              void send();
            }
          }}
        />
        <label className={styles.addImage}>
          <ImagePlus aria-hidden />
          <span>{t("claude.composer.addImage")}</span>
          <input type="file" accept="image/*" multiple onChange={(e) => (e.target.files && void images(e.target.files), (e.target.value = ""))} />
        </label>
      </div>
    </Modal>
  );
}
