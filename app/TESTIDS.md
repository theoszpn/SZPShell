# Test ids and helpers

Open the browser build with `?test` to get `window.__szpTest` (in Electron: `SZPSHELL_TEST=1`).

## `window.__szpTest` (read only)

| Function | Returns |
|---|---|
| `terminalText(id)` | the whole buffer as text, wrapped lines joined |
| `terminalIds()` | ids of the running terminals |
| `activeTerminalId()` | terminal of the active pane, or null |
| `blocks(id)` | the live blocks of the window: command, state, exit code and buffer lines |
| `boxText(id)` | the text in the input box |
| `foldedBlocks(id)` | ids of the folded blocks |
| `claudeSessions()` | copy of the Claude Code sessions (core `ClaudeSession`) |
| `claudeView()` | `{ loaded, installed, mode, selected, slots, dialog, limits, drafts, strip, details, autoHide, beside }`; `mode` is `sessions`, `dashboard` or `timeline`; `beside` maps a session id to `{ terminalId, ratio }` |
| `notifications()` | every notification raised: `{ title, body, target }` |
| `quickTerminal()` | does what the global shortcut does |
| `projects()` | `{ list, runs }` |
| `state()` | copy of `{ view, panel, workspaces, activeId, saved, terminalOf, terminals, settings }` |

The terminal is painted on a canvas: assert on its text with `terminalText`, never on the DOM.

## `data-testid`

| Id | What |
|---|---|
| `title-strip` | the strip that is also the title bar |
| `new-terminal`, `new-menu` | + and its arrow |
| `new-menu-list` | the open menu |
| `new-profile-<profileId>` | one shell in the menu (`new-profile-cmd`, `new-profile-wsl:Ubuntu`) |
| `new-in-folder`, `new-claude`, `new-workspace`, `open-saved` | other menu rows (`new-claude` only when Claude Code is found) |
| `strip-resume` | Resume in the strip |
| `strip-commands`, `strip-folders` | open and close the side panels (`aria-pressed`) |
| `commands-hint` | one-time hint under Commands, Terminals page only; gone for good after its X or a click on Commands (`localStorage` `szpshell.commands-hint`) |
| `workspace-tab`, `workspace-options`, `workspace-name` | tab, its arrow, the rename field |
| `workspace-rename`, `workspace-save`, `workspace-close` | tab menu |
| `rail`, `rail-terminals`, `rail-claude`, `rail-projects`, `rail-help`, `rail-settings` | sidebar |
| `panel-commands`, `panel-folders`, `panel-close` | side panels, at the right of the window |
| `view-claude`, `view-projects`, `view-settings`, `view-help` | full views |
| `start-screen`, `start-new`, `start-resume`, `resume-summary` | start screen |
| `split-area`, `separator`, `drop-preview` | layout |
| `pane` | a pane; also `data-pane-id`, `data-terminal-id`, `data-active`, `data-term` |
| `pane-header`, `pane-path`, `subfolders`, `subfolder-menu`, `pane-state` (`data-state`) | header |
| `split-right`, `split-down`, `maximize`, `toggle-mode`, `pane-more`, `close-pane` | header actions, visible on hover or focus |
| `find-open`, `move-new`, `find-field` | "more" menu and find bar |
| `terminal-screen` | where xterm is mounted |
| `input-slot`, `input-box`, `run`, `running-line`, `stop` | input box and running line |
| `resume-offer`, `insert-last` | last command after Resume |
| `claude-restore`, `claude-continue` | a Claude Code pane without its program: nothing starts until the click |
| `bridge-error` | desktop build without its bridge |
| `dialog-cancel`, `dialog-confirm` | the question on screen (`role="alertdialog"`) |
| `shortcut-<id>` | chord button in Settings (ids in `src/shortcuts.ts`) |

| `box-colours` | the syntax colour layer under the box |
| `history-search` | the Ctrl+R list |
| `caution`, `plain-warning` | the quiet danger lines (box, plain mode) |
| `danger-dialog` | inside the confirmation; `dialog-cancel` and `dialog-confirm` are its buttons |
| `block-mark` (`data-state`) | status mark in the gutter |
| `sticky-command`, `block-selected` | command kept at the top; the block chosen with the keyboard |
| `block-toolbar`, `block-copy-command`, `block-copy-output`, `block-again`, `block-fold`, `block-output`, `block-links`, `block-save`, `block-links-list` | actions of a block (hover, or Ctrl+Shift+U) |
| `error-note` (`data-rule`), `error-card`, `insert-fix` | explanation of a failure |
| `link-menu`, `link-open`, `link-editor`, `link-folder`, `link-copy`, `link-go` | menu of a clicked link |
| `output-sheet` | a block's output in the side view |

Shortcuts for blocks: `Ctrl+Shift+ArrowUp`/`ArrowDown` choose, `Ctrl+Shift+U` reaches the actions.

## Claude Code view

| Id | What |
|---|---|
| `claude-head` (`data-hidden`) | the bar of the view; hidden (slid away) on Sessions while auto-hide is on. `title-strip` carries `data-hidden` too |
| `claude-mode-sessions`, `-dashboard`, `-timeline` | segments of the view switch |
| `toggle-session-strip`, `toggle-session-details`, `toggle-autohide` | in the bar, Sessions view only (`aria-pressed`); the first is disabled with one session |
| `claude-limits`, `claude-attention`, `rail-asking` | plan limits; "N need you" in the bar and on the rail |
| `new-session-button`, `open-past`, `open-library`, `open-night` | bar actions |
| `claude-empty`, `claude-missing` | no session; Claude Code not installed |
| `claude-sessions`, `session-cells` (`data-count`), `session-cell` (`data-session`, `aria-current` on the chosen), `cell-header` | the Sessions view, 1 to 4 cells |
| `session-terminal-beside` | in the chosen cell's header, when the session has a terminal and no shell beside it |
| `cell-unpin` | in a cell's header, with two cells or more |
| `beside-running` | on a strip card: a command runs in the shell beside a session that is not on screen |
| `bridge-off` | the warning above the view while the Claude Code bridge is off |
| `session-strip`, `mini-card` (`data-session`, `aria-current`) | every session, those that need you first; a click shows it in the chosen cell |
| `mini-pin` (`data-session`) | beside a card: shows the session in a new cell, or takes it off; disabled when four are shown; absent for the only cell |
| `companion-pane` (`data-terminal-id`, `data-pane-id="beside:<session>"`), `companion-header`, `close-companion` | the shell beside a session; inside it the usual `terminal-screen`, `input-box`, `toggle-mode`. It is not a `pane` |
| `session-details`, `details-now`, `details-subagents`, `details-progress`, `details-model`, `details-files`, `subagent` | details panel (and the Details sheet) |
| `claude-dashboard`, `session-card` (`data-session`, `data-tone`, `aria-current`), `card-open`, `open-details` | dashboard; `card-open` covers the card and opens Sessions |
| `claude-timeline`, `timeline-agent` (`data-lane`), `timeline-mark` (`data-kind`), `filter-<kind>`, `zoom-in`, `zoom-out`, `timeline-detail`, `timeline-range`, `range-from`, `range-to`, `range-summary` | timeline |
| `request` (`data-kind`), `request-detail`, `allow`, `deny`, `deny-message`, `open-terminal` | what a session asks |
| `open-composer`, `stop-session`, `open-summary`, `rename-session`, `end-session` | session actions |
| `new-session`, `first-prompt`, `session-name`, `command-line`, `start-session`, `night-checks`, `check-<id>` | New session and night checklist |
| `past-sessions`, `past-search`, `past-item`, `resume-session`, `fork-session` | find and resume |
| `prompt-library`, `prompt-item`, `new-prompt`, `prompt-title`, `prompt-text`, `save-prompt`, `use-prompt`, `send-prompt` | prompt library |
| `composer`, `composer-text`, `composer-send` | composer (send disabled unless the session is done and asks nothing) |
| `resume-of` | in New session, the past session being resumed or copied |
| `night-summary`, `copy-markdown`, `open-report` | morning summary |
| `delete-claude-events`, `help-claude-states`, `quit-night` | Settings, Help, second question on quit |

Shortcuts on Sessions: `Ctrl+Shift+S` cards, `Ctrl+Shift+G` details. The top comes back when the pointer
reaches the top edge (a 4 px band) or keyboard focus is in it, and leaves 600 ms after the pointer does.

Changed with the Sessions view (for whoever updates the specs):
- Removed: `rail-commands`, `rail-folders`, `claude-mode-grid`, `claude-mode-focus`, `claude-grid`, `grid-line`,
  `claude-focus`, `card-terminal`.
- Renamed: `grid-cell` to `session-cell`.
- New: `strip-commands`, `strip-folders`, `commands-hint`, `claude-head`, `claude-mode-sessions`,
  `claude-sessions`, `session-cells`, `cell-header`, `cell-unpin`, `session-strip`, `mini-pin`,
  `session-terminal-beside`, `companion-pane`, `companion-header`, `close-companion`, `toggle-session-strip`,
  `toggle-session-details`, `toggle-autohide`, `card-open`.
- `mini-card` now lists every session, the chosen one included.
- Auto-hide is on by default: to use `claude-mode-*` or the bar's buttons on Sessions, hover the top edge
  first, or turn it off with `toggle-autohide`.
- `claude-attention` and a session started from the app open the Sessions view (was Focus or Grid).
- The New session dialog and the other Claude dialogs open over any page (`new-claude` no longer leaves
  Terminals).

## Folders, Commands, suggestions, palette

| Id | What |
|---|---|
| `folder-search`, `folder-results`, `folder-item`, `folder-pin` | Folders panel |
| `tree-toggle`, `file-tree`, `new-folder` | files of the active terminal's folder |
| `command-search`, `pack-<id>`, `command-item`, `command-detail`, `command-insert`, `command-run`, `command-pin`, `command-edit`, `command-delete`, `new-command` | Commands panel |
| `command-editor`, `command-title`, `command-text`, `command-save` | writing a command |
| `recipe-item`, `recipe-dialog`, `recipe-part`, `recipe-steps`, `recipe-start`, `recipe-bar` (`data-phase`), `recipe-continue`, `recipe-stop` | recipes |
| `suggest-list`, `suggest-item` | list above the box |
| `palette`, `palette-input`, `palette-item` (`data-group`) | Ctrl+Shift+P |

## Projects

| Id | What |
|---|---|
| `discover-projects`, `discover-list`, `add-project` | adding |
| `project-card` (`data-project`), `project-start`, `project-actions`, `project-action-list`, `project-action`, `project-why`, `no-action` | a project |
| `project-terminal`, `project-claude`, `project-folder`, `project-more`, `project-edit`, `project-new-group`, `project-group`, `project-refresh`, `project-remove` | shortcuts and menu |
| `edit-project`, `edit-action`, `action-label`, `action-command`, `add-action`, `project-save` | editing |
| `group-dialog`, `group-name`, `group-action`, `group-save` | groups |
| `confirm-command`, `confirm-run`, `confirm-cancel` | first run of a detected command |
| `run-line` (`data-action`, `data-state`), `open-browser`, `run-terminal`, `run-stop`, `run-restart`, `end-tree`, `busy-port`, `other-port`, `end-port-user` | a started action |

## Machines, boards, quick terminal, help

| Id | What |
|---|---|
| `new-ssh`, `new-serial` | rows of the + menu |
| `ssh-dialog`, `ssh-item`, `ssh-add`, `ssh-connect`, `ssh-guide`, `ssh-form`, `ssh-name`, `ssh-host`, `ssh-user`, `ssh-port`, `ssh-save`, `connection-help` | SSH |
| `serial-dialog`, `serial-port`, `serial-connect`, `serial-bar`, `serial-status` (`data-state`), `serial-line`, `serial-send`, `serial-stamps`, `serial-clear`, `serial-save`, `serial-release` | serial |
| `quick-terminal`, `quick-hide`, `quick-end`, `quick-chord`, `add-root` | quick terminal and Settings |
| `start-tour` | opens the tour: start screen (until seen once) and Help |
| `tour` (`data-step`: `box`, `blocks`, `commands`, `folders`, `projects`, `claude`, `workspaces`), `tour-next`, `tour-back`, `tour-close` | seven steps; `tour-next` on the last one ends it. It shows the Terminals page while open, then goes back |
| `tour-spotlight` | the lit control; absent when the step's element is not on screen (centred card) |
| `settings-tour`, `welcome-again` | Settings: play the tour, show the welcome again |
| `toggle-notifications` | in the pane's "more" menu |
| `remove-session` | ended Claude Code session |

## Welcome (first start)

Shown over the whole window while `settings.welcomeSeen` is false; the window behind is `inert` and app
shortcuts do nothing. **Fresh settings show it**: a spec that does not test it must seed
`welcomeSeen: true` (web: in `szpshell.settings` before load; desktop: with `saveSettings` before the reload).

| Id | What |
|---|---|
| `welcome` | the screen |
| `welcome-step-language`, `-theme`, `-terminal`, `-claude` | the current step (`claude` only when Claude Code is found) |
| `welcome-next`, `welcome-back`, `welcome-skip`, `welcome-finish` | actions; `welcome-finish` replaces `welcome-next` on the last step and opens the tour. Enter goes on, Esc skips |
| `welcome-language-en`, `-fr`; `welcome-theme-system`, `-light`, `-dark`; `welcome-profile-<id>` | radio tiles |
| `welcome-follows`, `welcome-bridge`, `welcome-notifications` | rows with a switch |
| `welcome-sample` | the sample terminal line |

## Simulated computer for these (browser only)

SSH hosts fail by name: `absent.local` (not found), `refuse.local` (refused), `cle.local` (changed key); any other
connects to a fake Raspberry Pi. `COM7` prints readings every second. A second `npm run dev` finds port 5190 busy.
"Find projects" offers `meteo` (Vite), `carnet` (Flask, `.venv`) and `jardin-connecte\firmware` (PlatformIO);
`C:\Projets\brouillon` has nothing to start. `localStorage` keys: `szpshell.ssh`, `.projects`, `.folders`, `.commands`.

## Simulated Claude Code (browser only)

`?claude=<name>`. Played by "New session": `simple`, `subagents`, `permission`, `question`, `plan`, `limit`,
`error`, `compaction`. Already there at start: `four`, `night`, `limited`, `starting` (no hook yet), `mcp`
(an unknown tool asking, long JSON). `unread`: no night check can be read. Other states: `missing` (not
installed), `empty` (no past session). Without the parameter a new session waits for a prompt, or plays
`simple` with the one given. The simulated terminal answers `1`/Enter and `3`/Esc.

## Simulated shell (browser only)

`echo`, `cd`, `dir`, `ls`, `pwd`, `clear`, `help`, `fail` (exit 1), `sleep N`, `big N`, `ask` (waits for one key),
`full` (alternate screen until `q`), `colors`, `exit`, and recordings for `git status`, `git diff`, `npm test`,
`npm run dev` (runs until Ctrl+C), `npm run build` (errors with paths), `python app.py`, `claude`, and `fail notfound|scripts|port|module|git|ssh`
(realistic errors). The `cmd` profile reports no exit code: its blocks are `unknown`. Folders live under `C:\Projets` (`meteo`, `carnet`,
`jardin-connecte`); the user is `sam` on `atelier`. State is kept in `localStorage` (`szpshell.*`); terminals do not
survive a reload.
