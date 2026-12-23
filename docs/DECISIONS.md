# Decisions

One line each: what, and why. Newest at the bottom.

## S0

- **Bundled ConPTY (`useConptyDll: true`).** Why: it never repaints on resize, which keeps scrollback clean and makes folding safe; see `docs/PROOFS.md` (a).
- **The host's headless terminal answers terminal queries; the window's xterm never does.** Why: the bundled ConPTY waits 3 s for an identity answer at start, and two answers would be typed into the shell.
- **Native modules are collected by electron-builder and unpacked (`asarUnpack`),** loaded with `createRequire` from `app.asar.unpacked`. Why: `extraResources` drops `node_modules` folders.
- **Marks: OSC 133 A/B/C/D with `szp=<nonce>`, and OSC 7717 for folder, command text and capabilities.** Why: OSC 9;9 and 7 cannot carry the random value.
- **PowerShell input goes through a private named pipe and one PSReadLine chord (`Ctrl+Shift+F12`).** Why: the text runs byte for byte, multi-line included, with nothing on disk.
- **bash input uses bracketed paste; cmd is typed, one line at a time.** Why: bash supports it natively; cmd has no multi-line input.
- **Folding rebuilds the scrollback at the prompt; a block still on screen is first scrolled away with the shell's own `Ctrl+L`; cmd offers "Open output in a side view" until the block has left the screen.** Why: ConPTY only knows the visible screen.
- **Hooks are `command` hooks calling `curl.exe`, asynchronous for informative events.** Why: `http` hooks print a visible error in Claude Code when SZPShell is closed; `curl … || true` is silent.
- **`subagentStatusLine` is not used.** Why: Claude Code 2.1.355 prints a deprecation warning on screen when it is set. Subagents come from hooks; their tokens and model show "Not available".
- **The Restricted policy is simulated in tests with `PSExecutionPolicyPreference` for one process.** Why: the machine's policy must never change.
- **`*.bash` files are stored with LF endings (`.gitattributes`).** Why: bash fails on CRLF.

## S1 to S4

- **A question card shows the question and its options, and answers through "Open terminal".** Why: answering from a card needs a `PreToolUse` hook that Claude Code waits for, and while it waits the terminal's own dialog is not shown, which breaks "answering in either place works". Permissions keep both ways.
- **Secret masking is SZPFlow's `core/src/security`, copied unchanged.** Why: SPEC 8.2 asks for the same rules.
- **Danger rules read a command with a small splitter that keeps quoted text as one word.** Why: `echo "rm -rf /"` and a commit message must never raise a warning.
- **Detected project commands never contain a name that needs quoting** (script names, file names outside a safe set are left out). Why: a hostile `package.json` must not be able to build a command line.
- **In test mode only `SZPSHELL_CLAUDE_BIN` is used as `claude`.** Why: no test can ever reach the real program or the plan's limits.
- **`.cmd` launchers of `claude` are read and their target is started directly.** Why: no `cmd.exe`, no command string.
- **Each generated settings file carries its terminal id (`?t=`).** Why: a `claude` typed by hand must land in the right pane's session.
- **Keep-awake stops 2 minutes after no night session is working or waiting for a limit.**
- **A permission whose hook connection is lost stays shown but cannot be answered from its card.** Why: the answer would go nowhere.
- **Hook commands quote every argument.** Why: a Windows user name with a space broke the header-file path; found by the engine agent, to be confirmed with one real session.
- **The input slot keeps one height, idle or running; a taller box covers the terminal instead of resizing it.** Why: the pty must not be resized at every command.
- **Next and previous pane are `Ctrl+Shift+PageDown/Up`.** Why: `Ctrl+Shift+arrows` select words in the box.
- **Claude terminals opened from the Claude view have no workspace pane; grid places never move when a state changes.**
- **The "+" menu's "Claude Code session" opens the New session form.** Why: the command is seen before it runs.

## S7 to S9

- **A new Claude session is "Starting" until Claude Code sends its first event; prompts can be sent only to a session that is Done with nothing pending.** Why: review finding; an Enter sent to a session showing its own trust screen or a dialog could approve it.
- **A subagent's pending permission is kept when the main session stops or gets a new prompt.** Why: review finding; its card vanished while the terminal dialog was still open.
- **A permission card shows every argument of tools SZPShell does not know, and cannot answer a request whose text had to be cut.** Why: the user must see all of what he approves.
- **bash and cmd always clear the shell's line before a box submit** (one core test expectation changed with it). Why: review finding; a key pressed while a command ran (Up) reached the next prompt unseen and the box text was appended to it.
- **Git Bash after a resize: if a command stays silent for 500 ms the host resizes by one row and back; at a prompt, typed input waits 130 ms behind two harmless Ctrl+G.** Why: MSYS under ConPTY sometimes stops delivering output after a burst of resizes, and loses the first key after a resize (measured with bare node-pty, both ConPTY builds). Limits: a running program can still lose the first key typed after a resize; a history search is cancelled by a resize.
- **Ctrl+C pressed while a command is starting is held until the shell says the command began (1.5 s at most).** Why: it was read by the line editor and ignored.
- **Port and process facts come from `netstat` and one PowerShell call with an integer argument.** Why: name, owner and start time without admin rights. Only a process of the current user outside `C:\Windows` can be ended.
- **Test mode indexes only the test home, never `C:\`; `saveText` adds `.txt` to a name Windows would run.**
- **SSH and serial live in the + menu and the palette.** Why: no permanent screen space.
- **Importing and exporting commands exists on the desktop side but is left out of the interface (P2).**
- **Night check facts have one fixed set of keys in `core/src/types.ts`.** Why: review finding; the desktop and the interface had drifted apart and the checklist was wrong.
- **A requested terminal folder is used or refused (`folder-not-found`), never replaced by another.** Why: final review; a project command could otherwise run in the home folder.
- **No spare Ctrl+G after anything was typed at a Git Bash prompt.** Why: it would cancel a history search; the price is one possibly lost key there after a resize.
- **Everything written to a terminal goes through one ordered queue** (keys, pastes, box submits, Ctrl+C). Why: keys held after a resize could overtake a submit.
- **A session that ended and starts again with the same id lives again; a compaction never changes its state or its requests.** Why: final review; a resumed session stayed "Ended" and its permission requests were not shown.
- **The bridge itself keeps the computer awake for the night sessions it hosts** (starting, working, needs you, waiting for a limit; 2 minutes of grace). Why: it must not depend on the window asking.
- **Project actions always run in PowerShell, whatever the default terminal.** Why: reviewer finding; detected commands (`.venv\Scripts\python.exe`, `.\start.bat`) are written for it and lose their backslashes in Git Bash. "Terminal here" keeps the default terminal.
- **A Claude session whose program fails to start is shown as ended with its error, and a failed resume leaves the old record as it was.** Why: it left a "Starting" card for ever.
- **A session started while the bridge was off reads "No information", never "Starting".**
- **The start-time test compares medians of nine runs instead of means of five; the 300 ms target is unchanged.** Why: it failed once in a full run at +359 ms for Git Bash while a direct measurement gave +34 ms at the median (bare 900 ms, integrated 934 ms, single runs spread over 772–1167 ms). A mean of five is decided by one slow start; the median measures what the integration adds.
- **Detected npm, pnpm and yarn commands call the `.cmd` launcher (`npm.cmd run dev`).** Why: project actions run in PowerShell, where `npm` is `npm.ps1`, which the default Restricted policy refuses; the `.cmd` twin works under any policy. bun is a program and keeps its name. Asked by the owner after the release run; project and web test expectations follow the new command.
- **The application id is `fr.szp.szpshell`, and development or test runs under `electron.exe` use `fr.szp.szpshell.dev`.** Why: the owner saw Electron's atom in the taskbar and on notifications for the installed app, although the executable, the window and the shortcut all carry the SZPShell icon (each was extracted and looked at). The check scripts had run `electron.exe` hundreds of times under the app's own id, and Windows keeps one icon per id. A new id starts clean; the old one (`fr.szpshell.app`) is no longer used.
- **The installer's folder is `SZPShell`** (`build.extraMetadata.name`), not `@szpshelldesktop` derived from the workspace package name.
- **A folded block can always be shown again.** It unfolds in place whenever the shell is at its prompt, in every shell, with no clear-screen detour; when it cannot be rebuilt safely (text below the cursor, or the scrollback would push out its first lines), the same button and the "… lines folded" line open the stored output beside the terminal. Why: the owner folded a block in cmd and could not get it back; the button was disabled for folded blocks on screen in cmd and whenever the terminal was not at its prompt. This replaces the Ctrl+L step described in `PROOFS.md` (d) for unfolding.
- **A project's Stop sends Ctrl+C, and a second one 0.7 s later if the command still runs.** Why: `npm.cmd` answers the first with "Terminate batch job (Y/N)?" in the system's language; a second Ctrl+C ends that question in any language (checked on real PowerShell).
- **The window asks again for a few seconds when a terminal it has just heard of cannot be attached yet.** Why: a Claude session's terminal could stay empty on a fresh start, a timing race between the announcement and the registration of its id.
- **The resume test checks that no program was started with `--resume` and that no session is live before the button is pressed,** instead of "the facts file is absent". Why: the ended stand-in program sometimes writes its last facts after the test removed the file (1 run in 6), which failed a full run without anything having started.

## After 1.0.0 testing by the owner (interface)
- Claude Code page has three views (Sessions, Dashboard, Timeline): Grid and Focus were the same idea twice; Sessions shows one session large and up to four pinned. Overrides SPEC 8.4.
- The rail holds pages only; Commands and Folders are labelled buttons in the title strip, because they act on the current terminal. Their panel opens on the right, under them.
- In Sessions the top (strip and Claude bar) hides itself and overlays when revealed, so a reveal never resizes a terminal. Only there, by the owner's choice.
- "Terminal beside" belongs to its session and is not listed in Terminals; it is not restored after a restart.
- Installer: assisted wizard with SZPShell artwork, per-user forced, no licence page. Preferences are asked in the app on first start (`welcomeSeen`), then a walkthrough, because the installer can only draw classic Windows controls and may not be run during the build.
- "Start with Windows" is left out: it needs a registry write that cannot be tested under the project rules.
- e2e expectations that named the old views, rail buttons or the shortcut count (24 to 26) are rewritten for the new design, not loosened.
- A busy shell beside a session is stopped only by an action that asked first, so a running command is never lost silently. It stays open when Claude exits by itself (owner's choice).
- The tour makes the app inert, like the welcome: Enter meant for "Next" reached the terminal behind it and could run a draft or answer a permission.
- Project Stop sends a second Ctrl+C only when the output ends with a "(Y/N)?"-shaped question, checked for 2 s. Why: a blind second one force-killed commands that were stopping cleanly.
- The installer no longer offers a folder choice: the uninstaller deletes the install folder recursively, and a chosen folder whose name contains "SZPShell" gets no dedicated subfolder.
- Data of the first builds (%APPDATA%\@szpshell\desktop) is copied once into the new folder, filling in only what is missing; the old folder is never changed.
- A terminal belongs to one Claude session record: after /clear or /resume the new record takes it and the old one lets go.

## macOS beta (1.1.0-beta.1)
- One seam decides everything that differs by system (`core/src/os.ts`); `AppInfo.os` and `capabilities` tell the interface what exists. Why: no `process.platform` checks scattered through the code, and Windows behaviour stays where it was.
- On macOS the terminals are zsh and bash. Left out of the beta: serial ports, the global quick-terminal shortcut, PowerShell. Why: none can be checked without a real Mac, and none is needed to try the app.
- zsh is integrated through a `ZDOTDIR` of our own that reads the user's files in the usual order, then sets `ZDOTDIR` back. Why: nothing is ever written in the user's home, and child shells see the user's own setup.
- macOS ships bash 3.2, which has no `PS0`: commands are announced from a DEBUG trap, and a command the trap missed (a lone subshell) is announced after the fact with `133;C;late`, its output placed under the command line.
- The path used to find `claude` and project tools is read once from a login shell. Why: an app started from Finder gets a bare path.
- Hooks call `/usr/bin/curl` on macOS. Why: it is always there, whatever the user installed.
- Closing a terminal on macOS sends SIGHUP to the process group its shell leads, then SIGKILL to what is left of that group after half a second. Why: a child started by the shell would otherwise outlive it. Jobs the shell put in groups of their own get the hang-up the shell and the terminal send them, as in Terminal.app.
- The window uses the system's traffic lights (`hiddenInset`) with 78 px kept free for them; shortcuts use Cmd and are worded in `locales/*/macos.json`.
- Clearing a terminal (Cmd+K) forgets the finished blocks in the host and keeps the running one.
- The macOS command pack is separate, hidden on Windows and over SSH. Error explanations carry optional macOS wording; the Windows wording is unchanged.
- Packages are signed ad hoc and not notarised: there is no Apple developer account. macOS asks the user to allow the app once (`docs/macos-beta.md`).
- Both packages (Apple Silicon and Intel) are built on GitHub's Intel runner. Why: Apple Silicon runners were not always available; either one builds both.
- The macOS code is checked only on GitHub's runners, by a short smoke set on the packaged app for each processor. Why: no Mac is at hand; the full Windows suites still run for Windows.

- The background folder index on macOS leaves Desktop, Documents, Downloads and Library alone. Why: each would raise a privacy question before the user did anything; folders he goes to are still recorded.
- The login shell's PATH is asked for in the background; only what starts a program waits for it, and the usual install folders are added even without an answer.
- Cmd+K does nothing while a full-screen program or Claude Code owns the terminal.
- Cmd+Up and Cmd+Down belong to a text field that holds text; they move between blocks otherwise.
- A Claude session's own terminal takes Cmd+C, Cmd+V and Cmd+F on a Mac.
- zsh writes its marks to the terminal device, not to standard output. Why: powerlevel10k's instant prompt reports output during startup.
- The version of this beta is 1.1.0-beta.1.
