// Saved prompts: for a new session, or sent to a running one on a click (SPEC 8.6).
import type { SavedPrompt } from "@szpshell/core/types";
import { Plus } from "lucide-react";
import { useEffect, useState } from "react";
import { Button } from "../../components/Button";
import { cx } from "../../components/cx";
import { Skeleton } from "../../components/Feedback";
import { Field, Select, TextField } from "../../components/Field";
import { Modal } from "../../components/Modal";
import { Tag } from "../../components/Surface";
import { t } from "../../i18n";
import { newId } from "../../lib/tree";
import { baseName } from "../../lib/paths";
import { platform } from "../../platform";
import { useClaude } from "../../state/claude";
import { useUi } from "../../state/ui";
import { sendBlock } from "./model/send";
import { sessionName } from "./model/words";
import { starters } from "./prompts";
import styles from "./dialogs.module.css";

export function Library({ onClose }: { onClose: () => void }) {
  const [own, setOwn] = useState<SavedPrompt[] | "failed" | null>(null);
  const [chosen, setChosen] = useState<string | null>(null);
  const [draft, setDraft] = useState<SavedPrompt | null>(null);
  const [query, setQuery] = useState("");
  const sessions = Object.values(useClaude((s) => s.sessions)).filter((s) => s.terminalId && s.state.value !== "ended");
  const [target, setTarget] = useState(useClaude.getState().selected ?? "");
  useEffect(() => void platform.state.prompts().then(setOwn, () => setOwn("failed")), []);

  const mine = Array.isArray(own) ? own.filter((p) => !p.builtin) : [];
  const wanted = query.trim().toLowerCase();
  const all = [...mine, ...starters()].filter((p) => !wanted || [p.title, p.text, ...p.tags].some((v) => v.toLowerCase().includes(wanted)));
  const shown = draft ?? all.find((p) => p.id === chosen) ?? all[0] ?? null;
  const session = sessions.find((s) => s.id === target) ?? sessions[0];
  const blocked = session ? sendBlock(session) : null;
  const [refused, setRefused] = useState<string | null>(null);

  const store = async (next: SavedPrompt[]) => {
    try {
      await platform.state.savePrompts(next);
      setOwn(next);
      return true;
    } catch {
      useUi.getState().fail(t("error.save"));
      return false;
    }
  };
  const save = async () => {
    if (!draft || !draft.title.trim() || !draft.text.trim()) return;
    const clean = { ...draft, title: draft.title.trim(), tags: draft.tags.map((tag) => tag.trim()).filter(Boolean) };
    if (await store(mine.some((p) => p.id === clean.id) ? mine.map((p) => (p.id === clean.id ? clean : p)) : [clean, ...mine])) {
      setChosen(clean.id);
      setDraft(null);
    }
  };
  const remove = async (prompt: SavedPrompt) => {
    const yes = await useUi.getState().ask({ title: t("claude.library.delete", { name: prompt.title }), body: t("settings.data.confirm.body"), action: t("action.delete"), danger: true });
    if (yes) await store(mine.filter((p) => p.id !== prompt.id));
  };
  const send = async () => {
    if (!shown || !session || blocked) return;
    setRefused(null);
    if (await platform.claude.sendPrompt(session.id, shown.text).catch(() => false)) {
      useUi.getState().tell(t("claude.composer.sent", { name: sessionName(session) }));
      onClose();
    } else setRefused(session.id);
  };

  const folders = [...new Set([...sessions.map((s) => s.folder), ...mine.flatMap((p) => p.project ?? [])])];

  return (
    <Modal title={t("claude.library.title")} onClose={onClose} wide testId="prompt-library">
      <div className={styles.split}>
        <div className={styles.listColumn}>
          <span className={styles.inline}>
            <TextField value={query} onChange={setQuery} aria-label={t("claude.library.search")} placeholder={t("claude.library.search")} />
            <Button icon={<Plus />} data-testid="new-prompt" onClick={() => setDraft({ id: newId("prompt"), title: "", text: "", tags: [], project: null, builtin: false })}>
              {t("claude.library.new")}
            </Button>
          </span>
          {own === null && <Skeleton lines={4} />}
          {own === "failed" && <p role="alert">{t("claude.library.failed")}</p>}
          {all.length === 0 && <p className={styles.muted}>{t("claude.library.none")}</p>}
          <ul className={styles.list}>
            {all.map((prompt) => (
              <li key={prompt.id}>
                <button type="button" className={cx(styles.item, shown?.id === prompt.id && !draft && styles.on)} aria-current={shown?.id === prompt.id || undefined} data-testid="prompt-item" onClick={() => (setDraft(null), setChosen(prompt.id))}>
                  <strong>{prompt.title}</strong>
                  <span className={styles.muted}>
                    {[prompt.builtin ? t("claude.library.builtin") : null, prompt.project ? baseName(prompt.project) : null, ...prompt.tags].filter(Boolean).join(" · ")}
                  </span>
                </button>
              </li>
            ))}
          </ul>
        </div>
        <div className={styles.detailColumn}>
          {draft ? (
            <>
              <Field label={t("claude.library.name")}>
                <TextField value={draft.title} onChange={(title) => setDraft({ ...draft, title })} aria-label={t("claude.library.name")} data-testid="prompt-title" />
              </Field>
              <Field label={t("claude.library.tags")} hint={t("claude.library.tagsHint")}>
                <TextField value={draft.tags.join(",")} onChange={(tags) => setDraft({ ...draft, tags: tags.split(",") })} aria-label={t("claude.library.tags")} />
              </Field>
              <Field label={t("claude.library.for")}>
                <Select label={t("claude.library.for")} value={draft.project ?? ""} onChange={(project) => setDraft({ ...draft, project: project || null })} options={[{ value: "", label: t("claude.library.general") }, ...folders.map((f) => ({ value: f, label: f }))]} />
              </Field>
              <Field label={t("claude.library.text")} htmlFor="prompt-text">
                <textarea id="prompt-text" className={cx(styles.textarea, styles.tall)} value={draft.text} data-testid="prompt-text" onChange={(e) => setDraft({ ...draft, text: e.target.value })} />
              </Field>
              <div className={styles.row}>
                <Button onClick={() => setDraft(null)}>{t("action.cancel")}</Button>
                <Button variant="primary" data-testid="save-prompt" disabled={!draft.title.trim() || !draft.text.trim()} onClick={() => void save()}>
                  {t("action.save")}
                </Button>
              </div>
            </>
          ) : (
            shown && (
              <>
                <h3>{shown.title}</h3>
                <div className={styles.row}>
                  {shown.tags.map((tag) => (
                    <Tag key={tag}>{tag}</Tag>
                  ))}
                  {shown.project && <Tag tone="note">{baseName(shown.project)}</Tag>}
                </div>
                <p className={styles.promptText} tabIndex={0}>
                  {shown.text}
                </p>
                <div className={styles.row}>
                  <Button variant="primary" data-testid="use-prompt" onClick={() => useClaude.getState().openDialog({ type: "new", night: false, prompt: shown.text, folder: shown.project })}>
                    {t("claude.library.use")}
                  </Button>
                  {shown.builtin ? (
                    <Button onClick={() => setDraft({ ...shown, id: newId("prompt"), builtin: false })}>{t("claude.library.copy")}</Button>
                  ) : (
                    <>
                      <Button onClick={() => setDraft(shown)}>{t("claude.library.edit")}</Button>
                      <Button variant="ghost" onClick={() => void remove(shown)}>
                        {t("action.delete")}
                      </Button>
                    </>
                  )}
                </div>
                {session && (
                  <div className={styles.send}>
                    <Select label={t("claude.library.target")} value={session.id} onChange={setTarget} options={sessions.map((s) => ({ value: s.id, label: sessionName(s) }))} />
                    <Button data-testid="send-prompt" disabled={blocked !== null} onClick={() => void send()}>
                      {t("claude.composer.send")}
                    </Button>
                    {(blocked || refused === session.id) && (
                      <span className={styles.muted} role="status">
                        {t(blocked ?? "claude.composer.refused")}
                      </span>
                    )}
                  </div>
                )}
              </>
            )
          )}
        </div>
      </div>
    </Modal>
  );
}
