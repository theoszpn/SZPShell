# See .zshenv here.
if [[ -n $__szp_user ]]; then export ZDOTDIR=$__szp_user; else unset ZDOTDIR; fi
[[ -r ${ZDOTDIR:-$HOME}/.zprofile ]] && source ${ZDOTDIR:-$HOME}/.zprofile
__szp_user=${ZDOTDIR-}
export ZDOTDIR=$__szp_dir
