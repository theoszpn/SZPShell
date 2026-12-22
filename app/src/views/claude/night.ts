// The sentences of the night checklist, from the recorded facts of each check. A fact that is missing
// falls back on a sentence that claims nothing.
import type { NightCheck } from "@szpshell/core/types";
import { t } from "../../i18n";

export interface CheckText {
  title: string;
  text: string;
  /** A page of Windows Settings that helps. */
  page?: "power" | "windows-update";
}

const bool = (value: unknown): boolean | null => (typeof value === "boolean" ? value : null);
const number = (value: unknown): number | null => (typeof value === "number" && Number.isFinite(value) ? value : null);

export function checkText(check: NightCheck): CheckText {
  const { facts, state } = check;
  const say = (variant: string, params: Record<string, string | number> = {}) => t(`claude.night.${check.id}.${variant}`, params);
  const title = t(`claude.night.${check.id}.title`);
  switch (check.id) {
    case "power": {
      const plugged = bool(facts["plugged"]);
      return { title, text: say(plugged === true ? "yes" : plugged === false ? "no" : "unknown"), page: "power" };
    }
    case "disk": {
      const free = number(facts["freeGb"]);
      return { title, text: free === null ? say("unknown") : say(state === "ok" ? "ok" : "low", { free: Math.round(free) }) };
    }
    case "awake":
      return { title, text: say(state === "ok" ? "ok" : "unknown"), page: "power" };
    case "windows-update": {
      const restart = bool(facts["restartPending"]);
      const paused = bool(facts["paused"]);
      const variant = restart === true ? "restart" : paused === true ? "paused" : restart === false ? "ok" : "unknown";
      return { title, text: say(variant), page: "windows-update" };
    }
    case "permission-mode": {
      const mode = typeof facts["mode"] === "string" ? t(`claude.mode.${facts["mode"]}`) : "";
      const denies = bool(facts["deniesQuestions"]);
      const first = say(state === "ok" ? "ok" : "asks", { mode });
      return { title, text: denies === null ? first : `${first} ${say(denies ? "denies" : "allows")}` };
    }
    case "auto-continue": {
      const value = bool(facts["value"]);
      return { title, text: say(value === true ? "on" : value === false ? "off" : "unknown") };
    }
    case "git-clean": {
      const changes = number(facts["changes"]);
      if (bool(facts["repository"]) === false) return { title, text: say("none") };
      return { title, text: changes === null ? say("unknown") : changes === 0 ? say("ok") : say("changes", { count: changes }) };
    }
    case "trusted": {
      const trusted = bool(facts["trusted"]);
      return { title, text: say(trusted === true ? "yes" : trusted === false ? "no" : "unknown") };
    }
  }
}
