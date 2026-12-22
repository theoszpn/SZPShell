// What the host says about each terminal, and the little the input box must remember about it.
// Terminal output never passes through here: it goes straight to xterm (terminal/registry.ts).
import type { Block, TerminalInfo } from "@szpshell/core/types";
import { create } from "zustand";

export interface BoxState {
  draft: string;
  /** The host refused the last submit: keys go to the terminal until the next prompt. */
  refused: boolean;
  /** Something was typed directly and may still sit on the shell's line: the box stays away. */
  held: boolean;
  /** The prompt the box last submitted at: hidden until a new prompt shows up. */
  sentAt: number | null;
  /** One quiet line about the last command run from the box. */
  caution: string | null;
}

const EMPTY_BOX: BoxState = { draft: "", refused: false, held: false, sentAt: null, caution: null };

interface TerminalsState {
  infos: Record<string, TerminalInfo>;
  blocks: Record<string, Block[]>;
  boxes: Record<string, BoxState>;
  /** Counts prompts, per terminal. */
  prompts: Record<string, number>;
  put: (info: TerminalInfo) => void;
  drop: (id: string) => void;
  box: (id: string, patch: Partial<BoxState>) => void;
  /** Terminals already told that plain mode has no protection. */
  plainTold: Record<string, true>;
  tellPlain: (id: string) => void;
}

/** Terminals with keys typed directly since the last Enter. Not state: it changes on every key. */
const dirty = new Set<string>();

export function noteTyping(id: string, data: string): void {
  // A full-screen program reads its keys itself: "q" in less leaves nothing on the shell's line.
  if (useTerminals.getState().infos[id]?.state === "fullscreen") return;
  if (data.endsWith("\r") || data === "\x03") dirty.delete(id);
  // Escape sequences are arrows, mouse and focus reports: they leave nothing on the line.
  else if (!data.startsWith("\x1b") && /[^\x00-\x1f]|\x7f/.test(data)) dirty.add(id);
}

export function clearTyping(id: string): void {
  dirty.delete(id);
}

export const useTerminals = create<TerminalsState>((set) => ({
  infos: {},
  blocks: {},
  boxes: {},
  prompts: {},
  plainTold: {},
  tellPlain: (id) => set((s) => ({ plainTold: { ...s.plainTold, [id]: true } })),
  put(info) {
    set((s) => {
      const before = s.infos[info.id];
      const infos = { ...s.infos, [info.id]: info };
      if (before?.state === "prompt" && info.state !== "prompt") dirty.delete(info.id);
      if (info.state !== "prompt" || before?.state === "prompt") return { infos };
      const box = s.boxes[info.id] ?? EMPTY_BOX;
      return {
        infos,
        prompts: { ...s.prompts, [info.id]: (s.prompts[info.id] ?? 0) + 1 },
        boxes: { ...s.boxes, [info.id]: { ...box, refused: false, held: dirty.has(info.id), sentAt: null } },
      };
    });
  },
  drop(id) {
    dirty.delete(id);
    set((s) => {
      const { [id]: _info, ...infos } = s.infos;
      const { [id]: _box, ...boxes } = s.boxes;
      const { [id]: _blocks, ...blocks } = s.blocks;
      return { infos, boxes, blocks };
    });
  },
  box: (id, patch) => set((s) => ({ boxes: { ...s.boxes, [id]: { ...(s.boxes[id] ?? EMPTY_BOX), ...patch } } })),
}));

export function useBox(id: string): BoxState {
  return useTerminals((s) => s.boxes[id] ?? EMPTY_BOX);
}

export const isBusy = (info: TerminalInfo | undefined): boolean => info?.state === "running" || info?.state === "fullscreen";
