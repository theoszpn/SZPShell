# See .zshenv here.

# macOS's /etc/zshrc has just put the history file next to ZDOTDIR, which is still ours.
[[ ${HISTFILE-} == $__szp_dir/.zsh_history ]] && HISTFILE=${__szp_user:-$HOME}/.zsh_history
# For good: .zlogin, nested shells and tools that write beside ZDOTDIR see the user's own.
if [[ -n $__szp_user ]]; then export ZDOTDIR=$__szp_user; else unset ZDOTDIR; fi
[[ -r ${ZDOTDIR:-$HOME}/.zshrc ]] && source ${ZDOTDIR:-$HOME}/.zshrc

[[ -n $__szp_nonce && -r $__szp_dir/../szp.zsh ]] && source $__szp_dir/../szp.zsh
unset __szp_dir __szp_user __szp_no_history
