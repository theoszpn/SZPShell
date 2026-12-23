# SZPShell starts zsh with ZDOTDIR on this folder. Each startup file here reads the user's own file
# of the same name, with ZDOTDIR as the user has it, then points ZDOTDIR back so that zsh finds the
# next one of ours. .zshrc is the last: it puts ZDOTDIR back for good, then adds the marks.
# The files are sourced at top level on purpose: inside a function, `typeset` would make locals.

__szp_nonce=${SZP_NONCE-}
__szp_claude=${SZP_CLAUDE_SETTINGS-}
__szp_no_history=${SZP_NO_HISTORY-}
__szp_dir=$ZDOTDIR
__szp_user=${SZP_USER_ZDOTDIR-}
# Programs started from this shell must not learn the nonce.
unset SZP_NONCE SZP_CLAUDE_SETTINGS SZP_NO_HISTORY SZP_USER_ZDOTDIR

if [[ -n $__szp_user ]]; then export ZDOTDIR=$__szp_user; else unset ZDOTDIR; fi
[[ -r ${ZDOTDIR:-$HOME}/.zshenv ]] && source ${ZDOTDIR:-$HOME}/.zshenv
# The user's own .zshenv may move ZDOTDIR.
__szp_user=${ZDOTDIR-}
export ZDOTDIR=$__szp_dir
