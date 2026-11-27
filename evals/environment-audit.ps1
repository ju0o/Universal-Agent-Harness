param([ValidateSet('before','after')][string]$Phase = 'before', [string]$EvidenceDirectory, [string]$PrivateDirectory, [string]$BaselineFile)
$ErrorActionPreference = 'Stop'
$repoRoot = Split-Path -Parent $PSScriptRoot
$evidenceRoot = if ($EvidenceDirectory) { [IO.Path]::GetFullPath($EvidenceDirectory) } else { Join-Path $repoRoot 'docs/evidence' }
$privateRoot = if ($PrivateDirectory) { [IO.Path]::GetFullPath($PrivateDirectory) } else { Join-Path $repoRoot '.qa' }
New-Item -ItemType Directory -Path $evidenceRoot,$privateRoot -Force | Out-Null
$targets = [ordered]@{
  user_policy = 'C:\Users\user\AGENTS.md'
  claude_policy = 'C:\Users\user\.claude\CLAUDE.md'
  codex_config = 'C:\Users\user\.codex\config.toml'
  claude_settings = 'C:\Users\user\.claude\settings.json'
  claude_local_settings = 'C:\Users\user\.claude\settings.local.json'
  opencode_config = 'C:\Users\user\.config\opencode\opencode.jsonc'
  opencode_policy = 'C:\Users\user\.config\opencode\AGENTS.md'
}
if ($env:CODEX_HOME) { $targets.runtime_codex_config = Join-Path $env:CODEX_HOME 'config.toml' }
$trees = [ordered]@{
  common_skills = 'C:\Users\user\.agents\skills'
  claude_hooks = 'C:\Users\user\.claude\hooks'
  claude_agents = 'C:\Users\user\.claude\agents'
  codex_rules = 'C:\Users\user\.codex\rules'
}
$snapshot = [ordered]@{}
foreach ($entry in $targets.GetEnumerator()) {
  $snapshot[$entry.Key] = if (Test-Path -LiteralPath $entry.Value) { (Get-FileHash -LiteralPath $entry.Value -Algorithm SHA256).Hash } else { 'ABSENT' }
}
foreach ($entry in $trees.GetEnumerator()) {
  $rows = @()
  if (Test-Path -LiteralPath $entry.Value) {
    $rows = @(Get-ChildItem -LiteralPath $entry.Value -File -Recurse | Sort-Object FullName | ForEach-Object { $_.FullName.Substring($entry.Value.Length) + ':' + (Get-FileHash -LiteralPath $_.FullName -Algorithm SHA256).Hash })
  }
  $bytes = [Text.Encoding]::UTF8.GetBytes(($rows -join "`n"))
  $snapshot[$entry.Key] = @{ count=$rows.Count; sha256=[Convert]::ToHexString([Security.Cryptography.SHA256]::HashData($bytes)) }
}
$snapshot | ConvertTo-Json -Depth 5 | Set-Content -LiteralPath (Join-Path $privateRoot "environment-$Phase.json")
if ($Phase -eq 'after') {
  $beforePath = if ($BaselineFile) { $BaselineFile } else { Join-Path $privateRoot 'environment-before.json' }
  $before = Get-Content -LiteralPath $beforePath -Raw | ConvertFrom-Json -AsHashtable
  # Hashtable property order is not content. Compare both directory count and digest.
  $comparison = foreach ($key in $snapshot.Keys) {
    $currentValue = $snapshot[$key]
    $beforeValue = $before[$key]
    $unchanged = if ($currentValue -is [System.Collections.IDictionary]) {
      ($beforeValue -is [System.Collections.IDictionary]) -and ($currentValue.count -eq $beforeValue.count) -and ($currentValue.sha256 -eq $beforeValue.sha256)
    } else { $currentValue -eq $beforeValue }
    [pscustomobject]@{ category=$key; unchanged=$unchanged }
  }
  [pscustomobject]@{ capturedAt=(Get-Date).ToUniversalTime().ToString('o'); scope='Selected configuration files and skills/hooks/agents/rules trees; content not exported; baseline after read-only discovery'; comparison=@($comparison); allUnchanged=(@($comparison|Where-Object {-not $_.unchanged}).Count -eq 0) } | ConvertTo-Json -Depth 6 | Set-Content -LiteralPath (Join-Path $evidenceRoot 'environment-comparison.json')
  $comparison | Format-Table
} else { Write-Output "Baseline captured: $($snapshot.Count) categories; no config contents exported." }
