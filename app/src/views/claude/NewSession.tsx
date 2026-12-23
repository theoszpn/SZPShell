// A new session, with its exact command in view (SPEC 8.6). For a night, the checklist stands beside the
// form and the session starts as a night session (SPEC 8.7). Nothing starts but the button.
import { isMac } from "../../lib/os";
import type { NewSessionOptions, NightCheck, SavedPrompt } from "@szpshell/core/types";
import { CircleCheck, CircleHelp, CircleX, Copy, FolderOpen, RefreshCw, TriangleAlert } from "lucide-react";
import { useEffect, useState } from "react";
import { Button, IconButton } from "../../components/Button";
import { Segmented } from "../../components/Choice";
import { Skeleton } from "../../components/Feedback";
import { Field, Select, TextField } from "../../components/Field";
import { Modal } from "../../components/Modal";
import { cx } from "../../components/cx";
import { t } from "../../i18n";
import { middlePath } from "../../lib/paths";
import { platform } from "../../platform";
import { attempt, mustSucceed } from "../../state/attempt";
import { useClaude, type NewRequest } from "../../state/claude";
import { useSettings } from "../../state/settings";
import { useTerminals } from "../../state/terminals";
import { copyText, startSession } from "./actions";
import { allPrompts } from "./prompts";
import { checkText } from "./night";
import styles from "./dialogs.module.css";

export const installCommand = (): string => (isMac() ? "curl -fsSL https://claude.ai/install.sh | bash" : "irm https://claude.ai/install.ps1 | iex");
const MODELS = ["default", "opus", "sonnet", "haiku", "fable", "other"] as const;
const EFFORTS = ["default", "low", "medium", "high", "xhigh", "max"] as const;
const MODES: NewSessionOptions["mode"][] = ["default", "acceptEdits", "plan", "auto"];

/** Projects, recent folders and the folders already in use, each once. */
function useFolders(first: string | null): { folders: string[]; add: (folder: string) => void } {
  const [folders, setFolders] = useState<string[]>(first ? [first] : []);
  const add = (...more: Array<string | null | undefined>) => setFolders((before) => [...new Set([...before, ...more.filter((f): f is string => Boolean(f))])]);
  useEffect(() => {
    void Promise.all([platform.projects.list().catch(() => []), platform.files.recentFolders(12).catch(() => [])]).then(([projects, recent]) => {
      const { settings, info } = useSettings.getState();
      add(
        ...projects.map((p) => p.path),
        ...recent.map((r) => r.path),
        ...Object.values(useClaude.getState().sessions).map((s) => s.folder),
        ...Object.values(useTerminals.getState().infos).map((i) => i.cwd),
        settings.startFolder,
        info?.home,
      );
    });
  }, []);
  return { folders, add };
}

export function NewSession({ request, onClose }: { request: NewRequest; onClose: () => void }) {
  const night = request.night;
  const resume = request.resume;
  const { folders, add } = useFolders(request.folder ?? null);
  const [folder, setFolder] = useState(request.folder ?? "");
  const [model, setModel] = useState("default");
  const [other, setOther] = useState("");
  const [effort, setEffort] = useState("default");
  const [mode, setMode] = useState<NewSessionOptions["mode"]>(night ? "auto" : "default");
  const [name, setName] = useState("");
  const [prompt, setPrompt] = useState(request.prompt ?? "");
  const [prompts, setPrompts] = useState<SavedPrompt[]>([]);
  const [command, setCommand] = useState<string | "failed">("");
  const [starting, setStarting] = useState(false);

  const choose = (next: string) => {
    setFolder(next);
    const remembered = useSettings.getState().settings.claudeDefaults[next];
    // A resumed session never starts in a mode remembered from another day.
    if (!remembered || resume) return;
    const known = (MODELS as readonly string[]).includes(remembered.model ?? "default");
    setModel(known ? (remembered.model ?? "default") : "other");
    setOther(known ? "" : (remembered.model ?? ""));
    setEffort(remembered.effort ?? "default");
    // A night needs a mode chosen for working alone, whatever was used by day.
    if (!night) setMode(remembered.mode);
  };

  useEffect(() => {
    if (!folder && folders[0]) choose(folders[0]);
  }, [folders]); // eslint-disable-line
  useEffect(() => {
    if (request.folder) choose(request.folder);
    void allPrompts().then(setPrompts);
  }, []); // eslint-disable-line

  const chosenModel = model === "default" ? null : model === "other" ? other.trim() || null : model;
  const options: NewSessionOptions = {
    folder,
    model: chosenModel,
    effort: effort === "default" ? null : effort,
    mode,
    name: name.trim() || null,
    prompt: prompt.trim() || null,
    ...(night ? { night: true } : {}),
    ...(resume ? { resumeId: resume.id, fork: resume.fork } : {}),
  };
  const sign = JSON.stringify(options);
  useEffect(() => {
    let current = true;
    setCommand("");
    // No folder, no command: the desktop refuses to build one.
    if (folder) {
      platform.claude.commandLine(options).then(
        (line) => current && setCommand(line),
        () => current && setCommand("failed"),
      );
    }
    return () => void (current = false);
  }, [sign]); // eslint-disable-line

  const browse = async () => {
    const picked = await attempt(platform.files.pickFolder(), "claude.new.browseFailed");
    if (!picked) return;
    add(picked);
    choose(picked);
  };

  const start = async () => {
    if (!folder || starting) return;
    setStarting(true);
    const { settings, update } = useSettings.getState();
    // Resuming does not change what the folder remembers for new sessions.
    if (!resume) update({ claudeDefaults: { ...settings.claudeDefaults, [folder]: { model: options.model, effort: options.effort, mode } } });
    if (await startSession(options, request.pane ?? false)) onClose();
    else setStarting(false);
  };

  return (
    <Modal
      title={t(night ? "claude.night.title" : resume ? (resume.fork ? "claude.past.forkTitle" : "claude.past.resumeTitle") : "claude.new.title")}
      onClose={onClose}
      wide={night}
      testId="new-session"
      footer={
        <>
          <Button onClick={onClose}>{t("action.cancel")}</Button>
          <Button variant="primary" data-testid="start-session" loading={starting} disabled={!folder} onClick={() => void start()}>
            {t(night ? "claude.night.start" : resume && !resume.fork ? "claude.past.resume" : "claude.new.start")}
          </Button>
        </>
      }
    >
      <div className={cx(night && styles.columns)}>
        <div className={styles.form}>
          {resume ? (
            <p className={styles.muted} data-testid="resume-of">
              {t(resume.fork ? "claude.new.copyOf" : "claude.new.resumeOf")} <strong>{resume.title}</strong>
              <br />
              <span title={folder}>{middlePath(folder, 70)}</span>
            </p>
          ) : (
          <Field label={t("claude.new.folder")} hint={folder ? <span title={folder}>{middlePath(folder, 70)}</span> : t("claude.new.noFolder")}>
            <span className={styles.inline}>
              <Select label={t("claude.new.folder")} value={folder} onChange={choose} options={folders.map((f) => ({ value: f, label: middlePath(f, 48) }))} />
              <Button icon={<FolderOpen />} onClick={() => void browse()}>
                {t("claude.new.browse")}
              </Button>
            </span>
          </Field>
          )}
          <div className={styles.pair}>
            <Field label={t("claude.model")}>
              <Select label={t("claude.model")} value={model} onChange={setModel} options={MODELS.map((value) => ({ value: value as string, label: value === "default" ? t("claude.new.default") : value === "other" ? t("claude.new.otherModel") : value }))} />
            </Field>
            <Field label={t("claude.effort")}>
              <Select label={t("claude.effort")} value={effort} onChange={setEffort} options={EFFORTS.map((value) => ({ value: value as string, label: value === "default" ? t("claude.new.default") : value }))} />
            </Field>
          </div>
          {model === "other" && (
            <Field label={t("claude.new.modelName")}>
              <TextField mono value={other} onChange={setOther} aria-label={t("claude.new.modelName")} />
            </Field>
          )}
          <Field label={t("claude.mode")} hint={t(`claude.mode.${mode}.hint`)}>
            <Segmented label={t("claude.mode")} value={mode} onChange={setMode} options={MODES.map((value) => ({ value, label: t(`claude.mode.${value}`) }))} />
          </Field>
          <Field label={t("claude.new.name")}>
            <TextField value={name} onChange={setName} aria-label={t("claude.new.name")} placeholder={t("claude.new.nameHint")} data-testid="session-name" />
          </Field>
          <Field label={t("claude.new.prompt")} htmlFor="claude-first-prompt">
            {prompts.length > 0 && (
              <Select
                label={t("claude.new.fromLibrary")}
                value=""
                onChange={(id) => setPrompt(prompts.find((p) => p.id === id)?.text ?? prompt)}
                options={[{ value: "", label: t("claude.new.fromLibrary") }, ...prompts.map((p) => ({ value: p.id, label: p.title }))]}
              />
            )}
            <textarea id="claude-first-prompt" className={styles.textarea} value={prompt} data-testid="first-prompt" placeholder={t("claude.new.promptHint")} onChange={(e) => setPrompt(e.target.value)} />
          </Field>
          <Field label={t("claude.new.command")}>
            {command === "failed" ? (
              <p className={styles.muted} role="alert" data-testid="command-failed">
                {t("claude.new.commandFailed")}
              </p>
            ) : (
              <div className={styles.command}>
                <code data-testid="command-line" tabIndex={0} className={folder ? undefined : styles.muted}>
                  {folder ? command : t("claude.new.commandNeedsFolder")}
                </code>
                <IconButton size="s" label={t("claude.new.copyCommand")} disabled={!command} onClick={() => copyText(command, t("claude.copied"))}>
                  <Copy />
                </IconButton>
              </div>
            )}
          </Field>
        </div>
        {night && <Checklist folder={folder} mode={mode} />}
      </div>
    </Modal>
  );
}

const ICONS = { ok: CircleCheck, warning: TriangleAlert, problem: CircleX, unknown: CircleHelp } as const;

function Checklist({ folder, mode }: { folder: string; mode: NewSessionOptions["mode"] }) {
  const [checks, setChecks] = useState<NightCheck[] | "failed" | null>(null);
  const read = () => {
    if (!folder) return;
    setChecks(null);
    platform.claude.nightChecks(folder, mode).then(setChecks, () => setChecks("failed"));
  };
  useEffect(read, [folder, mode]); // eslint-disable-line

  return (
    <section className={styles.checks} data-testid="night-checks" aria-label={t("claude.night.checklist")}>
      <h3>
        <span>{t("claude.night.checklist")}</span>
        <IconButton size="s" label={t("claude.night.again")} onClick={read}>
          <RefreshCw />
        </IconButton>
      </h3>
      {checks === null && <Skeleton lines={5} />}
      {checks === "failed" && <p role="alert">{t("claude.night.failed")}</p>}
      {Array.isArray(checks) && (
        <ul>
          {checks.filter((check) => !isMac() || check.id !== "windows-update").map((check) => {
            const words = checkText(check);
            const Icon = ICONS[words.state];
            return (
              <li key={check.id} data-state={words.state} data-testid={`check-${check.id}`}>
                <Icon aria-hidden />
                <div>
                  <p>
                    <strong>{words.title}</strong>
                    <span className={styles.checkState}>{t(`claude.night.state.${words.state}`)}</span>
                  </p>
                  <p className={styles.muted}>{words.text}</p>
                  {words.page && !isMac() && (check.id === "awake" || words.state !== "ok") && (
                    <Button size="s" variant="ghost" onClick={() => mustSucceed(platform.system.openWindowsSettings(words.page!), "claude.night.openFailed")}>
                      {t(`claude.night.open.${words.page}`)}
                    </Button>
                  )}
                </div>
              </li>
            );
          })}
        </ul>
      )}
    </section>
  );
}
