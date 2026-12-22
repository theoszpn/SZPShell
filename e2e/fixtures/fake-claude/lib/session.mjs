// One fake Claude Code session: the events it sends (in the order observed with 2.1.355, see
// docs/CLAUDE_CODE_NOTES.md), its status line, its dialogs and what it prints.
import { randomBytes, randomUUID } from "node:crypto";
import { appendFileSync, mkdirSync } from "node:fs";
import os from "node:os";
import path from "node:path";
import { hooksFor, runCommand } from "./hooks.mjs";
import { bold, dim, green, keysOf, red } from "./ui.mjs";
import { commit, writeIn } from "./workspace.mjs";

export class Interrupted extends Error {}

const TEST_COMMAND = /^\s*(?:npm (?:run )?test|pytest|python -m pytest|npx vitest)\b/;

export class Session {
  constructor({ info, settings, screen, facts, speed, cwd }) {
    Object.assign(this, info);
    this.settings = settings;
    this.screen = screen;
    this.facts = facts;
    this.speed = speed;
    this.cwd = cwd;
    const slug = cwd.replace(/[^A-Za-z0-9]/g, "-");
    this.configDir = process.env.FAKE_CLAUDE_CONFIG_DIR ?? null;
    // Without a test config folder the path is only a name: nothing is ever written in ~/.claude.
    this.transcript = path.join(this.configDir ?? path.join(os.tmpdir(), "fake-claude"), "projects", slug, `${this.id}.jsonl`);
    this.scratch = path.join(os.tmpdir(), "fake-claude", "scratchpad");
    this.promptId = null;
    this.context = null;
    this.linesAdded = 0;
    this.linesRemoved = 0;
    this.limits = null;
    this.answered = false;
    this.abort = new AbortController();
    /** Asynchronous hooks keep their order within one lane (one agent); lanes run side by side. */
    this.lanes = new Map();
    this.active = 0;
    this.waiting = [];
    this.background = new Map();
    this.statusBusy = false;
    this.statusDirty = false;
    this.dialogKeys = null;
    this.openTools = new Set();
  }

  // ── time ────────────────────────────────────────────────────────────────
  /** Waits `ms` of the session's time, shortened by the speed factor. Rejects when interrupted. */
  sleep(ms) {
    const { signal } = this.abort;
    return new Promise((resolve, reject) => {
      if (signal.aborted) return reject(new Interrupted());
      const stop = () => {
        clearTimeout(timer);
        reject(new Interrupted());
      };
      const timer = setTimeout(() => {
        signal.removeEventListener("abort", stop);
        resolve();
      }, ms / this.speed);
      signal.addEventListener("abort", stop, { once: true });
    });
  }

  // ── events ──────────────────────────────────────────────────────────────
  body(event, extra, agent) {
    const body = {
      session_id: this.id,
      transcript_path: this.transcript,
      cwd: this.cwd,
      scratchpad_dir: this.scratch,
      hook_event_name: event,
    };
    if (event !== "SessionStart" && this.promptId) body.prompt_id = this.promptId;
    if (!["SessionStart", "SessionEnd"].includes(event)) body.permission_mode = this.mode;
    if (["PreToolUse", "PostToolUse", "PostToolUseFailure", "PermissionRequest", "PermissionDenied", "Stop", "StopFailure", "SubagentStop", "Interrupt"].includes(event)) {
      body.effort = { level: this.effort };
      body.model = this.modelId;
      body.context_window = this.contextWindow();
    }
    if (agent) Object.assign(body, { agent_id: agent.id, agent_type: agent.type });
    return { ...body, ...extra };
  }

  async slot(run) {
    while (this.active >= 8) await new Promise((resolve) => this.waiting.push(resolve));
    this.active++;
    try {
      return await run();
    } finally {
      this.active--;
      this.waiting.shift()?.();
    }
  }

  problem(event, result) {
    let text = null;
    if (result.timedOut) text = "timed out";
    else if (result.code !== 0) text = result.stderr.trim().split("\n")[0] || `exit ${result.code}`;
    if (!text) return;
    // The real program shows this on screen: a test can assert that it never appears.
    this.screen.print(red(`${event} hook error: ${text.slice(0, 200)}`));
    this.facts.update((f) => f.hookProblems.push({ event, problem: text.slice(0, 300) }));
  }

  lane(agent) {
    return this.lanes.get(agent?.id ?? "main") ?? Promise.resolve();
  }

  /** Every asynchronous hook sent so far has finished. */
  drain() {
    return Promise.all([...this.lanes.values()]);
  }

  /**
   * Sends one event. Asynchronous hooks are not waited for. Returns the answers of the synchronous
   * ones. `subject` is what a matcher of the settings is tested against.
   */
  async emit(event, extra = {}, { agent = null, subject, answers = true } = {}) {
    const hooks = hooksFor(this.settings, event, subject);
    this.facts.update((f) => (f.events[event] = (f.events[event] ?? 0) + 1));
    if (hooks.length === 0) return [];
    const input = JSON.stringify(this.body(event, extra, agent));
    const run = async (hook) => {
      const result = await this.slot(() => runCommand(hook, input, this.cwd).done);
      this.problem(event, result);
      return result;
    };
    const asynchronous = hooks.filter((hook) => hook.async);
    const key = agent?.id ?? "main";
    if (asynchronous.length > 0) this.lanes.set(key, this.lane(agent).then(() => Promise.all(asynchronous.map(run))));
    const synchronous = hooks.filter((hook) => !hook.async);
    if (synchronous.length === 0 || !answers) return [];
    await this.lane(agent);
    const running = synchronous.map((hook) => runCommand(hook, input, this.cwd));
    const cancel = () => running.forEach((r) => r.cancel());
    this.abort.signal.addEventListener("abort", cancel, { once: true });
    this.screen.setActivity(`Running ${event} hooks… (esc to interrupt)`);
    const results = await Promise.all(running.map((r) => r.done));
    this.abort.signal.removeEventListener("abort", cancel);
    this.screen.setActivity("");
    if (this.abort.signal.aborted) throw new Interrupted();
    results.forEach((result) => this.problem(event, result));
    return results.map((result) => parseAnswer(result.stdout)).filter(Boolean);
  }

  // ── status line ─────────────────────────────────────────────────────────
  contextWindow() {
    return {
      context_window_size: 200000,
      used_percentage: this.context,
      remaining_percentage: this.context === null ? null : 100 - this.context,
    };
  }

  statusInput() {
    const input = {
      session_id: this.id,
      transcript_path: this.transcript,
      cwd: this.cwd,
      version: "2.1.355",
      model: { id: this.modelId, display_name: this.modelName },
      effort: { level: this.effort },
      workspace: { current_dir: this.cwd, project_dir: this.cwd, added_dirs: [] },
      output_style: { name: "default" },
      cost: { total_cost_usd: 0, total_duration_ms: Date.now() - this.facts.data.startedAt, total_lines_added: this.linesAdded, total_lines_removed: this.linesRemoved },
      context_window: this.contextWindow(),
      exceeds_200k_tokens: false,
    };
    if (this.name) input.session_name = this.name;
    // Only present after the first answer, as documented.
    if (this.answered && this.limits) input.rate_limits = this.limits;
    return JSON.stringify(input);
  }

  /** One status line command at a time; changes made meanwhile are sent once it returns. */
  async status() {
    const config = this.settings.statusLine;
    if (!config?.command) return;
    this.statusDirty = true;
    if (this.statusBusy) return this.statusPromise;
    this.statusBusy = true;
    this.statusPromise = (async () => {
      while (this.statusDirty) {
        this.statusDirty = false;
        const result = await runCommand({ command: config.command, shell: config.shell, timeout: 10 }, this.statusInput(), this.cwd).done;
        this.facts.update((f) => (f.events.statusLine = (f.events.statusLine ?? 0) + 1));
        if (result.code === 0) this.screen.setStatus(result.stdout);
      }
      this.statusBusy = false;
    })();
    return this.statusPromise;
  }

  useContext(percent) {
    this.context = Math.min(99, Math.round(percent));
  }

  setLimits(fiveHour, resetsAt, sevenDay = 31) {
    this.limits = {
      five_hour: { used_percentage: fiveHour, resets_at: resetsAt },
      seven_day: { used_percentage: sevenDay, resets_at: Math.floor(Date.now() / 1000) + 3 * 86400 },
    };
  }

  // ── transcript ──────────────────────────────────────────────────────────
  record(role, content) {
    if (!this.configDir) return;
    mkdirSync(path.dirname(this.transcript), { recursive: true });
    appendFileSync(this.transcript, `${JSON.stringify({ type: role, message: { role, content }, timestamp: new Date().toISOString(), cwd: this.cwd, sessionId: this.id })}\n`);
  }

  // ── life of a session ───────────────────────────────────────────────────
  async start() {
    await this.emit("SessionStart", { source: this.source, model: this.modelId }, { subject: this.source });
    void this.status();
  }

  async prompt(text) {
    this.promptId = randomUUID();
    this.screen.print(`\n❯ ${text}`);
    this.record("user", text);
    this.facts.update((f) => {
      f.prompts++;
      f.ending = "working";
      f.endedAt = null;
    });
    await this.emit("UserPromptSubmit", { prompt: text });
    this.screen.setActivity("✻ Working… (esc to interrupt)");
    void this.status();
  }

  say(message) {
    this.answered = true;
    this.screen.print(`● ${message}`);
    this.record("assistant", message);
    void this.status();
  }

  backgroundTasks() {
    return [...this.background.values()].map((agent) => ({ id: agent.id, type: "subagent", status: "running", description: agent.description, agent_type: agent.type }));
  }

  async stop(message = "Done.", { helper = false, ending = "done" } = {}) {
    this.say(message);
    await this.drain();
    await this.emit("Stop", { stop_hook_active: false, last_assistant_message: message, background_tasks: this.backgroundTasks(), session_crons: [] });
    if (helper) await this.helperStop();
    this.screen.setActivity("");
    this.facts.update((f) => {
      f.ending = ending;
      f.endedAt = Date.now();
    });
    // Not waited for: the turn is over, and keys typed now belong to the prompt, not to it.
    void this.status();
  }

  /** Claude Code's own helper: a SubagentStop with an empty type and no start. It must be ignored. */
  async helperStop() {
    this.facts.update((f) => f.helperStops++);
    const id = `a${randomBytes(8).toString("hex")}`;
    await this.emit("SubagentStop", { agent_id: id, agent_type: "", agent_transcript_path: "", stop_hook_active: false, background_tasks: [], session_crons: [] });
  }

  async fail(error, details) {
    this.screen.print(red(`  ⎿  API Error: ${details}`));
    this.screen.setActivity("");
    this.facts.update((f) => f.errors.push({ error, details, at: Date.now() }));
    await this.drain();
    await this.emit("StopFailure", { error, error_details: details, last_assistant_message: `API Error: ${details}` }, { subject: error });
    await this.status();
  }

  async notify(type, message, title = "Claude Code") {
    await this.emit("Notification", { message, title, notification_type: type }, { subject: type });
  }

  // ── tools ───────────────────────────────────────────────────────────────
  describe(name, input) {
    const value = input.command ?? (input.file_path ? path.relative(this.cwd, input.file_path) || input.file_path : (input.pattern ?? input.description ?? ""));
    return `${name}(${String(value).split("\n")[0].slice(0, 80)})`;
  }

  needsPermission(name) {
    if (this.mode === "auto" || this.mode === "bypassPermissions" || this.mode === "dontAsk") return false;
    return !(this.mode === "acceptEdits" && (name === "Write" || name === "Edit"));
  }

  /**
   * One tool use: PreToolUse, permission if asked for, then PostToolUse or PostToolUseFailure.
   * Returns "ok", "failed" or "denied".
   */
  async tool(name, input, { agent = null, ms = 800, ask = false, output = "", error = null, run = null } = {}) {
    const id = `toolu_${randomBytes(12).toString("hex")}`;
    const base = { tool_name: name, tool_input: input };
    const answers = await this.emit("PreToolUse", { ...base, tool_use_id: id }, { agent, subject: name });
    this.screen.print(`${agent ? "  " : ""}● ${this.describe(name, input)}`);
    this.facts.update((f) => (f.tools[name] = (f.tools[name] ?? 0) + 1));
    const decision = answers.map((a) => a.hookSpecificOutput).find((o) => o?.permissionDecision);
    if (decision?.permissionDecision === "deny") {
      this.refuse(name, input, "hook", decision.permissionDecisionReason);
      return "denied";
    }
    if (ask && decision?.permissionDecision !== "allow" && this.needsPermission(name)) {
      if (!(await this.permission(name, input, agent))) return "denied";
    }
    const running = { name, id, agent, input };
    this.openTools.add(running);
    const started = Date.now();
    await this.sleep(ms);
    this.openTools.delete(running);
    const duration_ms = Date.now() - started;
    const failure = error ?? (run ? run() : null);
    if (name === "Bash" && TEST_COMMAND.test(input.command)) this.testRun(input.command, !failure);
    if (failure) {
      this.screen.print(red(`  ⎿  Error: ${failure}`));
      this.facts.update((f) => f.toolFailures++);
      await this.emit("PostToolUseFailure", { ...base, tool_use_id: id, error: failure, is_interrupt: false, duration_ms }, { agent, subject: name });
      void this.status();
      return "failed";
    }
    const response = name === "Bash" ? { stdout: output, stderr: "", interrupted: false } : { filePath: input.file_path, success: true };
    if (output) this.screen.print(dim(`  ⎿  ${output.split("\n")[0]}`));
    await this.emit("PostToolUse", { ...base, tool_response: response, tool_use_id: id, duration_ms }, { agent, subject: name });
    void this.status();
    return "ok";
  }

  testRun(command, passed) {
    this.facts.update((f) => {
      f.testRuns.total++;
      f.testRuns[passed ? "passed" : "failed"]++;
      f.testRuns.lastPassed = passed;
      f.testRuns.lastAt = Date.now();
      f.testRuns.commands.push({ command, passed });
    });
  }

  bash(command, options = {}) {
    return this.tool("Bash", { command, description: options.description ?? "Run a command" }, options);
  }

  read(file, options = {}) {
    return this.tool("Read", { file_path: path.join(this.cwd, file) }, { ms: 300, ...options });
  }

  write(file, content, options = {}) {
    const full = path.join(this.cwd, file);
    return this.tool("Write", { file_path: full, content }, {
      ...options,
      run: () => {
        if (writeIn(this.cwd, file, content)) this.facts.update((f) => f.files.push(file));
        this.linesAdded += content.split("\n").length;
        return null;
      },
    });
  }

  edit(file, before, after, options = {}) {
    this.linesAdded += after.split("\n").length;
    this.linesRemoved += before.split("\n").length;
    return this.tool("Edit", { file_path: path.join(this.cwd, file), old_string: before, new_string: after }, options);
  }

  /** `git commit` for real when the test made a repository of its own under .tmp/. */
  commit(subject, options = {}) {
    return this.tool("Bash", { command: `git commit -am "${subject}"`, description: "Commit the work" }, {
      ...options,
      run: () => {
        const made = commit(this.cwd, subject);
        if (made) this.facts.update((f) => f.commits.push({ ...made, at: Date.now() }));
        return null;
      },
    });
  }

  refuse(tool, input, how, reason) {
    const detail = input.command ?? input.file_path ?? "";
    this.facts.update((f) => f.refused.push({ tool, detail, how, reason: reason ?? null, at: Date.now() }));
  }

  // ── dialogs ─────────────────────────────────────────────────────────────
  /** Shows a dialog until `onKey` returns a value, `other` resolves with one, or the turn is interrupted. */
  dialog(lines, onKey, other = null) {
    return new Promise((resolve, reject) => {
      const { signal } = this.abort;
      let done = false;
      const finish = (action, value) => {
        if (done) return;
        done = true;
        this.dialogKeys = null;
        signal.removeEventListener("abort", stop);
        this.screen.setDialog(null);
        action(value);
      };
      const stop = () => finish(reject, new Interrupted());
      signal.addEventListener("abort", stop, { once: true });
      this.dialogKeys = (key) => {
        const value = onKey(key);
        if (value !== undefined) finish(resolve, value);
      };
      void other?.then((value) => value !== undefined && finish(resolve, value));
      this.screen.setDialog(lines);
    });
  }

  /**
   * The terminal's own dialog and the PermissionRequest hook wait at the same time: the first answer
   * wins. An empty hook answer decides nothing. As observed, answering in the terminal does not close
   * the hook's request.
   */
  async permission(name, input, agent) {
    const detail = input.command ?? input.file_path ?? JSON.stringify(input);
    await this.drain();
    this.facts.update((f) => {
      f.events.PermissionRequest = (f.events.PermissionRequest ?? 0) + 1;
      f.ending = "needs-you";
    });
    const body = JSON.stringify(this.body("PermissionRequest", { tool_name: name, tool_input: input, permission_suggestions: [] }, agent));
    let fromHook;
    const hookAnswer = new Promise((resolve) => (fromHook = resolve));
    for (const hook of hooksFor(this.settings, "PermissionRequest", name)) {
      void runCommand(hook, body, this.cwd).done.then((result) => {
        // After the session moved on, a late or failed request is of no interest to the user.
        if (this.dialogKeys) this.problem("PermissionRequest", result);
        const decision = parseAnswer(result.stdout)?.hookSpecificOutput?.decision;
        if (decision?.behavior === "allow" || decision?.behavior === "deny") fromHook({ by: "hook", allow: decision.behavior === "allow", message: decision.message });
      });
    }
    const idle = setTimeout(() => void this.notify("permission_prompt", `Claude needs your permission to use ${name}`), 6000 / this.speed);
    let answer;
    try {
      answer = await this.dialog(
        [bold(` ${name === "Bash" ? "Bash command" : `${name} file`}`), `   ${detail}`, " Do you want to proceed?", " ❯ 1. Yes", "   3. No", dim(" esc to cancel")],
        (key) => {
          if (key.name === "enter" || key.text === "1") return { by: "terminal", allow: true };
          if (key.name === "escape" || key.text === "3") return { by: "terminal", allow: false };
          return undefined;
        },
        hookAnswer,
      );
    } finally {
      clearTimeout(idle);
    }
    this.facts.update((f) => {
      f.permissions.push({ tool: name, detail, answer: answer.allow ? "allow" : "deny", by: answer.by, message: answer.message ?? null });
      f.ending = "working";
    });
    if (answer.allow) {
      if (answer.by === "hook") this.screen.print(dim("  ⎿  Allowed by PermissionRequest hook"));
      return true;
    }
    this.refuse(name, input, answer.by, answer.message);
    if (answer.by === "hook") {
      // A refusal by the hook lets the turn go on.
      this.screen.print(red(`  ⎿  Error: ${answer.message ?? "Permission denied"}`));
      this.screen.print(dim("  ⎿  Denied by PermissionRequest hook"));
      return false;
    }
    // A refusal in the terminal ends the turn with Interrupt and no Stop.
    throw new Interrupted("permission_denied");
  }

  /** AskUserQuestion: answered by the PreToolUse hook (`updatedInput`) or in the terminal. */
  async ask(questions, { agent = null } = {}) {
    const id = `toolu_${randomBytes(12).toString("hex")}`;
    const base = { tool_name: "AskUserQuestion", tool_input: { questions } };
    const open = questions.map((q) => q.question);
    this.facts.update((f) => {
      f.questionsAsked += questions.length;
      f.openQuestions.push(...open);
      f.tools.AskUserQuestion = (f.tools.AskUserQuestion ?? 0) + 1;
      f.ending = "needs-you";
    });
    const replies = await this.emit("PreToolUse", { ...base, tool_use_id: id }, { agent, subject: "AskUserQuestion" });
    let answers = replies.map((a) => a.hookSpecificOutput?.updatedInput?.answers).find(Boolean);
    let by = "hook";
    if (!answers) {
      by = "terminal";
      answers = {};
      for (const question of questions) {
        answers[question.question] = await this.dialog(
          [bold(` ${question.question}`), ...question.options.map((o, i) => ` ${i === 0 ? "❯" : " "} ${i + 1}. ${o.label}`), dim(" enter or a number to choose · esc to cancel")],
          (key) => {
            if (key.name === "escape") {
              this.interrupt("user_cancel");
              return undefined;
            }
            if (key.name === "enter") return question.options[0].label;
            return question.options[Number(key.text) - 1]?.label;
          },
        );
      }
    }
    this.facts.update((f) => {
      f.openQuestions = f.openQuestions.filter((q) => !open.includes(q));
      f.answeredQuestions = { ...f.answeredQuestions, ...answers };
      f.answeredBy = by;
      f.ending = "working";
    });
    for (const [question, answer] of Object.entries(answers)) this.screen.print(`  ⎿  ${question} → ${answer}`);
    await this.emit("PostToolUse", { ...base, tool_response: { questions, answers }, tool_use_id: id, duration_ms: 1 }, { agent, subject: "AskUserQuestion" });
    return answers;
  }

  // ── subagents ───────────────────────────────────────────────────────────
  /**
   * PreToolUse(Agent), SubagentStart, its own tool uses, SubagentStop, PostToolUse(Agent). In the
   * background, PostToolUse(Agent) comes right after the start. `work(agent)` does the tool uses.
   */
  async subagent(type, description, work, { parent = null, fail = false, background = false, final = null } = {}) {
    const agent = { id: `a${randomBytes(8).toString("hex")}`, type, description };
    const id = `toolu_${randomBytes(12).toString("hex")}`;
    const input = { description, prompt: `${description}. Report what you find.`, subagent_type: type };
    const base = { tool_name: "Agent", tool_input: input };
    await this.emit("PreToolUse", { ...base, tool_use_id: id }, { agent: parent, subject: "Agent" });
    this.screen.print(`${parent ? "  " : ""}● Agent(${description}) ${dim(type)}`);
    this.facts.update((f) => {
      f.tools.Agent = (f.tools.Agent ?? 0) + 1;
      f.subagents.total++;
      if (parent) f.subagents.nested++;
      f.subagents.byType[type] = (f.subagents.byType[type] ?? 0) + 1;
    });
    // The child's events follow what the parent has sent so far.
    this.lanes.set(agent.id, this.lane(parent));
    await this.emit("SubagentStart", { agent_id: agent.id, agent_type: type }, { agent, subject: type });
    const finish = async () => {
      this.background.set(agent.id, agent);
      await work?.(agent);
      this.background.delete(agent.id);
      const message = final ?? (fail ? `Failed: could not finish "${description}".` : `Finished "${description}".`);
      await this.emit(
        "SubagentStop",
        { agent_transcript_path: path.join(path.dirname(this.transcript), this.id, "subagents", `agent-${agent.id}.jsonl`), last_assistant_message: message, stop_hook_active: false, background_tasks: this.backgroundTasks(), session_crons: [] },
        { agent, subject: type },
      );
      if (fail) this.facts.update((f) => f.subagents.failed++);
      await this.lane(agent);
      this.screen.print(`${parent ? "  " : ""}  ⎿  ${fail ? red("✗") : green("✓")} ${description}`);
      if (!background) {
        const event = fail ? "PostToolUseFailure" : "PostToolUse";
        const rest = fail ? { error: message, is_interrupt: false } : { tool_response: { content: [{ type: "text", text: message }] } };
        if (fail) this.facts.update((f) => f.toolFailures++);
        await this.emit(event, { ...base, ...rest, tool_use_id: id, duration_ms: 1000 }, { agent: parent, subject: "Agent" });
      }
    };
    if (!background) return finish();
    await this.emit("PostToolUse", { ...base, tool_response: { status: "async_launched", agentId: agent.id }, tool_use_id: id, duration_ms: 12 }, { agent: parent, subject: "Agent" });
    this.background.set(agent.id, agent);
    // Handed back so that the scenario can stop the main turn while this one still runs.
    return { finished: finish() };
  }

  // ── compaction and limits ───────────────────────────────────────────────
  async compact(after) {
    await this.drain();
    await this.emit("PreCompact", { trigger: "auto", custom_instructions: "" }, { subject: "auto" });
    this.screen.print(dim("✻ Compacting conversation…"));
    await this.sleep(4000);
    this.useContext(after);
    this.facts.update((f) => f.compactions++);
    await this.emit("PostCompact", { trigger: "auto", compact_summary: "Summary of the work so far." }, { subject: "auto" });
    await this.status();
  }

  /** The 5-hour limit: StopFailure, a status line at 100 %, a wait, then work resumes by itself. */
  async limit(pauseMs) {
    const resetsAt = Math.ceil((Date.now() + pauseMs / this.speed) / 1000);
    this.answered = true;
    this.setLimits(100, resetsAt, 64);
    this.facts.update((f) => {
      f.pauses.push({ reason: "limit", from: Date.now(), to: null, resetsAt: resetsAt * 1000 });
      f.ending = "waiting-limit";
    });
    this.screen.print(red("  ⎿  You've hit your session limit. Work will continue when it resets."));
    this.screen.setActivity("Waiting for the usage limit to reset (esc to cancel)");
    await this.drain();
    await this.emit("StopFailure", { error: "rate_limit", error_details: "You've hit your session limit", last_assistant_message: "You've hit your session limit" }, { subject: "rate_limit" });
    await this.status();
    await this.sleep(Math.max(pauseMs, resetsAt * 1000 * this.speed - Date.now() * this.speed));
    this.setLimits(3, resetsAt + 5 * 3600, 64);
    this.facts.update((f) => {
      f.pauses.at(-1).to = Date.now();
      f.ending = "working";
    });
    await this.notify("quota_auto_resume_fired", "Usage limit reset: continuing where you left off");
    this.screen.print(green("● Usage limit reset. Continuing."));
    this.screen.setActivity("✻ Working… (esc to interrupt)");
    await this.status();
  }

  // ── interruption and end ────────────────────────────────────────────────
  interrupt(reason = "user_cancel") {
    this.interruptReason = reason;
    this.abort.abort();
  }

  /** Called once the interrupted work has unwound. */
  async interrupted(error) {
    const reason = error.message || this.interruptReason || "user_cancel";
    for (const tool of this.openTools) {
      await this.emit("PostToolUseFailure", { tool_name: tool.name, tool_input: tool.input, tool_use_id: tool.id, error: "Interrupted by user", is_interrupt: true }, { agent: tool.agent, subject: tool.name });
    }
    this.openTools.clear();
    this.background.clear();
    this.abort = new AbortController();
    this.dialogKeys = null;
    this.screen.setDialog(null);
    this.screen.setActivity("");
    this.screen.print(red("  ⎿  Interrupted · What should Claude do instead?"));
    this.facts.update((f) => {
      f.ending = "interrupted";
      f.openQuestions = [];
    });
    await this.drain();
    await this.emit("Interrupt", { source: "user", reason, via: "keypress" });
  }

  async end(reason) {
    await this.drain();
    await this.emit("SessionEnd", { reason }, { subject: reason });
    await this.drain();
    await this.statusPromise;
    this.facts.update((f) => {
      f.sessionEndReason = reason;
      f.endedAt ??= Date.now();
    });
  }

  type(chunk, onKey) {
    for (const key of keysOf(chunk)) {
      if (this.dialogKeys) this.dialogKeys(key);
      else onKey(key);
    }
  }
}

function parseAnswer(text) {
  try {
    const value = JSON.parse(text.trim());
    return value && typeof value === "object" ? value : null;
  } catch {
    return null;
  }
}
