# Claude Code facts used by the bridge

From the documentation (code.claude.com/docs/en: hooks, statusline, agent-view, cli-reference, sessions, settings) read on 2026-12-22, and from four real sessions with Claude Code 2.1.355 (see `PROOFS.md`). Every parser must tolerate missing, unknown and new fields.

## Starting a session
`claude --settings <file> [--model <alias>] [--effort low|medium|high|xhigh|max] [--permission-mode default|acceptEdits|plan|auto] [--name <name>] [--session-id <uuid>] [--resume <id> [--fork-session]] ["first prompt"]`
- `--settings` takes a file (or inline JSON). Its keys win over the user's files for the session; **hook lists add**, `statusLine` replaces.
- Remove `CLAUDECODE`, `CLAUDE_CODE_*` and Electron variables from the environment, or the session is treated as a child and not saved.
- `bypassPermissions` exists and is never offered.

## Generated settings (method proven in S0)
```json
{
  "hooks": {
    "PreToolUse": [{ "hooks": [{ "type": "command", "shell": "bash", "async": true, "timeout": 7,
      "command": "curl.exe -s -m 2 -H @C:/…/hdr.txt -H \"Content-Type: application/json\" --data-binary @- http://127.0.0.1:PORT/hook || true" }] }],
    "PermissionRequest": [{ "hooks": [{ "type": "command", "shell": "bash", "timeout": 86400,
      "command": "curl.exe -s -m 86000 -H @C:/…/hdr.txt -H \"Content-Type: application/json\" --data-binary @- http://127.0.0.1:PORT/hook || true" }] }]
  },
  "statusLine": { "type": "command", "command": "curl.exe -s -m 2 -H @C:/…/hdr.txt --data-binary @- http://127.0.0.1:PORT/statusline" }
}
```
- Without Git Bash, use `"shell": "powershell"` and end the command with `; exit 0` instead of `|| true`.
- Forward slashes in paths. The header file holds `X-SZP-Token: <token>`; the token is never on a command line.
- Informative events are `async: true`. Only `PermissionRequest` (and `PreToolUse` for `AskUserQuestion`, when answered from a card) is synchronous.
- `http` hooks are not used: they print "hook failed … ECONNREFUSED" when SZPShell is closed. `subagentStatusLine` is not used: it prints a deprecation warning.
- Events to register: SessionStart, UserPromptSubmit, PreToolUse, PostToolUse, PostToolUseFailure, PermissionRequest, PermissionDenied, Notification, SubagentStart, SubagentStop, Stop, StopFailure, PreCompact, PostCompact, SessionEnd, TaskCreated, TaskCompleted, Interrupt.

## Hook input (JSON on stdin, posted as is)
Common: `session_id`, `transcript_path`, `cwd`, `hook_event_name`, `prompt_id`, `permission_mode` (`default`, `plan`, `acceptEdits`, `auto`, `dontAsk`, `bypassPermissions`), `effort.level`, `model`, `context_window`; inside a subagent also `agent_id`, `agent_type`.

| Event | Extra fields |
|---|---|
| SessionStart | `source` (startup, resume, clear, compact, fork), `model` |
| UserPromptSubmit | `prompt` |
| PreToolUse | `tool_name`, `tool_input`, `tool_use_id` |
| PostToolUse | `tool_name`, `tool_input`, `tool_response`, `tool_use_id`, `duration_ms` |
| PostToolUseFailure | `tool_name`, `tool_input`, `tool_use_id`, `error`, `is_interrupt`, `duration_ms` |
| PermissionRequest | `tool_name`, `tool_input`, `permission_suggestions` (no `tool_use_id`: match the preceding PreToolUse) |
| PermissionDenied | `tool_name`, `tool_input` |
| Notification | `message`, `title`, `notification_type` (permission_prompt, idle_prompt, agent_needs_input, agent_completed, quota_auto_resume_fired, quota_auto_resume_stale, quota_auto_resume_disabled, …) |
| SubagentStart | `agent_id`, `agent_type` |
| SubagentStop | `agent_id`, `agent_type`, `agent_transcript_path`, `last_assistant_message` (ignore when `agent_type` is empty and no start was seen) |
| Stop | `stop_hook_active`, `last_assistant_message`, `background_tasks`, `session_crons` (may arrive while background subagents still run) |
| StopFailure | `error` (rate_limit, authentication_failed, billing_error, server_error, max_output_tokens, …), `error_details` |
| PreCompact / PostCompact | `trigger` (manual, auto); PostCompact `compact_summary` |
| SessionEnd | `reason` (clear, resume, logout, prompt_input_exit, other) |
| TaskCreated / TaskCompleted | task fields (tolerate any shape: `task_id`/`id`, `subject`/`title`, `status`) |
| Interrupt | `source` (user), `reason` (for example permission_denied), `via` |

Tool inputs worth reading: `Bash.command`, `Write|Edit|Read.file_path`, `Agent.description|prompt|subagent_type`, `AskUserQuestion.questions[].question|options[].label|multiSelect`, `ExitPlanMode.plan`, `TodoWrite.todos[].content|status`.

## Answers
- PermissionRequest: `{"hookSpecificOutput":{"hookEventName":"PermissionRequest","decision":{"behavior":"allow"}}}` or `{"behavior":"deny","message":"…"}`. An empty answer leaves the terminal's dialog waiting. The dialog is visible while the hook waits; if the user answers there, Claude Code goes on and does not close the hook's request.
- AskUserQuestion (documented, not tried): PreToolUse answer `{"hookSpecificOutput":{"hookEventName":"PreToolUse","permissionDecision":"allow","updatedInput":{"questions":[…original…],"answers":{"<question text>":"<label>"}}}}`.

## Status line input (JSON on stdin)
`session_id`, `session_name`, `transcript_path`, `cwd`, `version`, `model.id`, `model.display_name`, `effort.level`, `workspace.current_dir`, `workspace.project_dir`, `cost.total_duration_ms`, `cost.total_lines_added`, `cost.total_lines_removed`, `context_window.used_percentage` (null before the first answer), `context_window.context_window_size`, `rate_limits.five_hour.used_percentage`, `rate_limits.five_hour.resets_at` (Unix seconds), `rate_limits.seven_day.*` (only for subscribers, only after the first answer), `output_style.name`, `agent.name`.
Whatever the command prints is the status line. It runs through Git Bash when installed, otherwise PowerShell.

## Other sources
- `claude agents --json [--all]`: array of `{ cwd, kind: interactive|background, startedAt, pid?, status?: busy|waiting|idle, waitingFor?, sessionId?, name?, id?, state? }`.
- Transcripts: `~/.claude/projects/<folder with every non-alphanumeric character replaced by ->/<session-id>.jsonl`. Internal format. Deleted after `cleanupPeriodDays` (default 30).
- `autoContinueAtUsageLimit` (user settings): continue automatically after a usage limit resets.
