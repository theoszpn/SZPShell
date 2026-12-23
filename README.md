# SZPShell

**SZPShell is a Windows desktop app that makes terminals pleasant to use.** It runs the real PowerShell, cmd, Git Bash and WSL, shows several at once, and adds what they lack: a real text box, readable command blocks, folders you click instead of `cd`, saved commands, one-click project start, and a control room for Claude Code.

[Version française](README.fr.md) · [What changed](CHANGELOG.md)

![Four terminals with command blocks](docs/img/terminals-dark.png)

It belongs to the SZP suite with SZPMath and SZPFlow. No account, no AI key, no telemetry: nothing leaves the computer, apart from what your own commands do.

| Claude Code, dashboard | Claude Code, a night on the timeline | Projects |
|---|---|---|
| ![Dashboard](docs/img/claude-dashboard-light.png) | ![Timeline](docs/img/claude-timeline-dark.png) | ![Projects](docs/img/projects-light.png) |

The screenshots show simulated terminals and sessions with invented names.

## Install (Windows 10 or 11, 64-bit)

1. Run `SZPShell-1.0.0-windows-x64.exe`. It installs for the current user only and needs no administrator rights.
2. The app is **not signed**, so Windows shows "Windows protected your PC". Choose **More info**, then **Run anyway**.
3. Optional: [Git for Windows](https://git-scm.com/) (Git Bash, and quieter Claude Code hooks), WSL, VS Code, [Claude Code](https://code.claude.com/).

SZPShell never changes the PowerShell execution policy, your profile, the registry or Claude Code's own settings.

## What it does

- **Terminals.** PowerShell, cmd, Git Bash, each WSL distribution, side by side in splits and named workspaces. The app opens empty; **Resume where I left off** restores the layout in fresh terminals and never runs an old command again.
- **A real input box.** Mouse selection, several lines (`Shift+Enter`), undo, history (`↑`, `Ctrl+R`), suggestions for files, branches, npm scripts and saved commands. What runs is exactly what is displayed. While a program runs, keys go straight to it. Full-screen programs (Claude Code, `vim`, `less`) get the whole pane.
- **Blocks.** Each command with its output has a status mark, its duration and its exit code, and can be copied, folded, run again or saved. A failed command gets one quiet line explaining what happened and the likely fix, which is inserted, never run.
- **Plain mode.** One button or `Ctrl+Shift+M` gives a classic terminal.
- **Clickable output.** Links, files with line numbers and folders open a small menu (open, open in VS Code at that line, show in folder, copy path, go there).
- **Folders.** `Ctrl+Shift+O` finds a folder from part of its name, tolerant of accents and of one typing error.
- **Commands.** Eight packs for beginners (Git, Python, Claude Code, Raspberry Pi, ESP32 and Arduino, npm and Node, Windows fixes, files and folders), each command explained, with the right syntax per shell and a link to its documentation. Recipes run several commands in order and stop at the first failure.
- **Danger warnings.** Recursive or forced deletion, disk tools, `git reset --hard`, forced pushes, registry deletions and downloaded scripts piped to a shell show what they would affect and need a second confirmation. Milder cases (overwriting a file with `>`, shutting down, adding a registry value) get one quiet warning line.
- **Projects.** SZPShell reads `package.json`, Python files, `docker-compose.yml`, `Makefile`, PlatformIO and more, proposes Start, Test, Build, and says why. Nothing runs before a click, and the first click on a detected command shows it for confirmation.
- **Claude Code control room.** Sessions shows one session large or up to four side by side, each with its details and a shell beside it; Dashboard shows the cards, and Timeline a whole night with its subagents. One vocabulary of states: Needs you, Working, Waiting for limit, Done, Error, Ended. A permission can be answered from its card (**Allow once** or **Deny**) or in the terminal; nothing is ever approved by default, by time-out or by a closed window. Night mode checks the computer before a long run and writes a morning summary made only of recorded facts.
- **Raspberry Pi and boards.** Saved SSH machines (Windows' own `ssh.exe`; no password or key is stored), and a serial monitor for ESP32 and Arduino that can release the port for an upload.
- French and English, light and dark themes, a command palette (`Ctrl+Shift+P`), and shortcuts that never use `Ctrl+Alt` (AltGr on an AZERTY keyboard).

## Privacy

- Everything stays on the computer. The window cancels every network request it could make itself.
- **Terminal output is never saved to disk.** Command history is kept locally, and lines that look like they contain a secret are not saved.
- Claude Code is observed through a settings file generated for each session (`--settings`), with hooks that talk to SZPShell on `127.0.0.1` only. SZPShell stores little: tool names, file paths, the first line of commands, times and results; never file contents or full tool output. Events are kept 90 days (adjustable) and can be deleted in Settings.
- SZPShell never modifies `~/.claude/settings.json`, `~/.claude.json` or a project's `.claude/` folder.

## Limits

- Windows only. No auto-update, no plug-ins, no AI features of its own.
- cmd reports no exit codes: its blocks are grey, never falsely green, and its box is single-line.
- Subagent tokens and model show "Not available": Claude Code's supported sources do not give them.
- A question asked by Claude Code is shown on its card but answered in the terminal.
- Sessions started outside SZPShell appear with less information.
- Git Bash under Windows can lose the first key typed into a running program just after a window resize; at an untouched prompt SZPShell compensates.
- SSH and serial were tested with a stand-in `ssh` program and a simulated port, not on real boards.
- PowerShell 7 uses the same integration as Windows PowerShell 5.1 but was not installed on the build machine.

## Development

```
npm install
node node_modules/electron/install.js   # once, for `npm run start -w desktop`
npm run dev          # the interface in a browser, with simulated terminals and Claude
npm run verify       # typecheck, lint, unit tests, build, browser tests
npm run verify:all   # verify, then package, packaged-app tests and installer
```

Other commands: `build`, `typecheck`, `lint`, `unit`, `e2e:web`, `pack`, `e2e:desktop`, `dist`, `icon`, and `e2e:claude` (real Claude Code, run by hand). The specification is `SPEC.md`; what was proven before building is in `docs/PROOFS.md`; decisions are in `docs/DECISIONS.md`.

## Licence

MIT, © 2026 SZP. See `LICENSE`.
