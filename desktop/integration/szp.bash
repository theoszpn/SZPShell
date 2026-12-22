# SZPShell shell integration for bash (Git Bash and WSL), used as --init-file.
# It first loads what a login shell would load, so the user's own setup is kept,
# then adds prompt markers. No file is written anywhere.

if [ -z "$__szp_nonce" ]; then

if [ -z "$SZP_NO_PROFILE" ]; then
  [ -r /etc/profile ] && . /etc/profile
  __szp_found=
  for __szp_f in ~/.bash_profile ~/.bash_login ~/.profile; do
    if [ -r "$__szp_f" ]; then . "$__szp_f"; __szp_found=1; break; fi
  done
  [ -z "$__szp_found" ] && [ -r ~/.bashrc ] && . ~/.bashrc
  unset __szp_f __szp_found
fi

# Set by SZPShell's own tests: nothing they run may reach the user's history file.
[ -n "$SZP_NO_HISTORY" ] && unset HISTFILE
__szp_nonce=$SZP_NONCE
# Settings file that connects a `claude` typed here to SZPShell, read once.
__szp_claude=$SZP_CLAUDE_SETTINGS
# Programs started from this shell must not learn the nonce.
unset SZP_NONCE SZP_INTEGRATION SZP_NO_PROFILE SZP_NO_HISTORY SZP_CLAUDE_SETTINGS
__szp_ran=
__szp_first=1
# Must be set and non-empty: bash skips the offset of an unset variable, and with it the flag.
__szp_dummy=x

# `claude` typed by hand: the same program with every argument unchanged, plus SZPShell's settings
# for that run. Only when Claude Code is installed and the user has no function or alias of his own.
if [ -n "$__szp_claude" ] && [ "$(type -t claude)" = file ]; then
  claude() {
    local a
    case "$1" in
      update|doctor|mcp|agents|config|install|plugin|auth|setup-token) command claude "$@"; return ;;
    esac
    for a in "$@"; do
      case "$a" in
        --settings|--settings=*|--version|-v|--help|-h|--print|-p) command claude "$@"; return ;;
      esac
    done
    command claude --settings "$__szp_claude" "$@"
  }
fi

__szp_precmd() {
  local ec=$?
  if [ -z "$__szp_first" ]; then
    if [ -n "$__szp_ran" ]; then
      printf '\e]133;D;%s;szp=%s\a' "$ec" "$__szp_nonce"
    else
      printf '\e]133;D;;szp=%s\a' "$__szp_nonce"
    fi
  fi
  __szp_first=
  __szp_ran=
  printf '\e]7717;%s;W;%s\a' "$__szp_nonce" "${PWD//[[:cntrl:]]/}"
  return $ec
}

__szp_preexec() {
  local c
  c=$(HISTTIMEFORMAT= builtin history 1)
  c=${c#*[0-9]  }
  c=${c//\\/\\\\}
  c=${c//$'\n'/\\n}
  c=${c//[[:cntrl:]]/}
  printf '\e]7717;%s;E;esc:%s\a\e]133;C;szp=%s\a' "$__szp_nonce" "$c" "$__szp_nonce"
}

# Some prompt tools rebuild PS1 at every prompt: wrap it again when our marks are gone.
__szp_wrap() {
  local ec=$?
  case "$PS1" in
    *"133;A;szp="*) ;;
    *) PS1="\[\e]133;A;szp=${__szp_nonce}\a\]${PS1}\[\e]133;B;szp=${__szp_nonce}\a\]" ;;
  esac
  return $ec
}

# The arithmetic part runs in this shell (not a subshell), so the flag is really set.
PS0='${__szp_dummy:$((__szp_ran=1,0)):0}$(__szp_preexec)'"$PS0"
PROMPT_COMMAND="__szp_precmd${PROMPT_COMMAND:+; $PROMPT_COMMAND}; __szp_wrap"

fi
