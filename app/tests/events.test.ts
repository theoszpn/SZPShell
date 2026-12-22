import type { ClaudeEvent, ClaudeEventType } from "@szpshell/core/types";
import { afterAll, describe, expect, it } from "vitest";
import { setLanguage } from "../src/i18n";
import { actionText, eventText, summaryText } from "../src/views/claude/model/events";

const event = (type: ClaudeEventType, label: string, details: ClaudeEvent["details"] = {}): ClaudeEvent => ({ time: 1, sessionId: "s", subagentId: null, type, label, details });

/** Each type as core stores it, with what French and English must say. */
const CASES: Array<[ClaudeEvent, string, string]> = [
  [event("session-start", "Session resume", { reason: "resume" }), "Session reprise", "Session resumed"],
  [event("session-start", "Session startup", { reason: "startup" }), "Session démarrée", "Session started"],
  [event("session-end", "Session ended"), "Session terminée", "Session ended"],
  [event("prompt", "Prompt"), "Demande", "Prompt"],
  [event("prompt", "Fix the chart"), "Fix the chart", "Fix the chart"],
  [event("tool", "Edit tokens.css", { tool: "Edit", path: "C:\\p\\tokens.css" }), "Modification de tokens.css", "Edit tokens.css"],
  [event("tool-failed", "Run npm ci", { tool: "Bash", command: "npm ci" }), "Échec : Exécution de npm ci", "Failed: Run npm ci"],
  [event("permission-asked", "Run git push --force origin main", { tool: "Bash" }), "Autorisation demandée : Exécution de git push --force origin main", "Permission asked: Run git push --force origin main"],
  [event("permission-answered", "Bash", { tool: "Bash", by: "card" }), "Autorisé : Bash", "Allowed: Bash"],
  [event("permission-denied", "Write notes.md", { tool: "Write" }), "Refusé : Écriture de notes.md", "Refused: Write notes.md"],
  [event("question", "Question"), "Question", "Question"],
  [event("subagent-start", "Explore: Find the calls", { agentType: "Explore" }), "Sous-agent Explore lancé : Find the calls", "Subagent Explore started: Find the calls"],
  [event("subagent-stop", "Explore: Find the calls", { agentType: "Explore" }), "Sous-agent Explore terminé : Find the calls", "Subagent Explore finished: Find the calls"],
  [event("task", "Write tests", { ok: true }), "Tâche terminée : Write tests", "Task done: Write tests"],
  [event("stop", "Turn finished"), "Tour terminé", "Turn finished"],
  [event("error", "Claude Code stopped unexpectedly", { reason: "process-exited" }), "Claude Code s’est arrêté de façon inattendue", "Claude Code stopped unexpectedly"],
  [event("limit-hit", "Usage limit reached"), "Limite d’usage atteinte", "Usage limit reached"],
  [event("limit-resumed", "Work resumed after the usage limit"), "Travail repris après la limite d’usage", "Work resumed after the usage limit"],
  [event("compact", "Context compacted"), "Contexte compacté", "Context compacted"],
  [event("interrupt", "Interrupted"), "Interrompue", "Interrupted"],
  [event("notification", "Claude needs your permission"), "Claude needs your permission", "Claude needs your permission"],
  [event("test-run", "Run npm test", { command: "npm test", passed: true }), "Tests : npm test", "Tests: npm test"],
  [event("commit", "Run git commit -m x", { command: "git commit -m x" }), "Commit : git commit -m x", "Commit: git commit -m x"],
  [event("status", "idle"), "idle", "idle"],
];

afterAll(() => setLanguage("en"));

describe("what an event says", () => {
  for (const language of ["fr", "en"] as const) {
    it(`is written in ${language} from its type and details`, () => {
      setLanguage(language);
      for (const [input, fr, en] of CASES) expect(eventText(input), input.type).toBe(language === "fr" ? fr : en);
    });
  }

  it("translates a subagent's last action, and leaves an unknown shape as it came", () => {
    setLanguage("fr");
    expect(actionText("Read stations.ts")).toBe("Lecture de stations.ts");
    expect(actionText("Start agent: Review")).toBe("Démarrage d’un sous-agent : Review");
    expect(actionText("Update the task list")).toBe("Mise à jour de la liste des tâches");
    expect(actionText("mcp__notes__add")).toBe("mcp__notes__add");
  });

  it("reads a morning summary's line back from the events", () => {
    setLanguage("fr");
    const denied = event("permission-denied", "Run git push", { tool: "Bash" });
    expect(summaryText("permission-denied", { time: 1, label: "Run git push" }, [denied])).toBe("Exécution de git push");
    expect(summaryText("error", { time: 2, label: "server_error: Overloaded" }, [])).toContain("Overloaded");
    expect(summaryText("question", { time: 2, label: "Which board?" }, [])).toBe("Which board?");
  });
});
