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
