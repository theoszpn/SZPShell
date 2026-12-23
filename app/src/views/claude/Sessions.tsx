// The sessions as real terminals (SPEC 8.4): one large, or up to four side by side, with the others in a
// strip below and the chosen one's details at the right. Both can be put away.
import { isMac } from "../../lib/os";
import type { ClaudeSession } from "@szpshell/core/types";
import { useEffect } from "react";
import { cx } from "../../components/cx";
import { ownTerminal, useClaude } from "../../state/claude";
import { useSettings } from "../../state/settings";
import { useTerminals } from "../../state/terminals";
import { useUi } from "../../state/ui";
import { useChrome } from "../../shell/chrome";
import { DetailsPanel } from "./DetailsPanel";
import { MiniCard } from "./MiniCard";
import { arrangeCells } from "./model/cells";
import { byAttention } from "./model/order";
import { SessionCell } from "./SessionCell";
import styles from "./sessions.module.css";

export function Sessions({ sessions }: { sessions: ClaudeSession[] }) {
  const infos = useTerminals((s) => s.infos);
  const slots = useClaude((s) => s.slots);
  const owners = useClaude((s) => s.owners);
  const bridge = useSettings((s) => s.settings.claudeBridge.enabled);
  const selected = useClaude((s) => s.selected);
  const strip = useClaude((s) => s.strip);
  const details = useClaude((s) => s.details);
  const immersive = useChrome((s) => s.immersive);
  const desktop = useSettings((s) => s.info?.platform === "desktop");
  const sidebarHidden = useSettings((s) => s.settings.sidebarHidden);
  // A side panel, further right, is what the window's buttons lie over then.
  const panelOpen = useUi((s) => s.panel !== null);

  const arranged = arrangeCells(sessions, slots, selected, (s) => {
    const terminalId = ownTerminal({ sessions: { [s.id]: s }, owners }, s.id);
    // A terminal just lost, and still running, may be about to get its next session: the place waits.
    return terminalId !== null && infos[terminalId] !== undefined && (s.terminalId !== null || infos[terminalId].state !== "exited");
  });
  const key = `${arranged.slots.join(",")}|${arranged.selected}`;
  // A chosen session not listed yet (just started) is left chosen: it arrives in a moment.
  const waiting = selected !== null && !sessions.some((s) => s.id === selected);
  useEffect(() => {
    if (!waiting && key !== `${slots.join(",")}|${selected}`) useClaude.setState({ slots: arranged.slots, selected: arranged.selected });
  }, [key, waiting]); // eslint-disable-line

  const shown = arranged.slots.flatMap((id) => sessions.find((s) => s.id === id) ?? []);
  const chosen = shown.find((s) => s.id === arranged.selected) ?? shown[0];
  if (!chosen) return null;

  return (
    // The window's own buttons lie over the top right when the strip is away: the cells make room.
    <div className={styles.sessions} data-testid="claude-sessions" data-caption={(desktop && !isMac() && immersive && !panelOpen && bridge) || undefined}
      data-lights={isMac() && immersive && bridge ? (sidebarHidden ? "edge" : "rail") : undefined}>
      <div className={styles.main}>
        <div className={styles.cells} data-count={shown.length} data-testid="session-cells">
          {shown.map((session) => (
            <SessionCell key={session.id} session={session} chosen={session.id === chosen.id} several={shown.length > 1} />
          ))}
        </div>
        {strip && sessions.length > 1 && (
          <div className={cx(styles.strip)} data-testid="session-strip">
            {/* Those that need the user come first. */}
            {[...sessions].sort(byAttention).map((each) => (
              <MiniCard key={each.id} session={each} current={each.id === chosen.id} shown={arranged.slots.includes(each.id)} several={shown.length > 1} full={shown.length >= 4} />
            ))}
          </div>
        )}
      </div>
      {details && <DetailsPanel key={chosen.id} session={chosen} />}
    </div>
  );
}
