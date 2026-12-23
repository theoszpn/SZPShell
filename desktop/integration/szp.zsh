# SZPShell shell integration for zsh, loaded after the user's own startup files (see zsh/.zshenv).
# It adds the same marks as szp.bash: nothing of the user's setup is replaced, and no file is written.

# Set by SZPShell's own tests: nothing they run may reach the user's history file.
[[ -n $__szp_no_history ]] && unset HISTFILE

__szp_ran=
__szp_first=1

# `claude` typed by hand: the same program with every argument unchanged, plus SZPShell's settings
# for that run. Only when Claude Code is installed and the user has no function or alias of his own.
if [[ -n $__szp_claude ]] && (( ! ${+functions[claude]} && ! ${+aliases[claude]} && ${+commands[claude]} )); then
  function claude {
    case ${1-} in
      update|doctor|mcp|agents|config|install|plugin|auth|setup-token) command claude "$@"; return ;;
    esac
    local a
    for a in "$@"; do
      case $a in
        --settings|--settings=*|--version|-v|--help|-h|--print|-p) command claude "$@"; return ;;
      esac
    done
    command claude --settings "$__szp_claude" "$@"
  }
fi

# Marks go to the terminal itself: during startup powerlevel10k's instant prompt takes standard
# output, and reports anything printed there.
function __szp_out {
  if [[ -n ${TTY-} && -w ${TTY-} ]]; then
    builtin printf "$@" >$TTY
  else
    builtin printf "$@"
  fi
}

function __szp_precmd {
  local ec=$?
  emulate -L zsh
  if [[ -z $__szp_first ]]; then
    if [[ -n $__szp_ran ]]; then
      __szp_out '\e]133;D;%s;szp=%s\a' $ec $__szp_nonce
    else
      __szp_out '\e]133;D;;szp=%s\a' $__szp_nonce
    fi
  fi
  __szp_first=
  __szp_ran=
  __szp_out '\e]7717;%s;W;%s\a' $__szp_nonce "${PWD//[[:cntrl:]]/}"
}

# $1 is the line as typed (empty when it is not kept in the history), $3 what is about to run.
function __szp_preexec {
  emulate -L zsh
  __szp_ran=1
  local c=${1:-${3-}} bs='\' nl=$'\n'
  c=${c//$bs/$bs$bs}
  c=${c//$nl/${bs}n}
  c=${c//[[:cntrl:]]/}
  __szp_out '\e]7717;%s;E;esc:%s\a\e]133;C;szp=%s\a' $__szp_nonce "$c" $__szp_nonce
}

# Last of the precmd hooks: a theme that rebuilds PROMPT at every prompt is wrapped again.
function __szp_wrap {
  if [[ $PROMPT != *'133;A;szp='* ]]; then
    PROMPT=$'%{\e]133;A;szp='$__szp_nonce$'\a%}'$PROMPT$'%{\e]133;B;szp='$__szp_nonce$'\a%}'
  fi
}

typeset -ga precmd_functions preexec_functions
precmd_functions=(__szp_precmd $precmd_functions __szp_wrap)
preexec_functions=($preexec_functions __szp_preexec)

# The box text arrives as a paste behind a sequence of its own, taken by zsh's own paste widget: what
# runs is what was shown, whatever the user's setup does to an ordinary paste (see core/shell/input).
if zle -la .bracketed-paste 2>/dev/null; then
  function __szp_box_paste { zle .bracketed-paste }
  zle -N __szp_box_paste
  for __szp_map in emacs viins vicmd; do
    bindkey -M $__szp_map '\e[299~' __szp_box_paste
  done
  unset __szp_map
  # Said at the first prompt, once: only now is the box text safe to send.
  function __szp_announce {
    __szp_out '\e]7717;%s;F;box\a' $__szp_nonce
    precmd_functions=(${precmd_functions:#__szp_announce})
  }
  precmd_functions+=(__szp_announce)
fi
