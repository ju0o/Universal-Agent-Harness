param(
  [string]$TargetHome = "",
  [string]$ProjectDir = "",
  [string]$HarnessDir = (Split-Path -Parent $MyInvocation.MyCommand.Path)
)

$ErrorActionPreference = 'Stop'
$bootstrap = Join-Path $HarnessDir 'bootstrap.md'
$homeLine = "@$bootstrap"
$projLine = '@.uah/bootstrap.md'

function Remove-ImportLine($file, $line) {
  if (-not (Test-Path -LiteralPath $file)) { return 'missing' }
  $lines = @(Get-Content -LiteralPath $file -Encoding utf8)
  $kept = @($lines | Where-Object { $_ -ne $line })
  if ($kept.Count -eq $lines.Count) { return 'not-present' }
  # Strip only the import line; everything the user added afterwards is preserved.
  Set-Content -LiteralPath $file -Value $kept -Encoding utf8
  return 'removed-line-kept-rest'
}

if ($ProjectDir -ne "") {
  $proj = (Resolve-Path -LiteralPath $ProjectDir).Path
  $uah = Join-Path $proj '.uah'
  $projLines = @('@.uah/bootstrap.md', '작업 시작 시 .uah/bootstrap.md의 기억 활용 규약을 먼저 따른다.')
  foreach ($entry in @('AGENTS.md', 'CLAUDE.md')) {
    $file = Join-Path $proj $entry
    foreach ($pl in $projLines) { [pscustomobject]@{ target = $file; action = (Remove-ImportLine $file $pl) } }
  }
  # Remove the bundle only if its tracked files are unchanged since install.
  $receipt = Join-Path $uah 'install.json'
  if (Test-Path -LiteralPath $receipt) {
    $tracked = @('bootstrap.md', 'tools\search-memory.mjs', 'memory\_index.json', 'version.json', 'install.json')
    $changed = @()
    foreach ($t in $tracked) {
      $src = switch -Wildcard ($t) {
        'bootstrap.md' { $bootstrap }
        'tools*' { Join-Path $HarnessDir ($t -replace '^tools\\','tools\') }
        'memory*' { Join-Path $HarnessDir ($t -replace '^memory\\','memory\') }
        default { $null }
      }
      $dst = Join-Path $uah $t
      if ((Test-Path -LiteralPath $dst) -and $src -and (Test-Path -LiteralPath $src)) {
        $a = (Get-FileHash -LiteralPath $dst -Algorithm SHA256).Hash
        $b = (Get-FileHash -LiteralPath $src -Algorithm SHA256).Hash
        if ($a -ne $b) { $changed += $t }
      }
    }
    # version.json/install.json are install-generated; only sources matter.
    $changed = @($changed | Where-Object { $_ -notmatch '^(version|install)\.json$' })
    if ($changed.Count -eq 0) {
      Remove-Item -LiteralPath $uah -Recurse -Force
      "bundle removed: $uah"
    } else {
      "bundle kept (user/agent modified): $uah -- changed: $($changed -join ', ')"
    }
  } else {
    "no receipt; entry lines stripped, bundle left in place: $uah"
  }
} elseif ($TargetHome -ne "") {
  @(
    (Join-Path $TargetHome '.claude\CLAUDE.md'),
    (Join-Path $TargetHome '.codex\AGENTS.md'),
    (Join-Path (Join-Path $TargetHome '.config\opencode') 'AGENTS.md')
  ) | ForEach-Object { [pscustomobject]@{ target = $_; action = (Remove-ImportLine $_ $homeLine) } } | Format-Table -AutoSize | Out-String | Write-Output
} else {
  throw "specify -ProjectDir or -TargetHome"
}
