// The control room of Claude Code (SPEC 8): one bar with the four views, the plan limits and who needs
// the user; below it, the chosen view.
import type { ClaudeSession } from "@szpshell/core/types";
import { Bot, Copy, Hand, History, Library as LibraryIcon, Moon, PanelBottom, PanelRight, Pin, PinOff, Plus } from "lucide-react";
import { useEffect } from "react";
import { Button, IconButton } from "../../components/Button";
import { Segmented } from "../../components/Choice";
import { EmptyState, ErrorState, Skeleton } from "../../components/Feedback";
import { Callout } from "../../components/Text";
import { t } from "../../i18n";
import { useClaude, type ClaudeMode } from "../../state/claude";
import { useSettings } from "../../state/settings";
import { isMac } from "../../lib/os";
import { useChrome } from "../../shell/chrome";
import { cx } from "../../components/cx";
import { useUi } from "../../state/ui";
import { copyText, hasTerminal, showTerminal } from "./actions";
import { Dashboard } from "./Dashboard";
import { Limits } from "./Limits";
import { byAttention } from "./model/order";
import { installCommand } from "./NewSession";
import { Sessions } from "./Sessions";
import { Timeline } from "./Timeline";
import styles from "./claude.module.css";

const MODES: ClaudeMode[] = ["sessions", "dashboard", "timeline"];
const VIEWS = { sessions: Sessions, dashboard: Dashboard, timeline: Timeline };

export function ClaudeView() {
  const loaded = useClaude((s) => s.loaded);
  const installed = useClaude((s) => s.installed);
  const map = useClaude((s) => s.sessions);
  const mode = useClaude((s) => s.mode);
  const open = useClaude((s) => s.openDialog);
  const bridge = useSettings((s) => s.settings.claudeBridge.enabled);
  const immersive = useChrome((s) => s.immersive);
  const hidden = useChrome((s) => s.hidden);
  const desktop = useSettings((s) => s.info?.platform === "desktop");
  const panelOpen = useUi((s) => s.panel !== null);
  // With the top away, the window's own buttons lie over whatever comes first.
  const caption = desktop && !isMac() && immersive && !panelOpen;
  const sessions = Object.values(map);
  const asking = sessions.filter((s) => s.state.value === "needs-you").sort(byAttention);

  // Claude Code may have been installed since the window opened.
  useEffect(() => void useClaude.getState().refresh(), []);

  const go = (session: ClaudeSession) => {
    if (hasTerminal(session)) showTerminal(session.id);
    else open({ type: "details", sessionId: session.id });
  };

  const View = VIEWS[mode];
  let body;
  if (loaded === "loading") body = <Skeleton lines={6} />;
  else if (loaded === "failed") {
    body = <ErrorState title={t("claude.failed")} action={<Button onClick={() => void useClaude.getState().refresh()}>{t("action.retry")}</Button>} />;
  } else if (sessions.length > 0) body = <View sessions={sessions} />;
  else if (!installed) {
    body = (
      <div data-testid="claude-missing">
        <EmptyState icon={<Bot />} title={t("claude.missing.title")}>
          {t("claude.missing.body")}
        </EmptyState>
        <div className={styles.install}>
          <code>{installCommand()}</code>
          <IconButton size="s" label={t("claude.missing.copy")} onClick={() => copyText(installCommand(), t("claude.copied"))}>
            <Copy />
          </IconButton>
        </div>
      </div>
    );
  } else {
    body = (
      <div data-testid="claude-empty">
        <EmptyState
          icon={<Bot />}
          title={t("claude.empty.title")}
          action={
            <span className={styles.buttons}>
              <Button variant="primary" icon={<Plus />} onClick={() => open({ type: "new", night: false })}>
                {t("claude.action.new")}
              </Button>
              <Button icon={<History />} onClick={() => open({ type: "past" })}>
                {t("claude.action.past")}
              </Button>
            </span>
          }
        >
          {t("claude.empty.body")}
        </EmptyState>
      </div>
    );
  }

  return (
    <div className={styles.view} data-testid="view-claude">
      <h1 className={styles.hidden}>{t("claude.title")}</h1>
      <div className={cx(styles.head, immersive && styles.over, hidden && styles.away)} data-testid="claude-head" data-chrome data-hidden={hidden}>
        <header className={styles.bar}>
        <Segmented label={t("claude.views")} value={mode} onChange={(next) => useClaude.getState().setMode(next)} options={MODES.map((value) => ({ value, label: <span data-testid={`claude-mode-${value}`}>{t(`claude.view.${value}`)}</span> }))} />
        {asking.length > 0 && (
          <button type="button" className={styles.attention} data-testid="claude-attention" onClick={() => go(asking[0]!)}>
            <Hand aria-hidden />
            {t("claude.attention", { count: asking.length })}
          </button>
        )}
        <Limits />
        <span className={styles.tools}>
          {mode === "sessions" && sessions.length > 0 && <ViewToggles count={sessions.length} />}
          <IconButton label={t("claude.action.past")} data-testid="open-past" disabled={!installed} onClick={() => open({ type: "past" })}>
            <History />
          </IconButton>
          <IconButton label={t("claude.action.library")} data-testid="open-library" onClick={() => open({ type: "library" })}>
            <LibraryIcon />
          </IconButton>
          <IconButton label={t("claude.action.night")} data-testid="open-night" disabled={!installed} onClick={() => open({ type: "new", night: true })}>
            <Moon />
          </IconButton>
          <Button variant="primary" icon={<Plus />} data-testid="new-session-button" disabled={!installed} onClick={() => open({ type: "new", night: false })}>
            {t("claude.action.new")}
          </Button>
        </span>
        </header>
      </div>
      {!bridge && (
        <div className={styles.banner} data-caption={caption || undefined} data-lights={(isMac() && immersive) || undefined} data-testid="bridge-off">
          <Callout tone="warning">
            {t("claude.bridgeOff")}{" "}
            <button type="button" className={styles.link} onClick={() => useUi.getState().show("settings")}>
              {t("claude.bridgeOff.settings")}
            </button>
          </Callout>
        </div>
      )}
      <div className={styles.body}>{body}</div>
    </div>
  );
}

/** What the Sessions view shows around its terminals, and whether the top hides. All remembered. */
function ViewToggles({ count }: { count: number }) {
  const strip = useClaude((s) => s.strip);
  const details = useClaude((s) => s.details);
  const autoHide = useClaude((s) => s.autoHide);
  const toggle = useClaude((s) => s.toggle);
  return (
    <span className={styles.toggles}>
      <IconButton label={t("claude.toggle.strip")} data-testid="toggle-session-strip" active={strip} disabled={count < 2} onClick={() => toggle("strip")}>
        <PanelBottom />
      </IconButton>
      <IconButton label={t("claude.toggle.details")} data-testid="toggle-session-details" active={details} onClick={() => toggle("details")}>
        <PanelRight />
      </IconButton>
      <IconButton label={t("claude.toggle.autoHide")} data-testid="toggle-autohide" active={autoHide} onClick={() => toggle("autoHide")}>
        {autoHide ? <PinOff /> : <Pin />}
      </IconButton>
    </span>
  );
}
