param(
  [string]$TargetHome = $HOME,
  [string]$HarnessDir = (Split-Path -Parent $MyInvocation.MyCommand.Path)
)

$ErrorActionPreference = 'Stop'
$bootstrap = Join-Path $HarnessDir 'bootstrap.md'
$line = "@$bootstrap"

function Remove-ImportLine($file) {
  if (-not (Test-Path -LiteralPath $file)) { return 'missing' }
  $content = Get-Content -LiteralPath $file -Raw -Encoding utf8
  if ($content -notmatch [regex]::Escape($line)) { return 'not-present' }
  $backup = Get-ChildItem -LiteralPath (Split-Path -Parent $file) -Filter "$(Split-Path -Leaf $file).uah-backup-*" | Sort-Object Name -Descending | Select-Object -First 1
  if ($backup) {
    Copy-Item -LiteralPath $backup.FullName -Destination $file -Force
    return "restored-from-backup:$($backup.Name)"
  }
  $updated = $content -replace [regex]::Escape("`r`n$line"), '' -replace [regex]::Escape($line), ''
  Set-Content -LiteralPath $file -Value $updated.TrimEnd() -Encoding utf8
  return 'removed'
}

@(
  (Join-Path $TargetHome '.claude\CLAUDE.md'),
  (Join-Path $TargetHome '.codex\AGENTS.md'),
  (Join-Path (Join-Path $TargetHome '.config\opencode') 'AGENTS.md')
) | ForEach-Object { [pscustomobject]@{ target = $_; action = (Remove-ImportLine $_) } } | Format-Table -AutoSize | Out-String | Write-Output
