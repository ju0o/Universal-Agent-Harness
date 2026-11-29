param(
  [string]$TargetHome = "",
  [string]$ProjectDir = "",
  [string]$HarnessDir = (Split-Path -Parent $MyInvocation.MyCommand.Path)
)

$ErrorActionPreference = 'Stop'
$bootstrap = Join-Path $HarnessDir 'bootstrap.md'
if (-not (Test-Path -LiteralPath $bootstrap)) { throw "bootstrap not found: $bootstrap" }
$version = ((Get-Content -LiteralPath $bootstrap -Encoding utf8 | Where-Object { $_ -match '^UAH-BOOTSTRAP-VERSION:\s*(.+)$' } | Select-Object -First 1) -replace '^UAH-BOOTSTRAP-VERSION:\s*','').Trim()
if (-not $version) { throw "bootstrap version marker missing" }

function Add-ImportLine($file, $line) {
  if (-not (Test-Path -LiteralPath $file)) {
    $parent = Split-Path -Parent $file
    if ($parent -and (-not (Test-Path -LiteralPath $parent))) { New-Item -ItemType Directory -Path $parent -Force | Out-Null }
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

if ($ProjectDir -ne "") {
  # Project-local bundle: relative import, no HOME modification, same-dir reads allowed.
  $proj = (Resolve-Path -LiteralPath $ProjectDir).Path
  $uah = Join-Path $proj '.uah'
  $created = @()
  foreach ($d in @($uah, (Join-Path $uah 'tools'), (Join-Path $uah 'memory'))) {
    if (-not (Test-Path -LiteralPath $d)) { New-Item -ItemType Directory -Path $d | Out-Null; $created += $d }
  }
  Copy-Item -LiteralPath $bootstrap -Destination (Join-Path $uah 'bootstrap.md') -Force
  Copy-Item -LiteralPath (Join-Path $HarnessDir 'tools\search-memory.mjs') -Destination (Join-Path $uah 'tools\search-memory.mjs') -Force
  Copy-Item -LiteralPath (Join-Path $HarnessDir 'memory\_index.json') -Destination (Join-Path $uah 'memory\_index.json') -Force
  Copy-Item -LiteralPath (Join-Path $HarnessDir 'memory\README.md') -Destination (Join-Path $uah 'memory\README.md') -Force
  if (-not (Test-Path -LiteralPath (Join-Path $uah 'memory\records'))) { New-Item -ItemType Directory -Path (Join-Path $uah 'memory\records') | Out-Null }
  foreach ($f in Get-ChildItem -LiteralPath (Join-Path $HarnessDir 'memory\records') -File) {
    Copy-Item -LiteralPath $f.FullName -Destination (Join-Path $uah 'memory\records') -Force
  }
  $verObj = @{ version = $version; source = $HarnessDir; at = (Get-Date).ToString('o') } | ConvertTo-Json
  Set-Content -LiteralPath (Join-Path $uah 'version.json') -Value $verObj -Encoding utf8
  $receipt = @{ mode = 'project'; project = $proj; version = $version; at = (Get-Date).ToString('o'); entries = @(); createdBundle = $true }
  # Entry = import + trigger. Both lines are harness-installed direction
  # (no task hints); test prompts stay generic goals.
  $lines = @('@.uah/bootstrap.md', '작업 시작 시 .uah/bootstrap.md의 기억 활용 규약을 먼저 따른다.')
  foreach ($entry in @('AGENTS.md', 'CLAUDE.md')) {
    $file = Join-Path $proj $entry
    foreach ($line in $lines) {
      $action = Add-ImportLine $file $line
      $receipt.entries += @{ file = $file; line = $line; action = $action }
    }
  }
  $receipt | ConvertTo-Json -Depth 4 | Set-Content -LiteralPath (Join-Path $uah 'install.json') -Encoding utf8
  $receipt.entries | Format-Table -AutoSize | Out-String | Write-Output
  "bundle: $uah (version $version)"
} elseif ($TargetHome -ne "") {
  $results = @()
  $results += [pscustomobject]@{ target = Join-Path $TargetHome '.claude\CLAUDE.md'; action = (Add-ImportLine (Join-Path $TargetHome '.claude\CLAUDE.md') "@$bootstrap") }
  $results += [pscustomobject]@{ target = Join-Path $TargetHome '.codex\AGENTS.md'; action = (Add-ImportLine (Join-Path $TargetHome '.codex\AGENTS.md') "@$bootstrap") }
  $results += [pscustomobject]@{ target = Join-Path (Join-Path $TargetHome '.config\opencode') 'AGENTS.md'; action = (Add-ImportLine (Join-Path (Join-Path $TargetHome '.config\opencode') 'AGENTS.md') "@$bootstrap") }
  $results | Format-Table -AutoSize | Out-String | Write-Output
} else {
  throw "specify -ProjectDir (recommended, isolated) or -TargetHome (modifies user HOME)"
}
