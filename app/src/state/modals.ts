// Which of the app's own dialogs is open: one at a time.
import { create } from "zustand";

export type Modal = { type: "ssh" } | { type: "serial" } | { type: "tour" } | null;

export const useModals = create<{ modal: Modal; open: (modal: Modal) => void; close: () => void }>((set) => ({
  modal: null,
  open: (modal) => set({ modal }),
  close: () => set({ modal: null }),
}));
