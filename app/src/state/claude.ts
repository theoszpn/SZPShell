// What the interface knows about Claude Code sessions, and what is open in the Claude view. Terminal
// output never passes through here.
import type { ClaudeEvent, ClaudeLimits, ClaudeSession, Timed } from "@szpshell/core/types";
import { create } from "zustand";
import { platform } from "../platform";
import { wantsAwake } from "../views/claude/model/awake";
import { bridge } from "../views/claude/model/bridge";
import { useSettings } from "./settings";

export type ClaudeMode = "grid" | "focus" | "dashboard" | "timeline";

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
  limits: Timed<ClaudeLimits> | null;
  /** Events of the sessions whose history was asked for. */
  events: Record<string, ClaudeEvent[]>;
  mode: ClaudeMode;
  selected: string | null;
  /** The sessions whose terminals the grid shows, in their places. */
  slots: string[];
  drafts: Record<string, string>;
  dialog: ClaudeDialog;
  setMode: (mode: ClaudeMode) => void;
  select: (id: string) => void;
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

function kept(): { mode: ClaudeMode; drafts: Record<string, string> } {
  try {
    const stored = JSON.parse(localStorage.getItem(KEPT) ?? "{}") as { mode?: ClaudeMode; drafts?: Record<string, string> };
    return { mode: stored.mode ?? "grid", drafts: stored.drafts ?? {} };
  } catch {
    return { mode: "grid", drafts: {} };
  }
}

const keep = (mode: ClaudeMode, drafts: Record<string, string>) => {
  try {
    localStorage.setItem(KEPT, JSON.stringify({ mode, drafts }));
  } catch {
    // A full or refused store only loses the convenience.
  }
};

export const useClaude = create<ClaudeState>((set, get) => ({
  loaded: "loading",
  installed: false,
  version: null,
  sessions: {},
  limits: null,
  events: {},
  ...(typeof localStorage === "undefined" ? { mode: "grid" as const, drafts: {} } : kept()),
  selected: null,
  slots: [],
  dialog: null,
  setMode(mode) {
    set({ mode });
    keep(mode, get().drafts);
  },
  select: (selected) => set({ selected }),
  setSlots: (slots) => set({ slots }),
  setDraft(id, text) {
    const drafts = { ...get().drafts, [id]: text };
    if (!text) delete drafts[id];
    set({ drafts });
    keep(get().mode, drafts);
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
      set((s) => ({
        loaded: "ready",
        installed: available.installed,
        version: available.version,
        // Updates that arrived while asking are newer than the answer.
        sessions: { ...Object.fromEntries(sessions.map((each) => [each.id, each])), ...s.sessions },
        limits: s.limits ?? limits,
      }));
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

let connected = false;

/** One subscription for the whole app, so that the rail can say when a session needs the user. */
export function connectClaude(): void {
  if (connected) return;
  connected = true;
  bridge.on = useSettings.getState().settings.claudeBridge.enabled;
  useSettings.subscribe((state) => (bridge.on = state.settings.claudeBridge.enabled));
  let awake = false;
  useClaude.subscribe((state, before) => {
    if (state.sessions === before.sessions) return;
    const wanted = wantsAwake(Object.values(state.sessions));
    if (wanted === awake) return;
    awake = wanted;
    void platform.claude.keepAwake(wanted).catch(() => {});
  });
  platform.claude.onSession((session) => useClaude.setState((s) => ({ sessions: { ...s.sessions, [session.id]: session } })));
  platform.claude.onEvent((event) =>
    useClaude.setState((s) => {
      const known = s.events[event.sessionId];
      return known ? { events: { ...s.events, [event.sessionId]: [...known, event] } } : {};
    }),
  );
  platform.claude.onLimits((limits) => useClaude.setState({ limits }));
  void useClaude.getState().refresh();
}
