// What the window chooses for each serial terminal. The port itself belongs to the host.
import { create } from "zustand";

export type LineEnding = "none" | "lf" | "cr" | "crlf";
export const ENDINGS: Record<LineEnding, string> = { none: "", lf: "\n", cr: "\r", crlf: "\r\n" };

export interface Board {
  ending: LineEnding;
  stamps: boolean;
  released: boolean;
}

const DEFAULT: Board = { ending: "lf", stamps: false, released: false };

export const useSerial = create<{ boards: Record<string, Board>; set: (id: string, patch: Partial<Board>) => void }>((set) => ({
  boards: {},
  set: (id, patch) => set((s) => ({ boards: { ...s.boards, [id]: { ...(s.boards[id] ?? DEFAULT), ...patch } } })),
}));

export const useBoard = (id: string): Board => useSerial((s) => s.boards[id] ?? DEFAULT);
