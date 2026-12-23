// What the interface knows about Claude Code sessions, and what is open in the Claude view. Terminal
// output never passes through here.
import type { ClaudeEvent, ClaudeLimits, ClaudeSession, Timed } from "@szpshell/core/types";
import { create } from "zustand";
import { platform } from "../platform";
import { wantsAwake } from "../views/claude/model/awake";
import { chooseCell, pinCell, unpinCell } from "../views/claude/model/cells";
import { receiveSession } from "../views/claude/model/takeover";
import { useTerminals } from "./terminals";

export type ClaudeMode = "sessions" | "dashboard" | "timeline";

/** What the Sessions view shows around the terminals; remembered with the view. */
export type ClaudeToggle = "strip" | "details" | "autoHide";

/** The shell opened beside a session; `ratio` is the share of the cell the session keeps. */
export interface Beside {
  terminalId: string;
  ratio: number;
}

export interface NewRequest {
  night: boolean;
  folder?: string | null;
  prompt?: string;
  /** Opened from a workspace: the session gets a pane there as well. */
  pane?: boolean;
  /** A past session to resume or copy: its folder is fixed and it starts only on the form's button. */
  resume?: { id: string; fork: boolean; title: string };
}

export type ClaudeDialog =
  | ({ type: "new" } & NewRequest)
  | { type: "past" }
  | { type: "library" }
  | { type: "composer"; sessionId: string }
  | { type: "summary"; sessionId: string }
  | { type: "details"; sessionId: string }
  | { type: "rename"; sessionId: string }
  | null;

interface ClaudeState {
  loaded: "loading" | "ready" | "failed";
  installed: boolean;
  version: string | null;
  sessions: Record<string, ClaudeSession>;
  /** By terminal id, the session that last had it: how `/clear` and `/resume` are recognised. */
  owners: Record<string, string>;
  limits: Timed<ClaudeLimits> | null;
  /** Events of the sessions whose history was asked for. */
  events: Record<string, ClaudeEvent[]>;
  mode: ClaudeMode;
  selected: string | null;
  /** The sessions on screen in the Sessions view, in their places (1 to 4). */
  slots: string[];
  /** The bottom strip of sessions. */
  strip: boolean;
  /** The details panel at the right. */
  details: boolean;
  /** The title strip and the bar slide away in the Sessions view. */
  autoHide: boolean;
  /** By session id. In memory only: a restart does not bring these shells back. */
  beside: Record<string, Beside>;
  drafts: Record<string, string>;
  dialog: ClaudeDialog;
  setMode: (mode: ClaudeMode) => void;
  /** Chooses a session: one not on screen takes the place of the chosen cell. */
  select: (id: string) => void;
  /** Shows a session beside the others, when there is room. */
  pin: (id: string) => void;
  unpin: (id: string) => void;
  toggle: (what: ClaudeToggle) => void;
  setSlots: (slots: string[]) => void;
  setDraft: (id: string, text: string) => void;
  openDialog: (dialog: ClaudeDialog) => void;
  loadEvents: (id: string) => Promise<void>;
  refresh: () => Promise<void>;
  deleteEvents: () => Promise<void>;
  /** Takes an ended session off the list, with its stored events. */
  remove: (id: string) => Promise<boolean>;
}

const KEPT = "szpshell.claude-view";

interface Kept {
  mode: ClaudeMode;
  drafts: Record<string, string>;
  strip: boolean;
  details: boolean;
  autoHide: boolean;
}

const DEFAULTS: Kept = { mode: "sessions", drafts: {}, strip: true, details: true, autoHide: true };

/** Reads what was remembered. "grid" and "focus", the two views before Sessions, become "sessions". */
export function parseKept(text: string | null): Kept {
  try {
    const stored = JSON.parse(text ?? "{}") as Partial<Record<keyof Kept, unknown>>;
    const flag = (value: unknown, otherwise: boolean) => (typeof value === "boolean" ? value : otherwise);
    return {
      mode: stored.mode === "dashboard" || stored.mode === "timeline" ? stored.mode : "sessions",
      drafts: (stored.drafts as Kept["drafts"] | undefined) ?? {},
      strip: flag(stored.strip, DEFAULTS.strip),
      details: flag(stored.details, DEFAULTS.details),
      autoHide: flag(stored.autoHide, DEFAULTS.autoHide),
    };
  } catch {
    return DEFAULTS;
  }
}

function kept(): Kept {
  try {
    return parseKept(localStorage.getItem(KEPT));
  } catch {
    return DEFAULTS;
  }
}

const keep = ({ mode, drafts, strip, details, autoHide }: Kept) => {
  try {
    localStorage.setItem(KEPT, JSON.stringify({ mode, drafts, strip, details, autoHide }));
  } catch {
    // A full or refused store only loses the convenience.
  }
};

export const useClaude = create<ClaudeState>((set, get) => ({
  loaded: "loading",
  installed: false,
  version: null,
  sessions: {},
  owners: {},
  limits: null,
  events: {},
  ...kept(),
  selected: null,
  slots: [],
  beside: {},
  dialog: null,
  setMode(mode) {
    set({ mode });
    keep(get());
  },
  select: (id) => set((s) => ({ slots: chooseCell(s.slots, s.selected, id), selected: id })),
  pin: (id) =>
    set((s) => {
      // A session without a terminal has nothing to keep beside the others.
      const known = s.sessions[id];
      if (known && !(known.terminalId && useTerminals.getState().infos[known.terminalId])) return {};
      return { slots: pinCell(s.slots, id) };
    }),
  unpin: (id) => set((s) => unpinCell(s.slots, s.selected, id)),
  toggle(what) {
    set((s) => ({ [what]: !s[what] }) as Pick<ClaudeState, ClaudeToggle>);
    keep(get());
  },
  setSlots: (slots) => set({ slots }),
  setDraft(id, text) {
    const drafts = { ...get().drafts, [id]: text };
    if (!text) delete drafts[id];
    set({ drafts });
    keep(get());
  },
  openDialog: (dialog) => set({ dialog }),
  async loadEvents(id) {
    if (get().events[id]) return;
    // Listed first, so that events arriving while the history is read are not lost.
    set((s) => ({ events: { ...s.events, [id]: [] } }));
    const stored = await platform.claude.events(id).catch(() => []);
    set((s) => {
      const seen = new Set(stored.map((e) => `${e.time}|${e.type}|${e.label}|${e.subagentId ?? ""}`));
      const late = (s.events[id] ?? []).filter((e) => !seen.has(`${e.time}|${e.type}|${e.label}|${e.subagentId ?? ""}`));
      return { events: { ...s.events, [id]: [...stored, ...late] } };
    });
  },
  async refresh() {
    try {
      const [available, sessions, limits] = await Promise.all([platform.claude.available(), platform.claude.sessions(), platform.claude.limits()]);
      set((s) => {
        // Updates that arrived while asking are newer than the answer. Oldest first: of two sessions
        // of one terminal, the latest keeps it.
        const unknown = sessions.filter((each) => !s.sessions[each.id]).sort((a, b) => a.state.updatedAt - b.state.updatedAt);
        return {
          ...unknown.reduce<ClaudeState>(receiveSession, s),
          loaded: "ready",
          installed: available.installed,
          version: available.version,
          limits: s.limits ?? limits,
        };
      });
    } catch {
      set({ loaded: "failed" });
    }
  },
  async remove(id) {
    if (!(await platform.claude.remove(id).catch(() => false))) return false;
    set((s) => {
      const { [id]: _session, ...sessions } = s.sessions;
      const { [id]: _events, ...events } = s.events;
      return { sessions, events, slots: s.slots.filter((slot) => slot !== id), selected: s.selected === id ? null : s.selected, dialog: null };
    });
    return true;
  },
  async deleteEvents() {
    await platform.claude.deleteEvents(null);
    set({ events: {} });
  },
}));

/** The session's terminal, or the one it has just lost and no other session has taken yet. */
export function ownTerminal(state: Pick<ClaudeState, "sessions" | "owners">, id: string): string | null {
  return state.sessions[id]?.terminalId ?? Object.keys(state.owners).find((terminalId) => state.owners[terminalId] === id) ?? null;
}

let connected = false;

/** One subscription for the whole app, so that the rail can say when a session needs the user. */
export function connectClaude(): void {
  if (connected) return;
  connected = true;
  let awake = false;
  useClaude.subscribe((state, before) => {
    if (state.sessions === before.sessions) return;
    const wanted = wantsAwake(Object.values(state.sessions));
    if (wanted === awake) return;
    awake = wanted;
    void platform.claude.keepAwake(wanted).catch(() => {});
  });
  platform.claude.onSession((session) => useClaude.setState((s) => receiveSession(s, session)));
  platform.claude.onEvent((event) =>
    useClaude.setState((s) => {
      const known = s.events[event.sessionId];
      return known ? { events: { ...s.events, [event.sessionId]: [...known, event] } } : {};
    }),
  );
  platform.claude.onLimits((limits) => useClaude.setState({ limits }));
  void useClaude.getState().refresh();
}
