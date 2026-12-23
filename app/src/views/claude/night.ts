// The sentences of the night checklist, from the recorded facts of each check (NIGHT_FACTS in core).
// A fact that is null could not be read: it is said so, and never turned into good news.
import type { NightCheck } from "@szpshell/core/types";
import { t } from "../../i18n";

export interface CheckText {
  title: string;
  text: string;
  /** What the line may claim: a check with nothing read is never "ok". */
  state: NightCheck["state"];
  /** A page of Windows Settings that helps. */
  page?: "power" | "windows-update";
}

const bool = (value: unknown): boolean | null => (typeof value === "boolean" ? value : null);
const number = (value: unknown): number | null => (typeof value === "number" && Number.isFinite(value) ? value : null);

export function checkText(check: NightCheck): CheckText {
  const { facts, state } = check;
  const say = (variant: string, params: Record<string, string | number> = {}) => t(`claude.night.${check.id}.${variant}`, params);
  const title = t(`claude.night.${check.id}.title`);
  const line = (known: boolean, text: string, page?: CheckText["page"]): CheckText => ({ title, text, state: !known && state === "ok" ? "unknown" : state, ...(page ? { page } : {}) });
  switch (check.id) {
    case "power": {
      const plugged = bool(facts["plugged"]);
      return line(plugged !== null, say(plugged === null ? "unknown" : plugged ? "yes" : "no"), "power");
    }
    case "disk": {
      const free = number(facts["freeGb"]);
      return line(free !== null, free === null ? say("unknown") : say(state === "ok" ? "ok" : "low", { free: Math.round(free) }));
    }
    case "awake": {
      const on = bool(facts["on"]);
      // Before the night starts nothing holds the computer yet: this line is a promise, not a warning.
      const words = line(on !== null, say(on === null ? "unknown" : on ? "ok" : "will"), "power");
      return on === null ? words : { ...words, state: "ok" };
    }
    case "windows-update": {
      const restart = bool(facts["restartPending"]);
      const paused = bool(facts["paused"]);
      let text: string;
      if (restart === true) text = say("restart");
      else if (restart === null) text = paused ? `${say("paused")} ${say("unknown")}` : say("unknown");
      else if (paused === null) text = `${say("ok")} ${say("pauseUnknown")}`;
      else text = say(paused ? "paused" : "ok");
      return line(restart !== null, text, "windows-update");
    }
    case "permission-mode": {
      const mode = typeof facts["mode"] === "string" ? facts["mode"] : null;
      const denies = bool(facts["deniesQuestions"]);
      const first = mode === null ? say("unknown") : say(state === "ok" ? "ok" : "asks", { mode: t(`claude.mode.${mode}`) });
      return line(mode !== null, `${first} ${say(denies === null ? "deniesUnknown" : denies ? "denies" : "allows")}`);
    }
    case "auto-continue": {
      const value = bool(facts["value"]);
      return line(value !== null, say(value === null ? "unknown" : value ? "on" : "off"));
    }
    case "git-clean": {
      const repository = bool(facts["repository"]);
      const changes = number(facts["changes"]);
      if (repository === false) return line(true, say("none"));
      if (repository === null || changes === null) return line(false, say("unknown"));
      return line(true, changes === 0 ? say("ok") : say("changes", { count: changes }));
    }
    case "trusted": {
      const trusted = bool(facts["trusted"]);
      return line(trusted !== null, say(trusted === null ? "unknown" : trusted ? "yes" : "no"));
    }
  }
}
