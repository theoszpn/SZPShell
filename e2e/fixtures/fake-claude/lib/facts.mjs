// The truth about what the fake did, so that a test can compare SZPShell's account with it.
// Rewritten (atomically) after each change: a test may read it while the session still runs.
import { mkdirSync, renameSync, writeFileSync } from "node:fs";
import path from "node:path";

export class Facts {
  constructor(file, base) {
    this.file = file;
    this.data = {
      ...base,
      startedAt: Date.now(),
      endedAt: null,
      prompts: 0,
      tools: {},
      toolFailures: 0,
      subagents: { total: 0, failed: 0, nested: 0, byType: {} },
      helperStops: 0,
      testRuns: { total: 0, passed: 0, failed: 0, lastPassed: null, lastAt: null, commands: [] },
      commits: [],
      files: [],
      permissions: [],
      refused: [],
      questionsAsked: 0,
      openQuestions: [],
      pauses: [],
      compactions: 0,
      errors: [],
      reports: [],
      events: {},
      hookProblems: [],
      ending: "waiting-for-prompt",
      sessionEndReason: null,
    };
  }

  update(change) {
    change(this.data);
    this.save();
  }

  save() {
    if (!this.file) return;
    mkdirSync(path.dirname(path.resolve(this.file)), { recursive: true });
    const temporary = `${this.file}.tmp`;
    writeFileSync(temporary, JSON.stringify(this.data, null, 2));
    // On Windows a reader may hold the file for a moment: try again rather than write it in place,
    // which would let a test read half a file.
    for (let attempt = 0; ; attempt++) {
      try {
        renameSync(temporary, this.file);
        return;
      } catch (error) {
        if (attempt >= 100) throw error;
        Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, 5);
      }
    }
  }
}
