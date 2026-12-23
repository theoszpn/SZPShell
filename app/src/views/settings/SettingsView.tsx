// Settings for what exists (SPEC 12). Later features add their rows here.
import type { ShellProfile, StoredDataInfo } from "@szpshell/core/types";
import { Trash2 } from "lucide-react";
import { useEffect, useState, type KeyboardEvent, type ReactNode } from "react";
import { chordOf, chordText } from "../../shortcuts";
import { applyQuickTerminal, useQuickProblem } from "../../state/desktop";
import { Button, IconButton } from "../../components/Button";
import { Segmented, Switch } from "../../components/Choice";
import { Skeleton } from "../../components/Feedback";
import { Select, TextField } from "../../components/Field";
import { Card } from "../../components/Surface";
import { t } from "../../i18n";
import { bytes, grouped } from "../../lib/format";
import { platform } from "../../platform";
import { attempt } from "../../state/attempt";
import { useClaude } from "../../state/claude";
import { useModals } from "../../state/modals";
import { useCapabilities, useSettings } from "../../state/settings";
import { useUi } from "../../state/ui";
import page from "../Page.module.css";
import { Shortcuts } from "./Shortcuts";
import styles from "./Settings.module.css";

function Row({ label, hint, children }: { label: string; hint?: string; children: ReactNode }) {
  return (
    <div className={styles.row}>
      <span className={styles.label}>
        {label}
        {hint && <small>{hint}</small>}
      </span>
      {children}
    </div>
  );
}

const SIZES = ["11", "12", "13", "14", "15", "16", "18", "20"] as const;
const SCROLLBACK = ["1000", "10000", "50000"] as const;

export function SettingsView() {
  const settings = useSettings((s) => s.settings);
  const info = useSettings((s) => s.info);
  const update = useSettings((s) => s.update);
  const [profiles, setProfiles] = useState<ShellProfile[]>([]);
  const [font, setFont] = useState(settings.terminalFont);
  useEffect(() => void platform.terminals.profiles().then(setProfiles, () => {}), []);

  const choose = async () => {
    const folder = await attempt(platform.files.pickFolder());
    if (folder) update({ startFolder: folder });
  };

  return (
    <div className={page.column} data-testid="view-settings">
      <h1 className={page.title}>{t("settings.title")}</h1>
      <Card className={styles.card}>
        <Row label={t("settings.theme")}>
          <Segmented
            label={t("settings.theme")}
            value={settings.theme}
            onChange={(theme) => update({ theme })}
            options={(["light", "dark", "system"] as const).map((value) => ({ value, label: t(`settings.theme.${value}`) }))}
          />
        </Row>
        <Row label={t("settings.language")}>
          <Segmented
            label={t("settings.language")}
            value={settings.language}
            onChange={(language) => update({ language })}
            options={(["fr", "en", "system"] as const).map((value) => ({ value, label: t(`settings.language.${value}`) }))}
          />
        </Row>
        <Row label={t("settings.sidebar")}>
          <Switch checked={!settings.sidebarHidden} onChange={(shown) => update({ sidebarHidden: !shown })} label={<span className={styles.hidden}>{t("settings.sidebar")}</span>} />
        </Row>
        <Row label={t("settings.welcome")} hint={t("settings.welcome.hint")}>
          <span className={styles.buttons}>
            <Button data-testid="settings-tour" onClick={() => useModals.getState().open({ type: "tour" })}>
              {t("help.tour.play")}
            </Button>
            <Button data-testid="welcome-again" onClick={() => update({ welcomeSeen: false })}>
              {t("settings.welcome.again")}
            </Button>
          </span>
        </Row>
      </Card>
      <Card className={styles.card}>
        <Row label={t("settings.profile")}>
          <span className={styles.control}>
            <Select label={t("settings.profile")} value={settings.defaultProfileId} onChange={(defaultProfileId) => update({ defaultProfileId })} options={profiles.map((p) => ({ value: p.id, label: p.label }))} />
          </span>
        </Row>
        <Row label={t("settings.startFolder")} hint={settings.startFolder ?? t("settings.startFolder.home")}>
          <span className={styles.buttons}>
            {settings.startFolder && (
              <Button variant="ghost" onClick={() => update({ startFolder: null })}>
                {t("settings.startFolder.reset")}
              </Button>
            )}
            <Button onClick={() => void choose()}>{t("settings.startFolder.choose")}</Button>
          </span>
        </Row>
        <Row label={t("settings.mode")}>
          <Segmented
            label={t("settings.mode")}
            value={settings.defaultMode}
            onChange={(defaultMode) => update({ defaultMode })}
            options={(["improved", "plain"] as const).map((value) => ({ value, label: t(`settings.mode.${value}`) }))}
          />
        </Row>
        <Row label={t("settings.font")} hint={t("settings.font.hint")}>
          <span className={styles.control}>
            <TextField value={font} onChange={setFont} aria-label={t("settings.font")} onBlur={() => font.trim() && update({ terminalFont: font.trim() })} onKeyDown={(e) => e.key === "Enter" && e.currentTarget.blur()} />
          </span>
        </Row>
        <Row label={t("settings.fontSize")}>
          <span className={styles.control}>
            <Select label={t("settings.fontSize")} value={String(settings.terminalFontSize)} onChange={(v) => update({ terminalFontSize: Number(v) })} options={SIZES.map((value) => ({ value: value as string, label: value }))} />
          </span>
        </Row>
        <Row label={t("settings.scrollback")}>
          <span className={styles.control}>
            <Select label={t("settings.scrollback")} value={String(settings.scrollback)} onChange={(v) => update({ scrollback: Number(v) })} options={SCROLLBACK.map((value) => ({ value: value as string, label: grouped(Number(value)) }))} />
          </span>
        </Row>
        <Row label={t("settings.follows")} hint={t("settings.follows.hint")}>
          <Switch checked={settings.terminalFollowsTheme} onChange={(terminalFollowsTheme) => update({ terminalFollowsTheme })} label={<span className={styles.hidden}>{t("settings.follows")}</span>} />
        </Row>
        <Row label={t("settings.resume")} hint={t("settings.resume.hint")}>
          <Switch checked={settings.resumeHistory} onChange={(resumeHistory) => update({ resumeHistory })} label={<span className={styles.hidden}>{t("settings.resume")}</span>} />
        </Row>
      </Card>
      <h2 className={page.section}>{t("settings.alerts")}</h2>
      <Alerts />
      <h2 className={page.section}>{t("settings.folders")}</h2>
      <IndexedFolders />
      <h2 className={page.section}>{t("settings.claude")}</h2>
      <ClaudeSettings />
      <h2 className={page.section}>{t("settings.shortcuts")}</h2>
      <Shortcuts />
      <h2 className={page.section}>{t("settings.data")}</h2>
      <StoredData />
      <p className={page.muted}>{t("settings.privacy.history")}</p>
      <p className={page.muted}>{t("settings.privacy.output")}</p>
      <p className={page.muted}>{t("settings.about", { version: info?.version ?? "" })}</p>
    </div>
  );
}

function Alerts() {
  const settings = useSettings((s) => s.settings);
  const update = useSettings((s) => s.update);
  const quick = settings.quickTerminal;
  const { quickTerminal } = useCapabilities();
  const [recording, setRecording] = useState(false);
  const [invalid, setInvalid] = useState(false);
  const refused = useQuickProblem((s) => s.problem);
  const problem = invalid ? t("settings.shortcuts.invalid") : refused ? t(`quick.${refused.reason}`, { chord: chordText(refused.chord) }) : null;

  const apply = async (next: typeof quick) => {
    update({ quickTerminal: next });
    setInvalid(false);
    const reason = await applyQuickTerminal();
    // Said once, because the user has just asked for it.
    if (reason) useUi.getState().tell(t(`quick.${reason}`, { chord: chordText(next.chord) }));
  };
  const record = (event: KeyboardEvent) => {
    if (!recording || ["Control", "Shift", "Alt", "AltGraph", "Meta"].includes(event.key)) return;
    event.preventDefault();
    event.stopPropagation();
    setRecording(false);
    if (event.key === "Escape" || event.key === "Tab") return;
    const chord = chordOf(event);
    if (!chord) return setInvalid(true);
    void apply({ ...quick, chord });
  };

  return (
    <Card className={styles.card}>
      <Row label={t("settings.notifications")} hint={t("settings.notifications.hint")}>
        <Switch checked={settings.notifications} onChange={(notifications) => update({ notifications })} label={<span className={styles.hidden}>{t("settings.notifications")}</span>} />
      </Row>
      <Row label={t("settings.danger")} hint={t("settings.danger.hint")}>
        <Switch checked={settings.dangerWarnings} onChange={(dangerWarnings) => update({ dangerWarnings })} label={<span className={styles.hidden}>{t("settings.danger")}</span>} />
      </Row>
      {quickTerminal && (
        <>
          <Row label={t("quick.title")} hint={t("settings.quick.hint")}>
            <Switch checked={quick.enabled} onChange={(enabled) => void apply({ ...quick, enabled })} label={<span className={styles.hidden}>{t("quick.title")}</span>} />
          </Row>
          <Row label={t("settings.quick.chord")} {...(problem ? { hint: problem } : {})}>
            <button
              type="button"
              className={styles.chord}
              disabled={!quick.enabled}
              data-testid="quick-chord"
              data-capture-keys={recording || undefined}
              aria-label={`${recording ? t("settings.shortcuts.press") : chordText(quick.chord)} ${t("settings.shortcuts.change", { name: t("quick.title") })}`}
              onClick={() => setRecording(true)}
              onKeyDown={record}
              onBlur={() => setRecording(false)}
            >
              {recording ? t("settings.shortcuts.press") : chordText(quick.chord)}
            </button>
          </Row>
        </>
      )}
    </Card>
  );
}

function IndexedFolders() {
  const roots = useSettings((s) => s.settings.indexedRoots);
  const update = useSettings((s) => s.update);
  const add = async () => {
    const folder = await attempt(platform.files.pickFolder());
    if (folder && !roots.includes(folder)) update({ indexedRoots: [...roots, folder] });
  };
  return (
    <Card className={styles.card}>
      <Row label={t("settings.folders.roots")} hint={t(roots.length ? "settings.folders.hint" : "settings.folders.default")}>
        <Button data-testid="add-root" onClick={() => void add()}>
          {t("settings.folders.add")}
        </Button>
      </Row>
      {roots.map((root) => (
        <Row key={root} label={root}>
          <IconButton label={t("settings.folders.remove", { name: root })} onClick={() => update({ indexedRoots: roots.filter((r) => r !== root) })}>
            <Trash2 />
          </IconButton>
        </Row>
      ))}
    </Card>
  );
}

const KEPT_DAYS = [7, 30, 90, 180, 365];

function ClaudeSettings() {
  const bridge = useSettings((s) => s.settings.claudeBridge);
  const update = useSettings((s) => s.update);
  const set = (patch: Partial<typeof bridge>) => update({ claudeBridge: { ...bridge, ...patch } });
  const days = [...new Set([...KEPT_DAYS, bridge.keepDays])].sort((a, b) => a - b);
  const erase = async () => {
    const yes = await useUi.getState().ask({ title: t("settings.claude.deleteTitle"), body: t("settings.data.confirm.body"), action: t("action.delete"), danger: true });
    if (!yes) return;
    if ((await attempt(useClaude.getState().deleteEvents().then(() => true))) === null) return;
    useUi.getState().tell(t("settings.claude.deleted"));
  };
  return (
    <Card className={styles.card}>
      <Row label={t("settings.claude.enabled")} hint={t("settings.claude.enabled.hint")}>
        <Switch checked={bridge.enabled} onChange={(enabled) => set({ enabled })} label={<span className={styles.hidden}>{t("settings.claude.enabled")}</span>} />
      </Row>
      <Row label={t("settings.claude.wrap")} hint={t("settings.claude.wrap.hint")}>
        <Switch checked={bridge.wrapTypedClaude} disabled={!bridge.enabled} onChange={(wrapTypedClaude) => set({ wrapTypedClaude })} label={<span className={styles.hidden}>{t("settings.claude.wrap")}</span>} />
      </Row>
      <Row label={t("settings.claude.keep")}>
        <span className={styles.control}>
          <Select label={t("settings.claude.keep")} value={String(bridge.keepDays)} onChange={(v) => set({ keepDays: Number(v) })} options={days.map((d) => ({ value: String(d), label: t("settings.claude.days", { count: d }) }))} />
        </span>
      </Row>
      <Row label={t("settings.claude.stored")} hint={t("settings.claude.stored.hint")}>
        <Button data-testid="delete-claude-events" onClick={() => void erase()}>
          {t("settings.claude.delete")}
        </Button>
      </Row>
    </Card>
  );
}

function StoredData() {
  const [data, setData] = useState<StoredDataInfo[] | "loading" | "failed">("loading");
  const refresh = () => platform.state.stored().then(setData, () => setData("failed"));
  useEffect(() => void refresh(), []);

  const erase = async (kind: StoredDataInfo["kind"]) => {
    const name = t(`settings.data.${kind}`);
    const yes = await useUi.getState().ask({ title: t("settings.data.confirm", { name }), body: t("settings.data.confirm.body"), action: t("action.delete"), danger: true });
    if (!yes) return;
    if ((await attempt(platform.state.clear(kind).then(() => true))) === null) return;
    // Deleted settings take effect at once.
    if (kind === "settings") await useSettings.getState().load();
    await refresh();
  };

  return (
    <Card className={styles.card}>
      {data === "loading" && (
        <div className={styles.row}>
          <Skeleton lines={2} />
        </div>
      )}
      {data === "failed" && (
        <div className={styles.row}>
          <span className={styles.label}>{t("settings.data.failed")}</span>
          <Button onClick={() => void refresh()}>{t("action.retry")}</Button>
        </div>
      )}
      {Array.isArray(data) && data.length === 0 && <div className={styles.row}>{t("settings.data.empty")}</div>}
      {Array.isArray(data) &&
        data.map((item) => (
          <Row key={item.kind} label={t(`settings.data.${item.kind}`)} hint={[bytes(item.bytes), item.items === null ? null : t("settings.data.items", { count: item.items })].filter(Boolean).join(" · ")}>
            <IconButton label={t("settings.data.delete", { name: t(`settings.data.${item.kind}`) })} onClick={() => void erase(item.kind)}>
              <Trash2 />
            </IconButton>
          </Row>
        ))}
    </Card>
  );
}
