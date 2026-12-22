# SZPShell: specification

Version 1.0, 2026-12-22. This is the contract for the build. Section 16 says what "done" means.

## 1. Product

**SZPShell is a Windows desktop app that makes terminals pleasant to use.** It runs the real PowerShell, cmd, Git Bash and WSL, shows several at once, and adds what they lack: a real text box, readable command blocks, folders you click instead of `cd`, saved commands, one-click project start, and a control room for Claude Code.

It belongs to the SZP suite with SZPMath and SZPFlow, and must look like it was made by the same person.

**User:** a student who codes with Claude Code every day, finds default terminals unpleasant, does not want to memorise commands, and starts several of his own apps and Claude sessions in parallel. He uses a French AZERTY keyboard.

**What sets it apart from Windows Terminal, Warp, Tabby and Wave:** the Claude Code control room, the Projects view, navigation without `cd`, and one calm design. No account, no AI key, no telemetry.

### Principles
1. **The terminals get the space.** With panels closed, at least 90% of the window is terminal (headers included) at 1440 × 900.
2. **A real terminal underneath.** Anything that works in Windows Terminal works here. When an improvement cannot be certain, it steps aside and the plain terminal remains.
3. **Nothing runs by surprise.** SZPShell never runs, answers, approves or resumes anything the user did not click or type. It shows the exact command first.
4. **Honest status.** Show what is known. If information is missing or old, say so instead of guessing.
5. **Local.** Nothing leaves the computer, apart from what the user's own commands do.

### Not in version 1
AI features inside SZPShell, accounts, sync, plug-ins, macOS and Linux builds, auto-update, mobile, themes other than SZPMath's, a code editor.

## 2. Reference material

`reference/` is git-ignored. Part of it is **private and contains real names**: never commit it, or copy names, logins or content from it into code, tests, docs, screenshots or commit messages.

| Path | Use |
|---|---|
| `reference/STYLE_GUIDE.md` | **Visual authority.** Exact tokens, components, states, Electron setup. It was written for SZPFlow: read "SZPShell" where relevant, and ignore its logo proposal |
| `reference/szpmath/` | SZPMath source: tokens, components, shell, desktop, logo, scripts, workflows |
| `reference/screenshots/light`, `dark`, `closeups` | What SZPMath looks like |
| `reference/szpflow/` | A copy of the code of SZPFlow 1.1 (a separate app, same owner, MIT), as an example. **Start from it**: `app/src/components`, `design`, `i18n`, platform layer, `desktop/src` (protocol, preload, storage, validation), scripts, lints, Playwright setup. Its `docs/DECISIONS.md` lists problems already solved. Copy and adapt what is useful into SZPShell. The two apps stay independent: SZPShell never reads, needs or changes `C:\SZPFlow` |
| `reference/PACKAGING_TEST.md` | Packaging lessons on this laptop |

If this file and the style guide disagree on a visual value, the style guide wins, except where section 11 is explicit. On anything else, this file wins.

## 3. Stack

Same versions as `reference/szpflow` (Electron 45.8.2, electron-builder 26.18, React 19.3, TypeScript 7 strict, Vite 8.4, Zustand 5, lucide-react, Vitest 5, Playwright 1.66.0, esbuild). CSS Modules over tokens. No Tailwind, no component library.

| Need | Choice | Notes |
|---|---|---|
| Terminal display | `@xterm/xterm` 6 with fit, search, web-links, unicode, serialize and WebGL add-ons | Fall back to the DOM renderer if WebGL is lost |
| Terminal state outside the window | `@xterm/headless` + serialize | The window can reload without losing terminals |
| Real terminals | `node-pty` 1.1.0 (ConPTY) | **Allowed native module.** It ships ready-made Windows x64 files in `prebuilds/`, including `conpty.dll` and `OpenConsole.exe` |
| USB serial | `serialport` 13 | **Allowed native module**, also ships ready-made files |
| Git | the system `git`, with argument arrays | |

**Native modules, important:** no other native module, and never compile one. npm 12 blocks install scripts by default, and that is fine: the ready-made files are in the packages. Set `npmRebuild: false`, never run electron-rebuild, and unpack both packages from the asar. The usual failure is `conpty.node`, `conpty.dll`, `OpenConsole.exe` or `conpty_console_list.node` missing from `app.asar.unpacked`: test this in the **packaged** app in S0. Compare `useConptyDll: true` and `false`, and record the choice.

## 4. Architecture

```
core/      pure TypeScript, no Electron, no React
  shell/     escape-sequence parser, blocks, state machine, suggestions, error explanations
  commands/  packs, danger rules, recipes
  projects/  project detection, ports
  claude/    event model, session model, transcript reader, summary
  types.ts   shared model (section 5)
app/       React interface, with app/src/platform (Electron or browser)
desktop/   main, preload, terminal host, Claude bridge, integration scripts, icons
e2e/       web.*.spec.ts and desktop.*.spec.ts, fixtures, fake Claude
scripts/   icon, lints, recordings
```

- **Terminal host:** all `node-pty` and serial work runs in one Electron `utilityProcess`, never in main or the renderer. It keeps a headless copy of each terminal, so a renderer reload or crash restores the screen while programs keep running. Data goes over a `MessagePort`, batched, with flow control (pause and resume) so that huge output never freezes the window.
- **Platform layer:** the interface runs in a normal browser against **recorded terminals and a simulated Claude**, for quick work and most tests.
- **Storage:** JSON files in `userData`, written atomically, with a schema version. Claude events in one append-only file per session. Nothing is written in the user's projects.
- **Keep reads behind functions in `core/`** (sessions, projects, commands). A future "SZP connector" shared by the suite will use them. Build nothing else for it.

### Security
Keep SZPFlow's setup: `app://` protocol, context isolation, sandbox, no Node integration, strict Content Security Policy, denied navigation and pop-ups, all renderer network requests cancelled. In addition:
- Preload exposes named functions only. Main validates every argument, including terminal ids, sizes and paths.
- **Terminal output is untrusted.** Render it only through xterm or as text. Links open only after a click, only `http`, `https` and files, with the target shown on hover. Output can never write to the clipboard, set a dangerous title, or trigger a command. SZPShell's own markers carry a random value per terminal, and markers without it are ignored.
- Paste uses bracketed paste where supported. Control characters are removed. Pasting several lines in plain mode asks first.
- Never start a program through a string: executable plus argument array. Never look for an executable in the current folder first.
- Passwords and keys are never stored. SSH uses Windows' own `ssh.exe`, which asks in the terminal.
- The Claude bridge is described in 8.2.

## 5. Shared model

Define `core/types.ts` first. Names may change, meaning may not.

- `Terminal`: id, kind (`powershell`, `pwsh`, `cmd`, `gitbash`, `wsl`, `ssh`, `serial`, `claude`), title, cwd, git branch, mode (`improved`, `plain`), state (`starting`, `prompt`, `running`, `fullscreen`, `exited`), integration level (`full`, `basic`, `none`).
- `Block`: id, terminal, command, cwd, start, end, exit code, state (`running`, `ok`, `failed`, `stopped`, `unknown`), position in the buffer.
- `Workspace`: name, tree of splits, one item per pane (kind, folder, title, Claude session id).
- `SavedCommand`, `Recipe`, `Pack`: title and explanation in French and English, text per shell, tags, danger level, source.
- `Project`: path, name, detected actions, chosen actions, groups.
- `ClaudeSession`: id, folder, name, model, mode, effort, state, waiting reason, goal, context, limits, tasks, subagents, files, commits, source (`connected`, `limited`), and `updatedAt` per group of fields.
- `ClaudeEvent`: time, session, subagent if any, type, short label, details that are safe to store.

## 6. Terminals

### 6.1 Kinds
Detect what exists and offer only that: Windows PowerShell 5.1, PowerShell 7, cmd, Git Bash, each WSL distribution. Settings chooses the default (PowerShell). SSH and serial are in section 10.

Load the user's normal profile. **Anaconda is installed on this laptop and changes the PowerShell prompt:** wrap the existing prompt, never replace it. Clean the environment given to terminals: remove Electron variables and any `CLAUDE_CODE_*` or `CLAUDECODE` child markers inherited from a parent session, otherwise Claude sessions started inside are not saved.

### 6.2 Shell integration
Small scripts mark prompt start, command start, output start, and end with exit code (OSC 133 A/B/C/D), the current folder (OSC 9;9 or 7), and the exact command text, each with the terminal's random value.
- PowerShell: through start arguments that work under the default Restricted policy. **Never change the execution policy.** Do not break the user's profile, conda, `$?` or `$LASTEXITCODE`.
- Git Bash and WSL: an `--init-file` that loads the user's own files first.
- cmd: through `PROMPT`. It gives folder and prompt position but not reliable exit codes: such blocks are `unknown` (grey), never falsely green.
- If the markers do not arrive, the terminal still works in plain mode, with one quiet line saying so.

### 6.3 Improved mode (default)
**Input box** at the bottom of the pane, in the spirit of Claude Code: a real text field with mouse selection, multi-line (`Shift+Enter`), undo, word movement, light syntax colours, and history with `↑` and `Ctrl+R`.
- It appears only when the shell is known to wait at its prompt. While a command runs, keys go straight to the program, and the box becomes a thin line: running time and a Stop button. Programs that ask something (`y/n`, passwords, a Python prompt) receive keys directly.
- Full-screen programs (Claude Code, `vim`, `less`, `htop`) use the whole pane, without box or blocks. Return cleanly afterwards.
- **What runs is exactly what was displayed**, including accents, quotes, several lines and long text.
- When unsure, use direct typing. A lost or doubled key is a critical bug.

**Blocks:** each command with its output has a thin status mark (running, green, red, grey), its duration, and on hover: copy command, copy output, run again, fold. A failed block shows its exit code. Move between blocks with `Ctrl+Shift+↑/↓`. The command stays visible at the top when its output is long.
- **Recommended method:** one normal xterm buffer with decorations. Fold by rebuilding the scrollback with a one-line summary while the prompt is idle. ConPTY repaints the visible screen, so turning finished blocks into separate HTML is risky: only do it if S0 proves it survives resizing, `clear`, full-screen programs and progress bars. If folding cannot be made reliable, offer "Open output in a side view" instead, and say so in the report.

### 6.4 Plain mode
A classic terminal in SZPMath's look, per terminal, switched with one button or `Ctrl+Shift+M`. Everything outside the pane still works.

### 6.5 Clickable output
Links, files with line numbers (`src/app.ts:12:5`, Python `File "x.py", line 3`), and folders. Existing paths only, resolved from the block's folder. Click: a small menu (Open, Open in VS Code at that line, Show in folder, Copy path, Go there). `Ctrl+click`: the first action. "Open" never runs a program or script.

### 6.6 Suggestions
In the input box: grey completion from history (preferring this folder), and a small list for files, folders, git branches, npm scripts, SSH hosts, saved commands and common options of well-known tools. `Tab` or `→` accepts, `Esc` closes. Under 50 ms, always local. Suggestions never move the text while typing.

### 6.7 Errors explained
At least 40 rules in `core/shell/errors`, each with a test, a sentence saying what happened, and the likely fix in both languages. Examples: command not found, scripts disabled (`npm.ps1`), port in use, module missing or wrong environment, not a git repository, rejected push, permission denied, file locked, wrong folder (no `package.json`), path with spaces, SSH refused or host key changed, serial port busy.
One quiet line under the block, expandable. A fix is **inserted** in the box, never run. For a changed SSH host key, explain the risk before the fix.

### 6.8 Header of a pane
28 px: icon, **clickable path** (each part goes to that folder, the arrow lists its subfolders), git branch, state. On hover: split, maximise, mode, close. Closing a pane with a running command asks first.

### 6.9 Performance
On this laptop: SZPShell adds under 300 ms to the shell's own start time. Typing shows within 50 ms. 100 MB of output does not freeze the window, and `Ctrl+C` still works during it. Twelve open terminals stay smooth. Scrollback is 10,000 lines by default.

## 7. Window and navigation

### 7.1 Layout
```
┌──┬───────────────────────────────────────────────┬─────┐
│  │ [workspace] [+] [↺ Resume]                    │ ─□× │  36 px, also the title bar
│44├───────────────────────┬───────────────────────┴─────┤
│px│ path · branch     28px│                             │
│  │ terminal              │ terminal                    │
│  │ [ input box         ] │ [ input box               ] │
└──┴───────────────────────┴─────────────────────────────┘
```
- **One strip only**, using Electron's `titleBarOverlay` so Windows keeps its own buttons. It holds workspace names, **+** and **Resume**.
- **Thin sidebar, 44 px, icons with tooltips:** Terminals, Claude Code, Projects, Commands, Folders. At the bottom: Settings. Commands and Folders open a 300 px panel that closes again on a second click, on `Esc`, or after use unless pinned. `Ctrl+Shift+B` hides the sidebar completely.
- **Claude Code** and **Projects** are full views. Terminals keep running behind them.

### 7.2 Starting
**The app opens empty and calm:** the logo, a **+** button (add a terminal) and beside it **Resume where I left off**, with one line saying what that is ("4 terminals in 2 workspaces, yesterday 23:40"). Nothing starts automatically.
- **+** opens the default terminal. Its arrow lists every kind, plus "In a folder…", "Claude Code session" and saved workspaces.
- **Resume** restores layout, folders and titles in fresh terminals, and offers to continue Claude sessions. It never runs an old command again: each pane may show "Last command: `npm run dev`" with an Insert button.

### 7.3 Splitting and workspaces
Drag a pane by its header to any side of another, with a preview. Resize with the mouse or keyboard, maximise and restore, move a pane to another workspace. Save a workspace under a name and open it in one click.

### 7.4 Folders
- **Jump:** `Ctrl+Shift+O` or typing in the Folders panel finds a folder by part of its name (`szpfl`, `math doc`), ranked by use, from visited folders, pinned folders, projects and a background index of chosen roots (home and `C:\` first levels by default, skipping system folders, `node_modules` and similar). Accents and small typing errors are tolerated. Under 100 ms.
- Choosing a folder goes there in the current terminal if it is at its prompt, otherwise opens a new one. The change of folder uses the right syntax per shell (other drives in cmd, `/c/...` in Git Bash, `/mnt/c` in WSL) and is written in the terminal like any command.
- Pinned and recent folders, and an optional small **file tree** that follows the active terminal: open, open in VS Code, copy path, insert path, new folder. No deleting in version 1.

### 7.5 Command palette and shortcuts
`Ctrl+Shift+P` finds every action, saved command, folder, project and session.
**AZERTY matters:** `Ctrl+Alt` equals `AltGr` on this keyboard, so no shortcut may use `Ctrl+Alt`. `@ # { } [ ] | \ ~ €` and dead keys (`^`, `¨`) must work in the box, in plain mode and in full-screen programs. App shortcuts use `Ctrl+Shift` and never take keys that programs need. `Ctrl+C` copies when text is selected, otherwise interrupts. `Ctrl+V` pastes, except in Claude Code sessions, where the program's own image paste must keep working. All shortcuts are listed and can be changed.

**Quick terminal:** a global shortcut (default `Ctrl+Shift+Space`, off if already taken, with a message) drops one terminal over the current app and hides it again. It works while SZPShell runs. Closing the window with commands running asks: stop them, or keep running in the notification area.

### 7.6 Notifications
A Windows notification when a command of more than 15 seconds ends or a program waits for an answer while its pane is not visible. Clicking goes to it. Can be turned off per terminal.

## 8. Claude Code (the most important view after the terminals)

**Goal:** run up to four sessions side by side, know in two seconds which one needs attention, understand what its subagents are doing, and read in the morning what happened at night.

### 8.1 Where information comes from
| Source | Gives | Stability |
|---|---|---|
| Hooks (JSON events) | prompts, tool use, permissions, questions, subagents, tasks, stops, errors, compaction | documented |
| `statusLine` command (JSON) | model, effort, context %, 5-hour and 7-day limits with reset time, name, lines changed | documented |
| `subagentStatusLine` command (JSON) | each running subagent: type, description, short progress, state, start, model, tokens | documented |
| `claude agents --json --all` | sessions running elsewhere, background sessions, waiting reason | documented |
| Transcripts in `~/.claude/projects` | old sessions, history | **internal format, can change at any release** |
| `git` in the session's folder | files and commits | stable |

Read the current documentation before coding (`code.claude.com/docs/en/`: `hooks`, `statusline`, `agent-view`, `cli-reference`, `sessions`). Every parser tolerates missing, unknown and new fields. If a source stops working, show "Not available" on that field only.

### 8.2 The bridge
- SZPShell starts Claude Code with **`--settings <generated file>`** for that session only. The file adds hooks, `statusLine` and `subagentStatusLine`. **Never modify `~/.claude/settings.json`, `~/.claude.json` or a project's `.claude/`.** The user's own hooks must keep working (lists merge). If the user already has a status line, run it and show its result: do not replace it.
- `claude` typed by hand in a SZPShell terminal is connected the same way, through a small wrapper from the shell integration that passes every argument unchanged. It can be turned off. If the user passes his own `--settings`, leave the call alone.
- Hooks send to a server in SZPShell: `127.0.0.1` only, random port, random token per session in a header, `Host` checked, requests with an `Origin` refused, size limit, known routes only, no cross-origin headers.
- **Never slow or break a session.** Informative hooks answer immediately. If SZPShell is closed or busy, Claude Code continues normally: failures are never blocking, timeouts are short. Find out in S0 which events accept `http` hooks (the documentation recommends `command` for `SessionStart`) and what Windows runs status line commands with (Git Bash if installed: forward slashes in paths). `curl.exe`, included in Windows, is a candidate for sending, with the token outside the command line.
- **Store little:** tool name, file path, first line of a command, times, results. Secret-looking values are masked with SZPFlow's rules. Never store file contents, full tool output, or `.env` content. Events are kept 90 days (adjustable), with Delete all.
- Sessions started outside SZPShell appear with source `limited` and a line explaining why there is less information.

### 8.3 States
One vocabulary everywhere, each with an icon, a word and a colour: **Needs you** (permission, question, plan to approve), **Working**, **Waiting for limit** (with the reset time), **Done** (ready for the next prompt), **Error**, **Ended**. A session waiting only for background subagents is Working, not Done. Order: Needs you first.

### 8.4 Four views, in a segmented control
1. **Grid:** 1 to 4 real terminals. Under each, a 28 px line: state, current action, subagents running, context, model. A fifth session opens as a card at the side.
2. **Focus:** one large session, with a details panel at the right (8.5) and the other sessions as small cards. Click a card to swap.
3. **Dashboard:** cards only. The plan limits and all "Needs you" cards come first. Everything about a session's health is readable without scrolling inside its card.
4. **Timeline:** one session over time. Rows: main session, each subagent as a bar, and points for prompts, test runs (pass or fail), commits, questions, refusals, compactions, limit pauses and errors. Click for details. Filters, zoom, and "What happened between 01:00 and 03:00". It must stay readable for a six-hour night with 60 subagents.

### 8.5 What a session shows
- **Now:** the current action in plain words ("Editing `tokens.css`", "Running the tests", "Waiting for 2 subagents") and the last message in one line.
- **Subagents:** type, task, state, time, model, tokens. For finished ones, the final message. The tree if subagents start others. Running first, then latest. Totals.
- **Progress:** task list with counts, active goal and its text, elapsed time. **No invented percentage.**
- **Model and limits:** model, effort, permission mode, context used (warning above 80%), 5-hour and 7-day limits with reset times. Limits belong to the account: show them once at the top, with the time of the last update.
- **Files and commits:** files changed since the session started (added and removed lines) and commits made meanwhile, from git, with "Open in VS Code". Several sessions in one folder cannot be separated reliably: say so. "Open in SZPFlow" appears only if SZPFlow 1.2.0 or later is installed (called with `--open <folder>`), since earlier versions cannot receive a folder.

### 8.6 Actions
- **New session:** folder (projects, recent, browse), model, effort, permission mode (Manual, Accept edits, Plan, Auto), name, first prompt (empty, typed, or from the library). The exact command is visible. `bypassPermissions` is not offered. Choices are remembered per folder.
- **Answer from a card:** for a permission, show the tool and the **complete** command or file, then **Allow once** or **Deny** with an optional message. For a question, show its options and a free answer. For a plan, open the terminal.
  - S0 must establish how this behaves with the terminal's own dialog, which the documentation does not say. Required result: answering in either place works, the other closes, the session never hangs, and **nothing is ever approved by default, by timeout or by a closed window**. If this cannot be guaranteed for one kind of request, that card shows "Open terminal" instead.
  - No "always allow" and no "allow all" in version 1.
- **Find and resume:** search past sessions by project, date, name and prompt text. Preview, Resume, or Copy as a new session (`--fork-session`). Warn if the session is already open elsewhere. **Claude Code deletes transcripts after 30 days by default** (`cleanupPeriodDays`): show the remaining days, and explain the setting without changing it.
- **Prompt library:** saved prompts with title, tags, per-project or general, usable for a new session or a running one. Include a few original starters: explore a project, plan first, fix a bug with a test, review my changes, autonomous build with a goal, end-of-session report.
- **Composer:** a larger box for long prompts, with images dropped or pasted. Images go to an app folder and their path is inserted. It sends only on click or `Ctrl+Enter`, and keeps a draft per session.
- **Stop** (`Esc` to the session), **End**, rename, open folder.

### 8.7 Night mode
A checklist before a long run, each line with its real state and what to do:
- plugged in, and enough free disk space;
- **the computer stays awake while the session works**, using Electron's `powerSaveBlocker` and not a Windows setting. State clearly that closing the lid can still put the computer to sleep, with a button to the Windows page;
- Windows Update: say whether a restart is waiting or updates are paused, with a button to the page. Say "unknown" if it cannot be read;
- permission mode suited to working alone, and whether the project denies questions;
- "Continue automatically at usage limit": show the value if it can be read, otherwise remind;
- clean git state, and the folder already trusted.

Then **Start the night**. Afterwards, a **morning summary made only from recorded facts:** duration and pauses, how it ended, commits, files changed, test runs and their last result, subagents, refused actions, open questions, and report files written that night (`*REPORT*.md`), openable. It says "SZPShell saw…", never judges quality, and can be copied as Markdown.
Closing SZPShell ends the sessions it hosts: during a night, ask twice and say what would stop.

## 9. Projects

**Goal: start any of his apps without remembering a command.**
- Add folders, or accept those found in chosen roots. Each project is one row or card: name, path, type, branch, running state.
- **Detect actions** from `package.json` scripts, `pyproject.toml`, `requirements.txt` and common entry files, Vite, Electron, Flask, FastAPI, Django, Streamlit, Jupyter, `docker-compose.yml`, `Makefile`, PlatformIO and Arduino sketches, `.bat` and `.ps1`. Choose the package manager from the lock file and the Python environment from `.venv`, `venv`, conda files or a remembered choice. Say why each action was found.
- **Main action** (Start) plus others (Test, Build, Install) behind a menu. The user can rename, edit, reorder, hide or add. **Nothing runs before a click, and the first click on a detected command shows it for confirmation.**
- Running: green state, time, Stop, Restart, and **Open in browser** once the address appears in the output and answers. Stop sends `Ctrl+C`, waits, then offers to end the process tree it started.
- **Groups:** start several together (backend and frontend), side by side in one workspace, in order, optionally waiting for an address.
- **Busy port:** say which program uses it and since when. Offer another port when the tool supports it, or ending that program after confirmation. Never offer to end system processes.
- Shortcuts per project: open a terminal here, a Claude session here, VS Code, the folder.

## 10. Commands, Raspberry Pi and ESP32

### 10.1 Commands
Named just **"Commands"** ("Commandes" in French).
- **Insert** into the active terminal's box (default), or **Run**. Save any past command from its block. Edit, tag, pin, search, use count.
- A command can contain `<parts>`: when inserted, the first is selected and `Tab` goes to the next. No form.
- **Explanation:** one plain sentence per command, and a word on each option for pack commands.
- **Danger levels:** normal, caution, destructive. Rules cover, for each shell: recursive or forced deletion, format and disk tools, `git reset --hard`, `clean -fd`, `push --force`, `Remove-Item -Recurse`, overwriting redirects, `shutdown`, registry edits, downloaded scripts piped to a shell. A destructive command shows what it would affect (real folder, number of files if quick) and needs a second confirmation. This also applies to commands typed in the box (can be turned off). In plain mode, say that there is no such protection.
- **Recipes:** several commands in order, shown before starting, stopping at the first failure, with progress. Example: save my work with git (status, add, message, commit), start clean, update everything.
- **Packs, 12 to 25 commands each, useful to a beginner:** Git, Python and environments, Claude Code, Raspberry Pi, ESP32 and Arduino, npm and Node, Windows fixes, Files and folders. Each entry has the right syntax per shell and a source link. **Check them against official documentation. Leave out anything uncertain.** Never include commands that weaken Windows security.

### 10.2 Raspberry Pi over SSH
Save a machine: name, host (`raspberrypi.local`), user, port, optional key file. Connect in one click with `ssh.exe`. Clear help for: not found on the network, refused, wrong user, changed key. Optional blocks and folder tracking on the Pi through a script sent for that connection only, leaving no file there. A guide to create a key, with every command shown.

### 10.3 ESP32 and Arduino over USB
List serial ports with readable names, connect at a chosen speed (115200 by default), send lines, line-ending choice, time stamps, clear, save to a file, automatic reconnection after reset or upload. Release the port on request so that an upload can use it. If the board does not appear, explain cable and driver.

These two cannot be tested on real boards during the build. Use a fake serial port and a local fake `ssh` program, and say so in the report.

## 11. Look

- **Classic SZPMath**, from SZPFlow's current `tokens.css`: same surfaces, radii, spacing, motion, Arial for the interface, blue accent, light and dark themes following the system by default.
- **The terminal surface is near-black (`#0c0c0d`) in both themes by default**, like the logo. A setting makes terminals follow the light theme. Font: `Cascadia Mono`, then `Consolas`; size 13, adjustable. Write one 16-colour palette per surface, harmonised with the tokens. Check that Claude Code, `git diff`, `npm` and Python errors are readable in both.
- Pane separation by hairlines and small gaps. The active pane has a clear but quiet border. The input box is a rounded field, slightly lighter than the terminal, with one accent when focused.
- **Logo:** exactly SZPMath's mark (same sigma, cursor bar, corner radius) on **black**: a very slight gradient from `#2a2a2d` to `#050506`, white glyph, cursor `#e5e5e7`. Add the thinnest light edge needed to stay visible on a dark taskbar. Generate every icon size with the adapted script, and look at 16, 24 and 32 px.
- No emoji, glow, decorative gradient, fake CRT effect, or card inside a card. Colour is never the only signal. Respect reduced motion.
- Good at 1440 × 900 and 1920 × 1080, usable at 1000 × 600, and correct at 125% and 150% Windows scaling.
- French and English, every string in locale files. Follow the system language.
- Every view has designed empty, loading, partial and error states.

## 12. Settings and Help
Theme, language, terminal font and size, default terminal, start folder, improved or plain by default, notifications, shortcuts, indexed folders, Claude bridge (on or off, what is stored, delete), danger warnings, resume history, stored data with size and delete. Command history is kept locally, and lines with secret-looking values are not saved. **Terminal output is not saved to disk.**
Help: a short tour, the states and colours, shortcuts, what is stored, limits.

## 13. Priorities

Finish each level before starting the next.
- **P0, terminals:** sections 4, 6.1 to 6.5, 6.8, 6.9, 7.1 to 7.3, installer.
- **P0, Claude Code:** all of section 8. It must be excellent, not just present.
- **P1:** Commands, Folders, Projects, suggestions, explained errors, palette, notifications, quick terminal, SSH, serial, both languages, settings.
- **P2:** file tree, saving serial output, importing and exporting commands, zoom in the timeline, notification-area icon.

A P2 item that is not ready is **left out cleanly**. No dead buttons, "coming soon" or fake data.

## 14. Tests

### 14.1 Safety while testing
- Tests run in temporary folders inside `.tmp/`, with a separate `userData` and, wherever possible, a separate home folder. They never touch the user's profile, `~/.claude`, history, SSH files or real projects.
- **Destructive commands are only ever parsed by tests, never run.**
- End only processes the test started, by their own id.

### 14.2 Core
Parser fed with **recorded real output** cut at every possible byte position, blocks, danger rules (including false positives), error rules, folder ranking, project detection on small fixtures, port reading, Claude events (missing, unknown and hostile fields, wrong order, duplicates), session states, summary facts.

### 14.3 Real terminals (desktop, packaged app)
For PowerShell 5.1, cmd and Git Bash, plus PowerShell 7 and WSL if installed: start, prompt found, run, exit codes, folder change, multi-line, accents, AZERTY characters, long lines, `Ctrl+C`, a program that asks a question, a full-screen program, resize during output, `clear`, 100 MB of output, exit. With the default execution policy and with a customised prompt. Reload the window during a running command: nothing is lost.

### 14.4 Claude Code
- **`e2e/fixtures/fake-claude`** reads the generated settings, calls its hooks and status lines like the real one, and plays scenarios: simple session, 12 subagents, permission, question, limit reached then resumed, crash, compaction, six-hour night (accelerated). Its messages follow the documented format, and most tests use it.
- **The real Claude Code:** at most 10 very short sessions with the cheapest model (`--model haiku`), in `.tmp/claude-check/`, to confirm that settings merge, events arrive, status lines work, a permission can be answered, and the user's files in `~/.claude` are unchanged apart from normal session records. Not part of `verify:all`. If this is refused, do not work around it: write in the report exactly what was not confirmed.
- SZPShell closed in the middle of a session: Claude Code continues without a visible error.

### 14.5 Interface
Every view in both themes and both languages, keyboard only, 1000 × 600, no console errors, automated accessibility check. Playwright captures everything into `e2e/shots/`. The orchestrator **opens and looks**, compares with SZPMath, and fixes. At least twice for Terminals, Grid, Focus, Dashboard and Timeline.

### 14.6 Commands
`dev`, `build`, `typecheck`, `lint`, `unit`, `e2e:web`, `pack`, `e2e:desktop`, `dist`, `icon`, `e2e:claude` (real, by hand).
**`verify`** = typecheck, lint, unit, build, e2e:web. **`verify:all`** = verify, pack, e2e:desktop, dist.

## 15. Milestones

Commit after each, with tests passing.

| | Milestone | Done when |
|---|---|---|
| S0 | **Proofs, before any interface.** In a packaged test app: (a) `node-pty` works in the utility process, (b) integration markers in each shell under the default policy and with conda, (c) box text runs exactly, (d) block and fold method, (e) hooks, status lines and settings merge with real Claude Code, (f) answering a permission, (g) `serialport` lists ports | `docs/PROOFS.md` records each result with evidence and the method chosen |
| S1 | Foundations: workspaces, tokens, lints, types, terminal host, icon, packaged app with one real terminal | The packaged app runs PowerShell |
| S2 | Layout, splits, workspaces, start screen, plain mode, all Windows shells | Section 7.1 to 7.3 |
| S3 | Integration, input box, blocks, headers, clickable output | Section 6.1 to 6.5 and 14.3 |
| S4 | Claude bridge, event store, session model, fake Claude | Section 8.1 to 8.3 |
| S5 | Claude views and session details | Section 8.4 and 8.5 |
| S6 | Claude actions, library, old sessions, night mode | Section 8.6 and 8.7 |
| S7 | Folders, Commands, suggestions, errors, palette | Sections 6.6, 6.7, 7.4, 7.5, 10.1 |
| S8 | Projects, notifications, quick terminal, SSH, serial, settings, languages | P1 complete |
| S9 | Hardening: speed, security, visual passes, accessibility, P2 | Section 14 satisfied |
| S10 | Release: installer, README, CI files, final review | Section 16 satisfied |

If a proof fails, choose the best fallback written in this file, record it and continue. After S1, `core/`, `desktop/` and `app/` work can run in parallel.

## 16. Definition of done
1. `npm run verify:all` exits 0 on a final full run, with no skipped test.
2. `desktop/release/` contains `SZPShell-1.0.0-windows-x64.exe`.
3. All P0 and P1 features work in the packaged app.
4. `docs/PROOFS.md` is complete, and the real Claude Code check is done or its absence explained.
5. An independent `reviewer` pass on the final code reports no open critical or major problem.
6. `README.md` in English and `README.fr.md`: what it is, screenshots with invented content only, installation with the unsigned-app warning, privacy, limits, commands, MIT licence (holder "SZP").
7. `.github/workflows/` adapted from SZPFlow. The report says they have not run.
8. A search confirms that no name, login or private path is in a tracked file or commit message.
9. Everything is committed locally. Nothing is pushed or tagged.
10. `notes/MORNING_REPORT.md` exists (see `CLAUDE.md`).
