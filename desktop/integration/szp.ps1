# SZPShell shell integration for Windows PowerShell 5.1 and PowerShell 7.
# Loaded as text (never as a script file), so it works under the Restricted policy:
#   -NoExit -Command ". ([scriptblock]::Create([IO.File]::ReadAllText($env:SZP_INTEGRATION)))"
# It wraps the existing prompt (conda, posh-git and friends keep working) and never
# changes $? or $LASTEXITCODE as the user sees them.

if ($Global:__szp) { return }

$Global:__szp = @{
  Nonce = $env:SZP_NONCE
  Pipe  = $env:SZP_PIPE
  First = $true
  LastId = -1
  Orig  = $function:prompt
  ReadLine = $null
  Fetch = $null
  Err = $null
  Marked = $false
  Inside = $false
}
# Settings file that connects a `claude` typed here to SZPShell, read once.
$Global:__szp.Claude = $env:SZP_CLAUDE_SETTINGS
# Set by SZPShell's own tests: nothing they run may reach the user's history file.
if ($env:SZP_NO_HISTORY) { try { Set-PSReadLineOption -HistorySaveStyle SaveNothing } catch { } }
# Programs started from this shell must not learn the nonce: they could forge markers.
Remove-Item Env:SZP_NONCE, Env:SZP_PIPE, Env:SZP_INTEGRATION, Env:SZP_NO_HISTORY, Env:SZP_CLAUDE_SETTINGS -ErrorAction Ignore

# What comes before a prompt: how the last command ended, the folder, the start of the prompt.
$Global:__szp.Preamble = {
  param($ok, $code)
  $s = $Global:__szp
  $e = [char]27
  $b = [char]7
  $out = ''
  $h = Get-History -Count 1
  if (-not $s.First) {
    if ($h -and $h.Id -ne $s.LastId) {
      $exit = 0
      if ($ok -and $s.ClaudeExit) { $exit = $s.ClaudeExit }
      if (-not $ok) {
        # A PowerShell error adds to $Error; a failing program does not. Without this,
        # an old $LASTEXITCODE would be reported for a later PowerShell error.
        $psError = ($Error.Count -gt 0) -and (-not [object]::ReferenceEquals($Error[0], $s.Err))
        if (-not $psError -and $code -is [int] -and $code -ne 0) { $exit = $code } else { $exit = 1 }
      }
      $out += "$e]133;D;$exit;szp=$($s.Nonce)$b"
    } else {
      # Empty line or Ctrl+C at the prompt: nothing ran.
      $out += "$e]133;D;;szp=$($s.Nonce)$b"
    }
  }
  $s.ClaudeExit = $null
  if ($h) { $s.LastId = $h.Id }
  $s.First = $false
  $loc = $executionContext.SessionState.Path.CurrentLocation
  if ($loc.Provider.Name -eq 'FileSystem') {
    $w = 'b64:' + [Convert]::ToBase64String([Text.Encoding]::UTF8.GetBytes($loc.ProviderPath))
    $out += "$e]7717;$($s.Nonce);W;$w$b"
  }
  "$out$e]133;A;szp=$($s.Nonce)$b"
}

function Global:prompt {
  $ok = $?
  $code = $global:LASTEXITCODE
  $s = $Global:__szp
  # A prompt of the user's that calls an older copy of this one, which now calls it back.
  if ($s.Inside) { return "PS> " }
  $e = [char]27
  $b = [char]7
  $loc = $executionContext.SessionState.Path.CurrentLocation
  $before = & $s.Preamble $ok $code
  # Give the wrapped prompt the same $? and $LASTEXITCODE the user's command left.
  $global:LASTEXITCODE = $code
  if (-not $ok) { Write-Error '' -ErrorAction Ignore }
  $p = ''
  $s.Inside = $true
  try { $p = & $s.Orig } catch { $p = "PS $($loc.Path)> " } finally { $s.Inside = $false }
  $global:LASTEXITCODE = $code
  $s.Marked = $true
  "$before$p$e]133;B;szp=$($s.Nonce)$b"
}
$Global:__szp.Hook = $function:prompt

# `claude` typed by hand: the same program with every argument unchanged, plus SZPShell's settings
# for that run. Only when Claude Code is installed and the user has no function or alias of his own.
if ($Global:__szp.Claude) {
  $found = Get-Command claude -ErrorAction Ignore
  if ($found -and ($found.CommandType -eq 'Application' -or $found.CommandType -eq 'ExternalScript')) {
    function Global:claude {
      $real = @(Get-Command claude -CommandType Application -ErrorAction Ignore)[0]
      if (-not $real) { Write-Error "claude: command not found"; return }
      $extra = @('--settings', $Global:__szp.Claude)
      $first = [string]$args[0]
      if (@('update', 'doctor', 'mcp', 'agents', 'config', 'install', 'plugin', 'auth', 'setup-token') -ccontains $first) { $extra = @() }
      foreach ($a in $args) {
        if (([string]$a) -cmatch '^(--settings(=.*)?|--version|-v|--help|-h|--print|-p)$') { $extra = @() }
      }
      if ($MyInvocation.ExpectingInput) { $input | & $real.Source @extra @args } else { & $real.Source @extra @args }
      # A function reports success by itself: the prompt is told what the program said.
      $Global:__szp.ClaudeExit = $LASTEXITCODE
    }
  }
  Remove-Variable found
}

if (Get-Command PSConsoleHostReadLine -CommandType Function -ErrorAction Ignore) {
  $Global:__szp.ReadLine = $function:PSConsoleHostReadLine
  function Global:PSConsoleHostReadLine {
    $ok = $?
    $s = $Global:__szp
    # The prompt just shown did not come through ours: it was replaced outright. The new one is
    # wrapped, and the marks of this prompt are printed now.
    if (-not $s.Marked) {
      $s.Orig = $function:prompt
      Set-Item -Path Function:\global:prompt -Value $s.Hook
      [Console]::Write((& $s.Preamble $ok $global:LASTEXITCODE) + "$([char]27)]133;B;szp=$($s.Nonce)$([char]7)")
    }
    $s.Marked = $false
    # PSReadLine reads $? itself, to colour its prompt.
    if (-not $ok) { Write-Error '' -ErrorAction Ignore }
    $line = & $s.ReadLine
    $s.Err = if ($Error.Count -gt 0) { $Error[0] } else { $null }
    $e = [char]27
    $b = [char]7
    $t = 'b64:' + [Convert]::ToBase64String([Text.Encoding]::UTF8.GetBytes([string]$line))
    [Console]::Write("$e]7717;$($s.Nonce);E;$t$b$e]133;C;szp=$($s.Nonce)$b")
    $line
  }
  # The input box hands its text over a private pipe, then presses one of these chords.
  # The text is inserted as one buffer: what runs is what was shown.
  $Global:__szp.Fetch = {
    try {
      $c = New-Object System.IO.Pipes.NamedPipeClientStream('.', $Global:__szp.Pipe, [System.IO.Pipes.PipeDirection]::In)
      $c.Connect(500)
      $r = New-Object System.IO.StreamReader($c, [Text.Encoding]::UTF8)
      $r.ReadToEnd()
      $r.Dispose()
      $c.Dispose()
    } catch { }
  }
  # Inside a script-block key handler the console writes with the user's own code page (850 on a
  # French or English Windows), so the line PSReadLine draws from here would show "€ œ Ω" as "? o O"
  # although the right text runs. UTF-8 for the drawing only: the user's encoding is back before
  # the handler returns, so before the command runs.
  $Global:__szp.Draw = {
    param($edit)
    $previous = $null
    try {
      $previous = [Console]::OutputEncoding
      [Console]::OutputEncoding = New-Object System.Text.UTF8Encoding $false
    } catch { }
    try { & $edit } finally {
      if ($previous) { try { [Console]::OutputEncoding = $previous } catch { } }
    }
  }
  try {
    # Run.
    Set-PSReadLineKeyHandler -Chord 'Ctrl+Shift+F12' -ScriptBlock {
      try {
        $t = [string](& $Global:__szp.Fetch)
        if ($t.Length -gt 0) {
          & $Global:__szp.Draw {
            [Microsoft.PowerShell.PSConsoleReadLine]::RevertLine()
            [Microsoft.PowerShell.PSConsoleReadLine]::Insert($t)
          }
          [Microsoft.PowerShell.PSConsoleReadLine]::AcceptLine()
        }
      } catch { }
    }
    # Insert at the cursor without running.
    Set-PSReadLineKeyHandler -Chord 'Ctrl+Shift+F11' -ScriptBlock {
      try {
        $t = [string](& $Global:__szp.Fetch)
        if ($t.Length -gt 0) { & $Global:__szp.Draw { [Microsoft.PowerShell.PSConsoleReadLine]::Insert($t) } }
      } catch { }
    }
    [Console]::Write("$([char]27)]7717;$($Global:__szp.Nonce);F;box$([char]7)")
  } catch { }
}
