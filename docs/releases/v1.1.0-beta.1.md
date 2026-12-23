# SZPShell for macOS: beta

This is a first beta. It has been tested automatically on Apple's machines at GitHub, on Apple Silicon and Intel, but never by a person on a real Mac. You are the first. Thank you.

## Install
1. Pick the file for your Mac: `arm64` for Apple Silicon (M1 and later), `x64` for Intel. Apple menu, About This Mac, tells you which you have.
2. Open the `.dmg` and drag SZPShell to Applications.
3. Open SZPShell. macOS will refuse the first time, because the app is not signed with a paid Apple developer account.
4. Open System Settings, Privacy & Security, scroll down, and choose **Open Anyway** next to SZPShell. Confirm once. From then on it opens normally.

If "Open Anyway" does not appear, or macOS says the app is damaged, run this in Terminal and open the app again:

```
xattr -dr com.apple.quarantine /Applications/SZPShell.app
```

SZPShell writes only in its own folder (`~/Library/Application Support/SZPShell`). It does not change your shell files. To remove it, drag it to the Trash and delete that folder.

## Ten minutes to try
1. The welcome screen: language, theme, default terminal (zsh or bash), then the short tour.
2. Open a terminal. Type commands in the box at the bottom: `ls`, `cd` somewhere, a command that fails. Each command becomes a block with its result.
3. Check that your usual setup is there: your prompt, your aliases, `node`, `brew`, `git`.
4. Open a second terminal beside the first (Cmd+D), then a second workspace.
5. Commands (top right): search, run one, save one of yours. Folders: jump to a folder you use.
6. If you use Claude Code: open the Claude Code page, start a session in a project, and let it ask for a permission. Answer from the card. Open a terminal beside the session.
7. Projects: add a folder with a `package.json` and start one of its commands.
8. Resize the window, go full screen, close and reopen the app.

## Not in this beta
Serial ports, the global shortcut for a quick terminal, PowerShell on Mac, automatic updates.

## What to report
For anything odd, say what you did, what you expected and what you saw. A screenshot helps most. Useful facts: macOS version, Apple Silicon or Intel, zsh or bash, and whether you use oh-my-zsh, powerlevel10k, starship or nvm.

Things worth a look in particular:
- Does your prompt look right, and does the input box appear after each command?
- Is anything slow: opening a terminal, the first command?
- Do keyboard shortcuts clash with ones you use?
- Does Claude Code start, and do its cards follow what it is doing?
