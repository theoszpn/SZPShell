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
}
# Set by SZPShell's own tests: nothing they run may reach the user's history file.
if ($env:SZP_NO_HISTORY) { try { Set-PSReadLineOption -HistorySaveStyle SaveNothing } catch { } }
# Programs started from this shell must not learn the nonce: they could forge markers.
Remove-Item Env:SZP_NONCE, Env:SZP_PIPE, Env:SZP_INTEGRATION, Env:SZP_NO_HISTORY -ErrorAction Ignore

function Global:prompt {
  $ok = $?
  $code = $global:LASTEXITCODE
  $s = $Global:__szp
  $e = [char]27
  $b = [char]7
  $out = ''
  $h = Get-History -Count 1
  if (-not $s.First) {
    if ($h -and $h.Id -ne $s.LastId) {
      $exit = 0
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
  if ($h) { $s.LastId = $h.Id }
  $s.First = $false
  $loc = $executionContext.SessionState.Path.CurrentLocation
  if ($loc.Provider.Name -eq 'FileSystem') {
    $w = 'b64:' + [Convert]::ToBase64String([Text.Encoding]::UTF8.GetBytes($loc.ProviderPath))
    $out += "$e]7717;$($s.Nonce);W;$w$b"
  }
  $out += "$e]133;A;szp=$($s.Nonce)$b"
  # Give the wrapped prompt the same $? and $LASTEXITCODE the user's command left.
  $global:LASTEXITCODE = $code
  if (-not $ok) { Write-Error '' -ErrorAction Ignore }
  $p = ''
  try { $p = & $s.Orig } catch { $p = "PS $($loc.Path)> " }
  $global:LASTEXITCODE = $code
  "$out$p$e]133;B;szp=$($s.Nonce)$b"
}

if (Get-Command PSConsoleHostReadLine -CommandType Function -ErrorAction Ignore) {
  $Global:__szp.ReadLine = $function:PSConsoleHostReadLine
  function Global:PSConsoleHostReadLine {
    $line = & $Global:__szp.ReadLine
    $s = $Global:__szp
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
  try {
    # Run.
    Set-PSReadLineKeyHandler -Chord 'Ctrl+Shift+F12' -ScriptBlock {
      try {
        $t = [string](& $Global:__szp.Fetch)
        if ($t.Length -gt 0) {
          [Microsoft.PowerShell.PSConsoleReadLine]::RevertLine()
          [Microsoft.PowerShell.PSConsoleReadLine]::Insert($t)
          [Microsoft.PowerShell.PSConsoleReadLine]::AcceptLine()
        }
      } catch { }
    }
    # Insert at the cursor without running.
    Set-PSReadLineKeyHandler -Chord 'Ctrl+Shift+F11' -ScriptBlock {
      try {
        $t = [string](& $Global:__szp.Fetch)
        if ($t.Length -gt 0) { [Microsoft.PowerShell.PSConsoleReadLine]::Insert($t) }
      } catch { }
    }
    [Console]::Write("$([char]27)]7717;$($Global:__szp.Nonce);F;box$([char]7)")
  } catch { }
}
