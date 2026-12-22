// What is open in the window: the view, a side panel, a question, a notice.
import { create } from "zustand";
import type { Target } from "../terminal/box/dangerCheck";

export type View = "terminals" | "claude" | "projects" | "settings" | "help";
export type Panel = "commands" | "folders";

export interface Question {
  title: string;
  body: string;
  action: string;
  danger?: boolean;
  resolve: (yes: boolean) => void;
}

/** A link clicked in a terminal, and where the click was. */
export interface LinkTarget {
  x: number;
  y: number;
  kind: "web" | "path";
  target: string;
  terminalId: string;
  line: number | null;
  column: number | null;
  dir: boolean;
}

/** What a destructive command of the box would do, for its confirmation. */
export interface DangerQuestion {
  command: string;
  rules: string[];
  targets: Target[];
  resolve: (run: boolean) => void;
}

interface UiState {
  view: View;
  palette: boolean;
  setPalette: (palette: boolean) => void;
  panel: Panel | null;
  pinned: boolean;
  question: Question | null;
  notice: string | null;
  findIn: string | null;
  /** The notice is good news, not a failure. */
  noticeOk: boolean;
  danger: DangerQuestion | null;
  linkMenu: LinkTarget | null;
  output: { command: string; text: string } | null;
  askDanger: (question: Omit<DangerQuestion, "resolve">) => Promise<boolean>;
  answerDanger: (run: boolean) => void;
  showLinkMenu: (target: LinkTarget | null) => void;
  showOutput: (output: { command: string; text: string } | null) => void;
  tell: (notice: string) => void;
  show: (view: View) => void;
  togglePanel: (panel: Panel) => void;
  closePanel: () => void;
  setPinned: (pinned: boolean) => void;
  ask: (question: Omit<Question, "resolve">) => Promise<boolean>;
  answer: (yes: boolean) => void;
  fail: (notice: string) => void;
  dismissNotice: () => void;
  setFindIn: (terminalId: string | null) => void;
}

export const useUi = create<UiState>((set, get) => ({
  view: "terminals",
  palette: false,
  setPalette: (palette) => set({ palette }),
  panel: null,
  pinned: false,
  question: null,
  notice: null,
  findIn: null,
  noticeOk: false,
  danger: null,
  linkMenu: null,
  output: null,
  askDanger: (question) =>
    new Promise<boolean>((resolve) => {
      get().danger?.resolve(false);
      set({ danger: { ...question, resolve } });
    }),
  answerDanger: (run) => {
    const danger = get().danger;
    set({ danger: null });
    danger?.resolve(run);
  },
  showLinkMenu: (linkMenu) => set({ linkMenu }),
  showOutput: (output) => set({ output }),
  tell: (notice) => set({ notice, noticeOk: true }),
  show: (view) => set({ view }),
  togglePanel: (panel) => set((s) => ({ panel: s.panel === panel ? null : panel })),
  closePanel: () => set({ panel: null }),
  setPinned: (pinned) => set({ pinned }),
  ask: (question) =>
    new Promise<boolean>((resolve) => {
      // A second question while one is open counts as "no" for the first.
      get().question?.resolve(false);
      set({ question: { ...question, resolve } });
    }),
  answer: (yes) => {
    const question = get().question;
    set({ question: null });
    question?.resolve(yes);
  },
  fail: (notice) => set({ notice, noticeOk: false }),
  dismissNotice: () => set({ notice: null }),
  setFindIn: (findIn) => set({ findIn }),
}));
