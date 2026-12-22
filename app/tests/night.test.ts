// The night checklist (SPEC 8.7): a fact that could not be read never reads as good news.
import { NIGHT_FACTS, type NightCheck } from "@szpshell/core/types";
import { beforeAll, describe, expect, it } from "vitest";
import { setLanguage, t } from "../src/i18n";
import { checkText } from "../src/views/claude/night";

const IDS = Object.keys(NIGHT_FACTS) as NightCheck["id"][];
const STATES: NightCheck["state"][] = ["ok", "warning", "problem", "unknown"];
/** The sentences that claim something is fine. */
const GOOD = ["power.yes", "disk.ok", "awake.ok", "windows-update.ok", "permission-mode.ok", "permission-mode.allows", "auto-continue.on", "git-clean.ok", "trusted.yes"];
const nulls = (id: NightCheck["id"]) => Object.fromEntries(NIGHT_FACTS[id].map((key) => [key, null]));
/** The start of a sentence, before anything filled in. */
const opening = (key: string) => t(`claude.night.${key}`).split("{{")[0] || t(`claude.night.${key}`, { mode: "", free: "" });

describe.each(["en", "fr"] as const)("night checks in %s", (language) => {
  beforeAll(() => setLanguage(language));

  it("claims nothing good when nothing could be read", () => {
    setLanguage(language);
    for (const id of IDS) {
      for (const state of STATES) {
        const words = checkText({ id, state, facts: nulls(id) });
        expect(words.text).not.toContain("⟦");
        expect(words.state, `${id} ${state}`).not.toBe("ok");
        for (const good of GOOD.filter((key) => key.startsWith(`${id}.`))) {
          const sentence = t(`claude.night.${good}`, { mode: "", free: "" }).trim();
          expect(words.text, `${id} ${state}`).not.toContain(sentence || opening(good));
        }
      }
    }
  });
});

describe("night checks", () => {
  it("read only the keys every producer sends", () => {
    for (const id of IDS) {
      const read: string[] = [];
      // Each value once unread, once read, so that every branch is taken.
      for (const value of [null, true, false, 3, "auto"]) {
        const facts = new Proxy({} as NightCheck["facts"], {
          get: (_target, key) => {
            read.push(String(key));
            return value;
          },
        });
        checkText({ id, state: "ok", facts });
      }
      expect([...new Set(read)].sort(), id).toEqual([...NIGHT_FACTS[id]].sort());
    }
  });
});
