# SZPShell shell integration for bash (Git Bash, WSL and macOS), used as --init-file.
# macOS ships bash 3.2: nothing newer than that may run outside a version check.
# It first loads what a login shell would load, so the user's own setup is kept,
# then adds prompt markers. No file is written anywhere.

# Every expansion that may be unset says so: the user's files may turn `set -u` on.
if [ -z "${__szp_nonce-}" ]; then

# Git Bash reads /etc/bash.bashrc by itself before this file, and /etc/profile loads it again: a
# login shell loads it once. SZPShell sets that file's own guard to skip the first pass; it is
# lifted here, so that the profile loads it as usual.
[ -n "${SZP_SYSRC_SKIPPED-}" ] && unset CYG_SYS_BASHRC SZP_SYSRC_SKIPPED

if [ -z "${SZP_NO_PROFILE-}" ]; then
  [ -r /etc/profile ] && . /etc/profile
  __szp_found=
  for __szp_f in ~/.bash_profile ~/.bash_login ~/.profile; do
    if [ -r "$__szp_f" ]; then . "$__szp_f"; __szp_found=1; break; fi
  done
  [ -z "$__szp_found" ] && [ -r ~/.bashrc ] && . ~/.bashrc
  unset __szp_f __szp_found
fi

# Set by SZPShell's own tests: nothing they run may reach the user's history file.
[ -n "${SZP_NO_HISTORY-}" ] && unset HISTFILE
__szp_nonce=$SZP_NONCE
# Settings file that connects a `claude` typed here to SZPShell, read once.
__szp_claude=${SZP_CLAUDE_SETTINGS-}
# Programs started from this shell must not learn the nonce.
unset SZP_NONCE SZP_INTEGRATION SZP_NO_PROFILE SZP_NO_HISTORY SZP_CLAUDE_SETTINGS
__szp_ran=
__szp_first=1
__szp_last=
# Must be set and non-empty: bash skips the offset of an unset variable, and with it the flag.
__szp_dummy=x

# `claude` typed by hand: the same program with every argument unchanged, plus SZPShell's settings
# for that run. Only when Claude Code is installed and the user has no function or alias of his own.
# Asked without a fork: in MSYS each one costs tens of milliseconds.
if [ -n "$__szp_claude" ] && ! declare -F claude >/dev/null && ! alias claude >/dev/null 2>&1 && command -v claude >/dev/null; then
  claude() {
    local a
    case "${1-}" in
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

# bash below 4.4 (macOS's 3.2) has no PS0: the DEBUG trap stands in for it, armed at each prompt
# and fired by the first command that runs.
__szp_old=0
((BASH_VERSINFO[0] < 4 || (BASH_VERSINFO[0] == 4 && BASH_VERSINFO[1] < 4))) && __szp_old=1
__szp_armed=

# The number of the last line in the history.
__szp_number() {
  local c n
  c=$(HISTTIMEFORMAT= builtin history 1)
  n=${c#"${c%%[0-9]*}"}
  printf '%s' "${n%%[!0-9]*}"
}

# True when the last line in the history holds only a comment, or nothing.
__szp_comment() {
  local line
  line=$(HISTTIMEFORMAT= builtin history 1)
  # The number, and the mark of an edited line, come before the text.
  line=${line#"${line%%[!0-9 ]*}"}
  line=${line#\*}
  line=${line#"${line%%[![:space:]]*}"}
  case $line in '' | '#'*) return 0 ;; esac
  return 1
}

__szp_debug() {
  [ -n "$__szp_armed" ] || return 0
  # Completion runs commands of its own.
  [ -z "${COMP_LINE-}" ] || return 0
  # An empty line: the first command seen is the prompt's own.
  case $BASH_COMMAND in __szp_*) return 0 ;; esac
  __szp_armed=
  __szp_ran=1
  __szp_preexec
}

__szp_precmd() {
  local ec=$? seen
  if ((__szp_old)); then
    seen=$(__szp_number)
    # A line the DEBUG trap did not see (a lone subshell, for one) still has an exit code: the
    # history says that one was entered.
    # Its marks come after its output, and say so.
    # A comment is in the history too, but ran nothing: it has no result of its own.
    if [ -n "$__szp_armed" ] && [ -n "$seen" ] && ((10#$seen > 10#${__szp_last:-0})) && ! __szp_comment; then
      __szp_ran=1
      __szp_preexec 'late;'
    fi
    __szp_armed=
    __szp_last=$seen
  fi
  if [ -z "$__szp_first" ]; then
    if [ -n "$__szp_ran" ]; then
      printf '\e]133;D;%s;szp=%s\a' "$ec" "$__szp_nonce"
    else
      printf '\e]133;D;;szp=%s\a' "$__szp_nonce"
    fi
  fi
  __szp_first=
  __szp_ran=
  # The number of the last command in the history, before the next one is typed. `@P` (bash 4.4) reads it without a fork.
  if ((BASH_VERSINFO[0] > 4 || (BASH_VERSINFO[0] == 4 && BASH_VERSINFO[1] >= 4))); then
    local last='\!'
    __szp_last=${last@P}
  fi
  printf '\e]7717;%s;W;%s\a' "$__szp_nonce" "${PWD//[[:cntrl:]]/}"
  return $ec
}

# $1: "late;" when the command has already run (bash 3.2 only).
__szp_preexec() {
  local c n
  c=$(HISTTIMEFORMAT= builtin history 1)
  # A command left out of the history (HISTCONTROL, HISTIGNORE) would be given the previous one's
  # text. The number did not move then: no text is sent.
  n=${c#"${c%%[0-9]*}"}
  n=${n%%[!0-9]*}
  if [ -n "$__szp_last" ] && { [ -z "$n" ] || [ "$n" -le "$__szp_last" ]; }; then
    printf '\e]133;C;%sszp=%s\a' "${1-}" "$__szp_nonce"
    return
  fi
  c=${c#*[0-9]  }
  c=${c//\\/\\\\}
  c=${c//$'\n'/\\n}
  c=${c//[[:cntrl:]]/}
  printf '\e]7717;%s;E;esc:%s\a\e]133;C;%sszp=%s\a' "$__szp_nonce" "$c" "${1-}" "$__szp_nonce"
}

# Some prompt tools rebuild PS1 at every prompt: wrap it again when our marks are gone.
__szp_wrap() {
  local ec=$?
  case "$PS1" in
    *"133;A;szp="*) ;;
    *) PS1="\[\e]133;A;szp=${__szp_nonce}\a\]${PS1}\[\e]133;B;szp=${__szp_nonce}\a\]" ;;
  esac
  # Last thing before the line is read: the next command is the user's.
  ((__szp_old)) && __szp_armed=1
  return $ec
}

# The arithmetic part runs in this shell (not a subshell), so the flag is really set.
if ((__szp_old)); then
  # A DEBUG trap of the user's own keeps running.
  __szp_theirs=$(trap -p DEBUG)
  if [ -n "$__szp_theirs" ]; then
    eval "__szp_parts=($__szp_theirs)"
    trap "__szp_debug; ${__szp_parts[2]}" DEBUG
    unset __szp_parts
  else
    trap '__szp_debug' DEBUG
  fi
  unset __szp_theirs
else
  PS0='${__szp_dummy:$((__szp_ran=1,0)):0}$(__szp_preexec)'"${PS0-}"
fi
# From bash 5.1 each element of an array runs, and each sees the command's own $?. The user's part
# is element 0, the one that `PROMPT_COMMAND=...` typed later replaces: ours then stay.
if ((BASH_VERSINFO[0] > 5 || (BASH_VERSINFO[0] == 5 && BASH_VERSINFO[1] >= 1))); then
  __szp_own=("${PROMPT_COMMAND[@]}")
  PROMPT_COMMAND=("${__szp_own[0]-}" __szp_precmd "${__szp_own[@]:1}" __szp_wrap)
  unset __szp_own
else
  # Joined by newlines: the user's part may end in ";", and "; ;" is a syntax error.
  __szp_nl=$'\n'
  PROMPT_COMMAND="__szp_precmd${PROMPT_COMMAND:+$__szp_nl$PROMPT_COMMAND}${__szp_nl}__szp_wrap"
  unset __szp_nl
fi

fi
