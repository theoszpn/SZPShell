// One session over time (SPEC 8.4.4). Subagents share lanes, marks closer than their own width are
// gathered under a count, and no text is ever laid over other text: a six-hour night stays readable.
import { primaryKey } from "../../lib/os";
import type { ClaudeEvent, ClaudeSession, ClaudeSubagent } from "@szpshell/core/types";
import { Ban, CircleCheck, CircleHelp, CircleX, GitCommitHorizontal, MessageSquare, Minimize2, Minus, Plus, TriangleAlert, type LucideIcon } from "lucide-react";
import { useEffect, useLayoutEffect, useMemo, useRef, useState, type KeyboardEvent, type ReactNode } from "react";
import { Button, IconButton } from "../../components/Button";
import { cx } from "../../components/cx";
import { Select } from "../../components/Field";
import { t } from "../../i18n";
import { grouped } from "../../lib/format";
import { useNow } from "../../lib/useNow";
import { useClaude } from "../../state/claude";
import { elapsed, sessionDuration } from "./model/age";
import { actionText, eventText } from "./model/events";
import { byAttention } from "./model/order";
import { cluster, clockRange, KINDS, kindOf, packLanes, pauses, rangeFacts, ticks, type Kind } from "./model/timeline";
import { clockTime, sessionName } from "./model/words";
import { StateBadge } from "./StateBadge";
import { isSilent } from "./model/bridge";
import styles from "./timeline.module.css";

/** Widths in pixels used to lay marks out. */
const MARK = 22;
const MIN_BAR = 16;
const GLYPH = 7;
const TICK = 72;
const MAX_ZOOM = 32;

type Point = Exclude<Kind, "agents" | "pauses">;
const POINTS: Point[] = ["prompts", "tests", "commits", "questions", "refusals", "compactions", "errors"];

const ICONS: Record<Point, LucideIcon> = {
  prompts: MessageSquare,
  tests: CircleCheck,
  commits: GitCommitHorizontal,
  questions: CircleHelp,
  refusals: Ban,
  compactions: Minimize2,
  errors: TriangleAlert,
};

/** True when the words can be written inside a shape of that width. */
function fits(width: number, words: string): boolean {
  return width >= words.length * GLYPH + MARK;
}

type Picked = { type: "events"; events: ClaudeEvent[] } | { type: "agent"; agent: ClaudeSubagent } | { type: "pause"; from: number; to: number } | null;

export function Timeline({ sessions }: { sessions: ClaudeSession[] }) {
  const selected = useClaude((s) => s.selected);
  const ordered = [...sessions].sort(byAttention);
  // A night, or the session with the most to show, when nothing was chosen.
  const session = sessions.find((s) => s.id === selected) ?? ordered.find((s) => s.night) ?? ordered[0]!;
  return <One key={session.id} session={session} sessions={ordered} />;
}

function One({ session, sessions }: { session: ClaudeSession; sessions: ClaudeSession[] }) {
  const events = useClaude((s) => s.events[session.id]);
  const open = session.endedAt === null;
  const live = open && session.terminalId !== null;
  const now = useNow(open);
  const [off, setOff] = useState<Set<Kind>>(new Set());
  const [zoom, setZoom] = useState(1);
  const [width, setWidth] = useState(0);
  const [picked, setPicked] = useState<Picked>(null);
  const [from, setFrom] = useState("");
  const [to, setTo] = useState("");
  const viewport = useRef<HTMLDivElement>(null);

  useEffect(() => void useClaude.getState().loadEvents(session.id), [session.id]);
  useLayoutEffect(() => {
    const element = viewport.current;
    if (!element) return;
    const measure = () => setWidth(element.clientWidth);
    measure();
    const sizes = new ResizeObserver(measure);
    sizes.observe(element);
    return () => sizes.disconnect();
  }, [events !== undefined]);

  const list = events ?? [];
  const start = session.startedAt;
  const end = Math.max(start + 60_000, start + sessionDuration(session, now));
  const inner = Math.max(0, width * zoom);
  const usable = Math.max(1, inner - MARK);
  const x = (time: number) => MARK / 2 + ((time - start) / (end - start)) * usable;
  const msPerPixel = (end - start) / usable;

  const paused = useMemo(() => pauses(list, end), [list, end]);
  const bars = session.subagents.map((agent) => {
    const left = x(agent.startedAt);
    return { agent, left, width: Math.max(MIN_BAR, x(agent.endedAt ?? end) - left) };
  });
  const lanes = packLanes(bars.map((b) => ({ id: b.agent.id, start: b.left, end: b.left + b.width })), 2);
  const counts = (kind: Kind) => (kind === "agents" ? session.subagents.length : kind === "pauses" ? paused.length : list.filter((e) => kindOf(e) === kind).length);

  const zoomTo = (next: number) => {
    const element = viewport.current;
    const value = Math.max(1, Math.min(MAX_ZOOM, next));
    // The middle of what is on screen stays in the middle.
    const middle = element ? (element.scrollLeft + element.clientWidth / 2) / Math.max(1, inner) : 0;
    setZoom(value);
    requestAnimationFrame(() => element && (element.scrollLeft = middle * width * value - element.clientWidth / 2));
  };

  useEffect(() => {
    const element = viewport.current;
    if (!element) return;
    // Registered by hand: the wheel must be stopped from zooming the whole window.
    const wheel = (event: WheelEvent) => {
      // A trackpad pinch arrives as Control+wheel on every computer.
      if (!event.ctrlKey && !primaryKey(event)) return;
      event.preventDefault();
      zoomTo(zoom * (event.deltaY < 0 ? 1.25 : 0.8));
    };
    element.addEventListener("wheel", wheel, { passive: false });
    return () => element.removeEventListener("wheel", wheel);
  });

  const onKey = (event: KeyboardEvent) => {
    if (event.key === "+" || event.key === "=") return zoomTo(zoom * 2);
    if (event.key === "-") return zoomTo(zoom / 2);
    if (event.key === "0") return zoomTo(1);
    if (event.key !== "ArrowLeft" && event.key !== "ArrowRight") return;
    const items = [...viewport.current!.querySelectorAll<HTMLElement>("[data-item]")].sort((a, b) => a.offsetLeft - b.offsetLeft);
    if (items.length === 0) return;
    event.preventDefault();
    const at = items.indexOf(document.activeElement as HTMLElement);
    const next = at < 0 ? 0 : Math.max(0, Math.min(items.length - 1, at + (event.key === "ArrowRight" ? 1 : -1)));
    items[next]!.focus();
  };

  const rows: Array<{ key: string; label: string; lanes?: number; content: ReactNode }> = [];
  rows.push({
    key: "session",
    label: t("claude.timeline.session"),
    content: (
      <>
        <span className={styles.span} style={{ left: x(start), width: Math.max(MIN_BAR, x(end) - x(start)) }} />
        {!off.has("pauses") &&
          paused.map((pause) => (
            <button
              key={pause.id}
              type="button"
              data-item
              tabIndex={-1}
              className={styles.pause}
              style={{ left: x(pause.start), width: Math.max(MIN_BAR, x(pause.end) - x(pause.start)) }}
              aria-label={t("claude.timeline.pause", { from: clockTime(pause.start), to: clockTime(pause.end) })}
              title={t("claude.timeline.pause", { from: clockTime(pause.start), to: clockTime(pause.end) })}
              onClick={() => setPicked({ type: "pause", from: pause.start, to: pause.end })}
            >
              {fits(x(pause.end) - x(pause.start), t("claude.timeline.limitPause")) && <span>{t("claude.timeline.limitPause")}</span>}
            </button>
          ))}
      </>
    ),
  });
  if (!off.has("agents") && bars.length > 0) {
    rows.push({
      key: "agents",
      label: t("claude.details.subagents"),
      lanes: lanes.lanes,
      content: bars.map(({ agent, left, width: w }) => {
        const label = agent.task || agent.type;
        const spoken = agent.task && agent.type ? `${agent.type} · ${agent.task}` : label;
        const name = t("claude.timeline.agent", { task: spoken, state: t(`claude.agents.state.${agent.state}`), from: clockTime(agent.startedAt), to: agent.endedAt ? clockTime(agent.endedAt) : t("claude.timeline.stillRunning") });
        const Icon = agent.state === "failed" && fits(w, "") ? CircleX : null;
        const written = w >= 8 * GLYPH;
        const initial = Icon ? null : (
          <span className={styles.initial} aria-hidden>
            {(agent.type || label).charAt(0).toUpperCase()}
          </span>
        );
        return (
          <button
            key={agent.id}
            type="button"
            data-item
            data-testid="timeline-agent"
            data-lane={lanes.of.get(agent.id)}
            tabIndex={-1}
            className={cx(styles.bar, styles[`bar-${agent.state}`], agent.endedAt === null && styles.openEnd)}
            style={{ left, width: w, top: `calc(var(--timeline-lane) * ${lanes.of.get(agent.id) ?? 0})` }}
            aria-label={name}
            title={name}
            aria-pressed={picked?.type === "agent" && picked.agent.id === agent.id}
            onClick={() => setPicked({ type: "agent", agent })}
          >
            {Icon && <Icon aria-hidden />}
            {written ? <span>{label}</span> : initial}
          </button>
        );
      }),
    });
  }
  for (const kind of POINTS) {
    const own = list.filter((e) => kindOf(e) === kind);
    if (off.has(kind) || own.length === 0) continue;
    rows.push({
      key: kind,
      label: t(`claude.timeline.kind.${kind}`),
      content: cluster(own, MARK * msPerPixel).map((group) => {
        // Several runs close together: the last one is what stands.
        const failed = kind === "tests" && group.items[group.items.length - 1]!.details.passed === false;
        const result = t(failed ? "claude.summary.failed" : "claude.summary.passed");
        const Icon = failed ? CircleX : ICONS[kind];
        const name =
          group.items.length === 1
            ? `${clockTime(group.time)} ${eventText(group.items[0]!)}${kind === "tests" ? ` · ${result}` : ""}`
            : `${t("claude.timeline.group", { count: group.items.length, kind: t(`claude.timeline.kind.${kind}`), time: clockTime(group.time) })}${kind === "tests" ? `, ${t("claude.timeline.lastResult", { result })}` : ""}`;
        return (
          <button
            key={`${group.time}-${group.items.length}`}
            type="button"
            data-item
            data-testid="timeline-mark"
            data-kind={kind}
            tabIndex={-1}
            className={cx(styles.mark, styles[`mark-${kind}`], failed && styles.failed)}
            style={{ left: x(group.time) }}
            aria-label={name}
            title={name}
            onClick={() => setPicked({ type: "events", events: group.items })}
          >
            <Icon aria-hidden />
            {group.items.length > 1 && <sup>{group.items.length}</sup>}
          </button>
        );
      }),
    });
  }

  const marks = ticks(start, end, Math.max(2, Math.floor(inner / TICK)));
  const range = clockRange(from, to, start);

  return (
    <div className={styles.timeline} data-testid="claude-timeline">
      <div className={styles.toolbar}>
        <span className={styles.session}>
          <Select label={t("claude.timeline.choose")} value={session.id} onChange={(id) => useClaude.getState().select(id)} options={sessions.map((s) => ({ value: s.id, label: sessionName(s) }))} />
        </span>
        <StateBadge session={session} />
        <span className={styles.muted}>
          {isSilent(session) ? t("claude.head.bridgeOff") : t("claude.timeline.length", { from: clockTime(start), to: clockTime(end), time: elapsed(sessionDuration(session, now)) })}
        </span>
        <span className={styles.gap} />
        <span className={styles.zoom}>
          <IconButton size="s" label={t("claude.timeline.zoomOut")} data-testid="zoom-out" disabled={zoom <= 1} onClick={() => zoomTo(zoom / 2)}>
            <Minus />
          </IconButton>
          <Button size="s" variant="ghost" title={t("claude.timeline.fit")} onClick={() => zoomTo(1)}>
            ×{zoom < 10 ? grouped(Number(zoom.toFixed(1))) : Math.round(zoom)}
          </Button>
          <IconButton size="s" label={t("claude.timeline.zoomIn")} data-testid="zoom-in" disabled={zoom >= MAX_ZOOM} onClick={() => zoomTo(zoom * 2)}>
            <Plus />
          </IconButton>
        </span>
      </div>
      <div className={styles.filters} role="group" aria-label={t("claude.timeline.filters")}>
        {KINDS.filter((kind) => counts(kind) > 0).map((kind) => (
          <button
            key={kind}
            type="button"
            className={styles.filter}
            aria-pressed={!off.has(kind)}
            data-testid={`filter-${kind}`}
            onClick={() => setOff((before) => new Set(before.has(kind) ? [...before].filter((k) => k !== kind) : [...before, kind]))}
          >
            {t(`claude.timeline.kind.${kind}`)}
            <span>{counts(kind)}</span>
          </button>
        ))}
      </div>

      {events !== undefined && <Legend kinds={POINTS.filter((kind) => !off.has(kind) && counts(kind) > 0)} agents={!off.has("agents") && session.subagents.length > 0} />}

      {events === undefined ? (
        <p className={styles.muted}>{t("claude.timeline.loading")}</p>
      ) : (
        <div className={styles.chart}>
          <div className={styles.labels} aria-hidden>
            <span className={styles.axisLabel} />
            {rows.map((row) => (
              <span key={row.key} className={styles.label} style={row.lanes ? { height: `calc(var(--timeline-lane) * ${row.lanes} + var(--space-2))` } : undefined}>
                {row.label}
              </span>
            ))}
          </div>
          <div ref={viewport} className={styles.viewport} tabIndex={0} role="group" aria-label={t("claude.timeline.chart")} onKeyDown={onKey}>
            <div className={styles.inner} style={{ width: inner || undefined }}>
              <div className={styles.axis} aria-hidden>
                {marks.map((tick) =>
                  x(tick) > TICK / 3 && x(tick) < inner - TICK / 3 ? (
                    <span key={tick} style={{ left: x(tick) }}>
                      {clockTime(tick)}
                    </span>
                  ) : null,
                )}
              </div>
              {marks.map((tick) => (
                <span key={tick} className={styles.gridline} style={{ left: x(tick) }} aria-hidden />
              ))}
              {rows.map((row) => (
                <div key={row.key} className={styles.row} data-row={row.key} style={row.lanes ? { height: `calc(var(--timeline-lane) * ${row.lanes} + var(--space-2))` } : undefined}>
                  <div className={styles.track}>{row.content}</div>
                </div>
              ))}
              {live && <span className={styles.now} style={{ left: x(now) }} role="img" aria-label={t("claude.timeline.now")} title={t("claude.timeline.now")} />}
            </div>
          </div>
        </div>
      )}
      {events !== undefined && list.length === 0 && <p className={styles.muted}>{t(session.source === "limited" && !isSilent(session) ? "claude.limited" : "claude.timeline.empty")}</p>}

      <div className={styles.below}>
        <section className={styles.panel} data-testid="timeline-detail">
          <h2>{t("claude.timeline.detail")}</h2>
          <PickedDetail picked={picked} />
        </section>
        <section className={styles.panel} data-testid="timeline-range">
          <h2>{t("claude.range.title")}</h2>
          <div className={styles.range}>
            <label>
              {t("claude.range.from")}
              <input type="time" value={from} data-testid="range-from" onChange={(e) => setFrom(e.target.value)} />
            </label>
            <label>
              {t("claude.range.to")}
              <input type="time" value={to} data-testid="range-to" onChange={(e) => setTo(e.target.value)} />
            </label>
          </div>
          {range ? <Range events={list} agents={session.subagents} from={range.from} to={range.to} /> : <p className={styles.muted}>{t("claude.range.hint")}</p>}
        </section>
      </div>
    </div>
  );
}

/** What the marks and letters of the chart mean: none of them says it by colour alone. */
function Legend({ kinds, agents }: { kinds: Point[]; agents: boolean }) {
  if (kinds.length === 0 && !agents) return null;
  const entry = (Icon: LucideIcon, words: string, tone?: string) => (
    <li key={words}>
      <Icon aria-hidden className={tone} />
      {words}
    </li>
  );
  return (
    <ul className={styles.legend} aria-label={t("claude.timeline.legend")} data-testid="timeline-legend">
      {kinds.flatMap((kind) =>
        kind === "tests"
          ? [entry(CircleCheck, t("claude.timeline.legend.passed"), styles["mark-tests"]), entry(CircleX, t("claude.timeline.legend.failed"), styles["mark-errors"])]
          : [entry(ICONS[kind], t(`claude.timeline.kind.${kind}`), styles[`mark-${kind}`])],
      )}
      {kinds.length > 0 && <li>{t("claude.timeline.legend.count")}</li>}
      {agents && <li>{t("claude.timeline.legend.initial")}</li>}
    </ul>
  );
}

function PickedDetail({ picked }: { picked: Picked }) {
  if (!picked) return <p className={styles.muted}>{t("claude.timeline.pickHint")}</p>;
  if (picked.type === "pause") return <p>{t("claude.timeline.pause", { from: clockTime(picked.from), to: clockTime(picked.to) })}</p>;
  if (picked.type === "agent") {
    const { agent } = picked;
    return (
      <div className={styles.picked}>
        <p>
          <strong>{agent.task || agent.type}</strong>
        </p>
        <p className={styles.muted}>
          {[agent.type, t(`claude.agents.state.${agent.state}`), `${clockTime(agent.startedAt)} → ${agent.endedAt ? clockTime(agent.endedAt) : t("claude.timeline.stillRunning")}`, agent.model, agent.tokens === null ? null : grouped(agent.tokens)]
            .filter(Boolean)
            .join(" · ")}
        </p>
        {agent.lastAction && <p className={styles.mono}>{actionText(agent.lastAction)}</p>}
        {agent.finalMessage && <p>{agent.finalMessage}</p>}
      </div>
    );
  }
  return (
    <ul className={styles.events}>
      {picked.events.map((event, i) => (
        <li key={`${event.time}-${i}`}>
          <time>{clockTime(event.time)}</time>
          <span>
            {eventText(event)}
            {event.type === "test-run" && <strong> · {t(event.details.passed === false ? "claude.summary.failed" : "claude.summary.passed")}</strong>}
            {event.details.message && <span className={styles.muted}> {event.details.message}</span>}
            {event.details.reason && event.type === "permission-denied" && <span className={styles.muted}> {event.details.reason}</span>}
          </span>
        </li>
      ))}
    </ul>
  );
}

function Range({ events, agents, from, to }: { events: ClaudeEvent[]; agents: ClaudeSubagent[]; from: number; to: number }) {
  const facts = rangeFacts(events, agents, from, to);
  const counts: Array<[string, string | number]> = [
    [t("claude.summary.prompts"), facts.prompts],
    [t("claude.summary.subagents"), t("claude.range.agents", { started: facts.agents.started, finished: facts.agents.finished, failed: facts.agents.failed })],
    [t("claude.summary.tests"), t("claude.range.tests", { total: facts.tests.total, failed: facts.tests.failed })],
    [t("claude.summary.commits"), facts.commits],
    [t("claude.timeline.kind.questions"), facts.questions],
    [t("claude.timeline.kind.refusals"), facts.refusals],
    [t("claude.summary.compactions"), facts.compactions],
    [t("claude.summary.pauses"), facts.pauses],
    [t("claude.summary.errors"), facts.errors],
  ];
  return (
    <div data-testid="range-summary">
      <p>{t("claude.range.saw", { from: clockTime(from), to: clockTime(to) })}</p>
      <dl className={styles.counts}>
        {counts.map(([label, value]) => (
          <div key={label}>
            <dt>{label}</dt>
            <dd>{value}</dd>
          </div>
        ))}
      </dl>
      {facts.items.length === 0 ? (
        <p className={styles.muted}>{t("claude.range.nothing")}</p>
      ) : (
        <ul className={cx(styles.events, styles.long)} tabIndex={0} aria-label={t("claude.range.list")}>
          {facts.items.map((event, i) => (
            <li key={`${event.time}-${i}`}>
              <time>{clockTime(event.time)}</time>
              <span>{eventText(event)}</span>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}
