param(
  [string]$TargetHome = $HOME,
  [string]$HarnessDir = (Split-Path -Parent $MyInvocation.MyCommand.Path)
)

$ErrorActionPreference = 'Stop'
$bootstrap = Join-Path $HarnessDir 'bootstrap.md'
if (-not (Test-Path -LiteralPath $bootstrap)) { throw "bootstrap not found: $bootstrap" }

function Add-ImportLine($file, $line) {
  if (-not (Test-Path -LiteralPath $file)) {
    New-Item -ItemType File -Path $file -Force | Out-Null
    Set-Content -LiteralPath $file -Value "$line`r`n" -Encoding utf8
    return 'created'
  }
  $content = Get-Content -LiteralPath $file -Raw -Encoding utf8
  if ($content -match [regex]::Escape($line)) { return 'already-present' }
  Copy-Item -LiteralPath $file -Destination "$file.uah-backup-$(Get-Date -Format 'yyyyMMddHHmmss')" -Force
  Add-Content -LiteralPath $file -Value "`r`n$line" -Encoding utf8
  return 'appended'
}

$results = @()
$results += [pscustomobject]@{ target = Join-Path $TargetHome '.claude\CLAUDE.md'; action = (Add-ImportLine (Join-Path $TargetHome '.claude\CLAUDE.md') "@$bootstrap") }
$results += [pscustomobject]@{ target = Join-Path $TargetHome '.codex\AGENTS.md'; action = (Add-ImportLine (Join-Path $TargetHome '.codex\AGENTS.md') "@$bootstrap") }
$results += [pscustomobject]@{ target = Join-Path (Join-Path $TargetHome '.config\opencode') 'AGENTS.md'; action = (Add-ImportLine (Join-Path (Join-Path $TargetHome '.config\opencode') 'AGENTS.md') "@$bootstrap") }
$results | Format-Table -AutoSize | Out-String | Write-Output
