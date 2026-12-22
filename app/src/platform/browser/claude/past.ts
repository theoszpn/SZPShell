// Past sessions of the simulated computer, as they would be read from transcripts. Invented.
import type { PastSession } from "@szpshell/core/types";
import { HOUR, MINUTE } from "./kit";

const DAY = 24 * HOUR;
export const CLEANUP_DAYS = 30;

const SEEDS: Array<{ id: string; folder: string; name: string | null; prompt: string; ago: number; messages: number; open?: boolean }> = [
  { id: "past-1", folder: "C:\\Projets\\meteo", name: "station-sort", prompt: "Fix the test that picks the nearest station", ago: 3 * HOUR, messages: 42 },
  { id: "past-2", folder: "C:\\Projets\\carnet", name: null, prompt: "Ajoute la recherche par date dans le carnet", ago: DAY + 2 * HOUR, messages: 118 },
  { id: "past-3", folder: "C:\\Projets\\jardin-connecte", name: "capteur-sol", prompt: "Explore the firmware and tell me how the soil sensor is read", ago: 4 * DAY, messages: 27, open: true },
  { id: "past-4", folder: "C:\\Projets\\meteo", name: null, prompt: "Review my changes before I commit", ago: 11 * DAY, messages: 9 },
  { id: "past-5", folder: "C:\\Projets\\carnet", name: "export-csv", prompt: "Add a CSV export of the notes", ago: 27 * DAY, messages: 63 },
];

export function pastSessions(now: number): PastSession[] {
  return SEEDS.map((s) => ({
    id: s.id,
    folder: s.folder,
    name: s.name,
    firstPrompt: s.prompt,
    startedAt: now - s.ago - 40 * MINUTE,
    lastActivity: now - s.ago,
    messages: s.messages,
    daysLeft: Math.max(0, Math.floor(CLEANUP_DAYS - s.ago / DAY)),
    openElsewhere: s.open === true,
  }));
}

export function preview(id: string, now: number): Array<{ role: "user" | "assistant"; text: string; time: number | null }> | null {
  const seed = SEEDS.find((s) => s.id === id);
  if (!seed) return null;
  const at = now - seed.ago;
  return [
    { role: "user", text: seed.prompt, time: at - 40 * MINUTE },
    { role: "assistant", text: "I will read the files involved first, then propose the change.", time: at - 39 * MINUTE },
    { role: "assistant", text: "The change is made. The tests pass. I have not committed yet.", time: at - 2 * MINUTE },
    { role: "user", text: "Thank you, commit it.", time: at - MINUTE },
    { role: "assistant", text: "Committed.", time: at },
  ];
}
