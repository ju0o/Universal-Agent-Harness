param(
  [string]$TargetHome = $HOME,
  [string]$HarnessDir = (Split-Path -Parent $MyInvocation.MyCommand.Path)
)

$ErrorActionPreference = 'Stop'
$bootstrap = Join-Path $HarnessDir 'bootstrap.md'
$line = "@$bootstrap"

function Remove-ImportLine($file) {
  if (-not (Test-Path -LiteralPath $file)) { return 'missing' }
  $lines = @(Get-Content -LiteralPath $file -Encoding utf8)
  $kept = @($lines | Where-Object { $_ -ne $line })
  if ($kept.Count -eq $lines.Count) { return 'not-present' }
  # Strip only the import line; everything the user added afterwards is preserved.
  # A pre-existing backup is kept as a safety copy and never auto-restored over user edits.
  Set-Content -LiteralPath $file -Value $kept -Encoding utf8
  return 'removed-line-kept-rest'
}

@(
  (Join-Path $TargetHome '.claude\CLAUDE.md'),
  (Join-Path $TargetHome '.codex\AGENTS.md'),
  (Join-Path (Join-Path $TargetHome '.config\opencode') 'AGENTS.md')
) | ForEach-Object { [pscustomobject]@{ target = $_; action = (Remove-ImportLine $_) } } | Format-Table -AutoSize | Out-String | Write-Output
