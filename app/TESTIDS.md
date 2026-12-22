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
| `claudeView()` | `{ loaded, installed, mode, selected, slots, dialog, limits, drafts }` |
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
| `workspace-tab`, `workspace-options`, `workspace-name` | tab, its arrow, the rename field |
| `workspace-rename`, `workspace-save`, `workspace-close` | tab menu |
| `rail`, `rail-terminals`, `rail-claude`, `rail-projects`, `rail-commands`, `rail-folders`, `rail-help`, `rail-settings` | sidebar |
| `panel-commands`, `panel-folders`, `panel-close` | side panels |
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
| `claude-mode-grid`, `-focus`, `-dashboard`, `-timeline` | segments of the view switch |
| `claude-limits`, `claude-attention`, `rail-asking` | plan limits; "N need you" in the bar and on the rail |
| `new-session-button`, `open-past`, `open-library`, `open-night` | bar actions |
| `claude-empty`, `claude-missing` | no session; Claude Code not installed |
| `claude-grid`, `grid-cell`, `grid-line`, `mini-card` (`data-session`) | grid and side cards |
| `claude-focus`, `session-details`, `details-now`, `details-subagents`, `details-progress`, `details-model`, `details-files`, `subagent` | focus and details |
| `claude-dashboard`, `session-card`, `card-terminal`, `open-details` | dashboard |
| `claude-timeline`, `timeline-agent` (`data-lane`), `timeline-mark` (`data-kind`), `filter-<kind>`, `zoom-in`, `zoom-out`, `timeline-detail`, `timeline-range`, `range-from`, `range-to`, `range-summary` | timeline |
| `request` (`data-kind`), `request-detail`, `allow`, `deny`, `deny-message`, `open-terminal` | what a session asks |
| `open-composer`, `stop-session`, `open-summary`, `rename-session`, `end-session` | session actions |
| `new-session`, `first-prompt`, `session-name`, `command-line`, `start-session`, `night-checks`, `check-<id>` | New session and night checklist |
| `past-sessions`, `past-search`, `past-item`, `resume-session`, `fork-session` | find and resume |
| `prompt-library`, `prompt-item`, `new-prompt`, `prompt-title`, `prompt-text`, `save-prompt`, `use-prompt`, `send-prompt` | prompt library |
| `composer`, `composer-text`, `composer-send` | composer |
| `night-summary`, `copy-markdown`, `open-report` | morning summary |
| `delete-claude-events`, `help-claude-states`, `quit-night` | Settings, Help, second question on quit |

## Simulated Claude Code (browser only)

`?claude=<name>`. Played by "New session": `simple`, `subagents`, `permission`, `question`, `plan`, `limit`,
`error`, `compaction`. Already there at start: `four`, `night`, `limited`. Other states: `missing` (not
installed), `empty` (no past session). Without the parameter a new session waits for a prompt, or plays
`simple` with the one given. The simulated terminal answers `1`/Enter and `3`/Esc.

## Simulated shell (browser only)

`echo`, `cd`, `dir`, `ls`, `pwd`, `clear`, `help`, `fail` (exit 1), `sleep N`, `big N`, `ask` (waits for one key),
`full` (alternate screen until `q`), `colors`, `exit`, and recordings for `git status`, `git diff`, `npm test`,
`npm run dev` (runs until Ctrl+C), `npm run build` (errors with paths), `python app.py`, `claude`, and `fail notfound|scripts|port|module|git|ssh`
(realistic errors). The `cmd` profile reports no exit code: its blocks are `unknown`. Folders live under `C:\Projets` (`meteo`, `carnet`,
`jardin-connecte`); the user is `sam` on `atelier`. State is kept in `localStorage` (`szpshell.*`); terminals do not
survive a reload.
