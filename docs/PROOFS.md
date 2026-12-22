# S0 proofs

Run on 2026-12-22 on the build laptop (Windows 11 10.0.26300, Electron 45.8.2, node-pty 1.1.0, Claude Code 2.1.355).
Shell proofs (a) to (d) and (g) ran **inside the packaged app** (`desktop/release/win-unpacked/SZPShell.exe`), in an Electron `utilityProcess`, through `desktop/src/proof/host.ts` as it was at the S0 commit. Claude proofs (e) and (f) used four real, very short sessions (model haiku) in `.tmp/claude-check/`.

## (a) node-pty in the utility process of the packaged app — PASS

- Process type reported by the runner: `utility`, Electron 45.8.2, Node 24.24.0.
- Files found unpacked under `resources/app.asar.unpacked/node_modules/node-pty/prebuilds/win32-x64`: `conpty.node`, `conpty_console_list.node`, `pty.node`, `winpty-agent.exe`, `winpty.dll`, `conpty/conpty.dll`, `conpty/OpenConsole.exe`.
- **Packaging method chosen:** `node-pty` and `serialport` are `dependencies` of `desktop`; electron-builder collects them, `asarUnpack: ["node_modules/**"]`, `npmRebuild: false`. The host loads them with `createRequire` pointed at `app.asar.unpacked`. Nothing is compiled. (A first attempt with `extraResources` failed: electron-builder drops folders named `node_modules` there.)
- **`useConptyDll: true` chosen** (the ConPTY shipped with node-pty, version 1.23).

| | inbox ConPTY (`false`) | bundled ConPTY (`true`) |
|---|---|---|
| All shell checks below | pass | pass |
| On resize | repaints the whole screen (12 of 12 visible lines sent again, 4 resizes of 4) | sends nothing (0 bytes) |
| `Clear-Host` | 30 erase-line sequences | `ESC[H ESC[2J ESC[3J` |
| Killing a terminal | starts a helper process that printed `AttachConsole failed` | no helper |
| Start (cmd to prompt) | 69 ms | 51 ms |

- **Trap found:** the bundled ConPTY asks the terminal for its identity (`ESC [ c`) at start and waits **3 seconds** if nobody answers (first runs: 3.1 to 3.8 s to prompt). The headless terminal in the host must answer queries (`xterm.onData` → pty). With the answer wired: PowerShell 568 ms, cmd 51 ms, Git Bash 711 ms.
- Rule for S1: the **host's headless terminal answers terminal queries; the window's xterm must not answer them a second time.**

## (b) Integration markers — PASS

Marks: `OSC 133;A|B|C|D[;exit];szp=<nonce>` and `OSC 7717;<nonce>;W;<folder>` (folder), `E;<command>` (exact text), `F;box` (exact input available). The nonce is random per terminal and removed from the environment by the script. A program that printed `OSC 133;D;0` and `OSC 133;D;0;szp=0000` was ignored (2 forged marks seen, 0 accepted).

| Shell | How | Order per command | Exit codes | Folder | Start |
|---|---|---|---|---|---|
| Windows PowerShell 5.1 | `-NoExit -Command ". ([scriptblock]::Create([IO.File]::ReadAllText($env:SZP_INTEGRATION)))"`; wraps `prompt` and `PSConsoleHostReadLine` | `E C D W A B` | `cmd /c exit 3` → 3; failed cmdlet → 1; `$LASTEXITCODE` still 3 afterwards; `$?` still `False` for the user | `C:\WINDOWS` after `Set-Location` | 406–568 ms with integration, 292–330 ms bare: **+100 to +240 ms** |
| …under **Restricted** policy (process-only, via `PSExecutionPolicyPreference`) | same | same | `exit 5` → 5 | yes | 431 ms; PSReadLine and exact input still available |
| …with a customised prompt (`(base) CUSTOM …>`) | same | same | yes | yes | prompt text kept, wrapped not replaced |
| cmd | `PROMPT` variable (`$e]…$e\`) | `D W A B` | **none** (blocks are `unknown`) | `C:\Windows` after `cd /d` | 51–69 ms |
| Git Bash 5.2 | `--init-file szp.bash -i`, `CHERE_INVOKING=1`; loads `/etc/profile` and the user's files first; `PS0`, `PROMPT_COMMAND`, `PS1` | `E C D W A B` | `false` → 1, `(exit 7)` → 7, `true` → 0, Ctrl+C → 130 | `/tmp` (converted by the host) | 711–813 ms |
| WSL (Ubuntu) | `wsl.exe -- bash --init-file /mnt/c/…/szp.bash -i`, `WSLENV=SZP_NONCE/u` | same | same | same | 4.9 s (WSL's own start) |

- Conda is not active in PowerShell on this laptop (no profile file exists), so the conda case was proven with an equivalent custom prompt function defined before the integration loads.
- PowerShell 7 is not installed. The same script is used for it; it is untested here.
- Known limits: in cmd, `PROMPT` is an environment variable, so a program started from cmd can read the nonce; cmd marks only drive folder and prompt position. A PowerShell error after an old non-zero `$LASTEXITCODE` is reported as 1 (told apart with `$Error`).
- Other checks: a program that asks a question (`Read-Host`) received direct keys and answered; `Ctrl+C` stopped `ping -t` (prompt back in 15–30 ms) and `sleep 30`; `less` switched the alternate screen on and off and the prompt marks came back; 3,000 lines kept in order with marks around them; a carriage-return progress bar stayed in one block.

## (c) The box text runs exactly — PASS

- **PowerShell method chosen:** the host hands the text over a private named pipe (`\\.\pipe\szp-<random>`), then sends one key chord (`Ctrl+Shift+F12`, `ESC[24;6~`). A PSReadLine handler reads the pipe and calls `RevertLine`, `Insert(text)`, `AcceptLine`. Nothing is typed character by character, nothing is written to disk.
  Evidence, text echoed by the shell (`E` mark) byte-equal to the text sent, in both ConPTY modes: simple; `@#{}[]|\~€éèàùçâêîôûäëïöü "dq" ''sq''` (output identical); three lines (`sum=42`); 1,800 characters (`.Length` → 1800).
- **bash method chosen (Git Bash, WSL):** bracketed paste (`ESC[200~ … ESC[201~`) then Enter. Accents and AZERTY characters identical; three lines ran as written (`sum=42`). bash reports several lines as several commands (`E C E C E C D`): a block takes the first `C` and the single `D`, and the text the box sent.
- **cmd:** typed directly, one line at a time (cmd has no multi-line input). Accents identical on screen.
- Fallback everywhere: if `F;box` never arrives (no PSReadLine) or the state is not "at prompt", keys go straight to the terminal.

## (d) Blocks and folding — method chosen

- **Blocks:** one normal xterm buffer; a block is the lines between its `C` mark (or `B` for cmd) and the next `D`, kept as xterm markers with decorations.
- **Folding:** rebuild the scrollback while the shell waits at its prompt: serialise the lines before and after the block, write them back without the folded lines, keep the removed text in memory to unfold. This is safe because the bundled ConPTY never repaints on resize (0 bytes, 4 of 4 resizes) and `clear` is a plain erase. ConPTY only knows the visible screen, so:
  - a block entirely in the scrollback folds at once;
  - a block that reaches the visible screen is folded after the shell's own clear-screen key (`Ctrl+L`) in PowerShell and bash, with xterm's `scrollOnEraseInDisplay` so nothing is lost;
  - in cmd, and whenever the state is not "at prompt", fold waits until the block has left the screen, and **"Open output in a side view"** is offered instead.
- Folds are a view of the window: after a window reload, blocks come back unfolded.
- Not turned into HTML: finished blocks stay terminal text.

## (e) Hooks, status lines and settings merge with real Claude Code — PASS, with two changes of plan

Session A (`--settings <file> --model haiku --permission-mode default --session-id <uuid> "<prompt>"`), started in a pty:
- 21 requests reached the local server, every one with the right token: `SessionStart` (0.66 s), `UserPromptSubmit`, `PreToolUse`/`PermissionRequest`/`PostToolUse` (Write), `PreToolUse`/`PostToolUse` (Agent), `SubagentStart` and `SubagentStop` (with `agent_id`, `agent_type`, `last_assistant_message`, `agent_transcript_path`), `Stop` (with `background_tasks`), `SessionEnd` (`prompt_input_exit`).
- `statusLine` ran (through Git Bash, forward-slash paths) and its output was shown; JSON had `model`, `effort.level`, `context_window.used_percentage`, `cost.total_lines_added`, `session_id`, `transcript_path`, `version`. `rate_limits` was absent on the first call (documented: only after the first answer).
- The owner's `~/.claude/settings.json` has no hooks and no status line, so merging with existing ones could not be observed; the documentation says hook lists add and `statusLine` from `--settings` wins. The bridge therefore runs the user's status line itself when one exists.
- `settings.json`, `settings.local.json`, `CLAUDE.md`, `keybindings.json` in `~/.claude`: same hash before and after, in all four sessions. The transcript was saved (the child-session variables were removed from the environment first).

**Change 1: no `subagentStatusLine`.** It works (JSON with `tasks[]`: id, agentType, status, description, startTime, model, tokenCount) but Claude Code 2.1.355 prints on screen "subagentStatusLine is deprecated in favor of mods and will stop working in a future release". Subagents are therefore followed with hooks only (`PreToolUse` of `Agent` for the task text, `SubagentStart`, tool events carrying `agent_id`, `SubagentStop` for the final message). Tokens and model per subagent show "Not available".

**Change 2: `command` hooks with `curl.exe`, not `http` hooks.** With `http` hooks and the server closed (session C), Claude Code printed "UserPromptSubmit hook failed / connect ECONNREFUSED" and "Stop hook failed". With `command` hooks (`curl.exe -s -m 2 -H @<header file> --data-binary @- <url> || true`, `shell: "bash"`, `async: true` for informative events), session D showed **no error at all** with the server closed, and every event arrived while it was open. The token lives in a header file, not on the command line.

Other facts used by the model: `Stop` can arrive while a background subagent still runs; a `SubagentStop` with an empty `agent_type` and no `SubagentStart` is Claude Code's own helper and is ignored; rejecting with `Esc` sends `Interrupt` (`reason: permission_denied`) and no `Stop`.

## (f) Answering a permission — PASS

| Case | Result |
|---|---|
| Hook pending | The terminal's own dialog is **visible at the same time** (session A, screen at +2.5 s) |
| Card answers **allow** (hook returns `decision.behavior: "allow"`) | Dialog closes, tool runs, transcript line "Allowed by PermissionRequest hook" (A, D) |
| Card answers **deny** with a message | "Error: Denied from the SZPShell card (proof) / Denied by PermissionRequest hook", session continues (B) |
| User answers **in the terminal** while the hook waits | Tool runs at once (`PostToolUse` 67 ms later). Claude Code does **not** close the hook's connection: the card must close when `PostToolUse`, `PostToolUseFailure`, `Interrupt` or `Stop` arrives, and the server then ends the request with an empty answer |
| Hook returns **nothing** (empty answer, or server closed, or time-out) | The dialog simply keeps waiting; `Esc` rejected it. **Nothing is approved by default** (B, C, D) |
| SZPShell closed | With `curl` hooks: dialog works as usual, no error (D) |

Method chosen: `PermissionRequest` is a synchronous `curl` command hook with a long time-out; the server holds the request until the card answers or the session moves on. Questions (`AskUserQuestion`) are documented as answerable through `PreToolUse` with `updatedInput`; this was not tried with the real program, so question cards answer only when the fake and the documented format agree, and always offer "Open terminal".

**Fifth session (after the hook commands were changed to quote every argument, from a folder with spaces, Claude Code 2.1.356):** `curl.exe -s --connect-timeout 0.3 -m 2 -H '@…/e dir with space/hdr.txt' -H 'Content-Type: application/json' --data-binary '@-' 'http://127.0.0.1:<port>/hook?t=<terminal>' || true`. Received with the right token and terminal marker: SessionStart, status line, UserPromptSubmit, Stop, status line, SessionEnd; the status line text was shown; no error on screen.

**Sixth session, through the packaged app** (`npm run e2e:claude`, `e2e/tests/claude.real.spec.ts`, 2026-12-23, passed in 6.1 s): a session started from the New session form with `--model haiku`; the card showed the complete command (`node -e "…writeFileSync…"`); the file did not exist before the answer; **Allow once** on the card made it appear; events stored: session-start, prompt, tool, permission-answered, stop; the status line gave model and context; `~/.claude/settings.json` and `settings.local.json` had the same hash before and after.

Real sessions used: 6 of 10.

## (g) serialport — PASS

`require("serialport")` loaded in the utility process of the packaged app from `app.asar.unpacked` (`@serialport/bindings-cpp/prebuilds/win32-x64`), and `SerialPort.list()` returned an empty list: no serial device is plugged in. Reading and writing a real port could not be tried; tests use the mock binding.
