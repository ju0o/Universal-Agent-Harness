param(
  [Parameter(Mandatory=$true)][string]$Commit,
  [Parameter(Mandatory=$true)][string]$Target,
  [string]$Previous='ebfaee7035c15cbf9f267a17c8abc75ea4dd7f8e'
)
$ErrorActionPreference='Stop'
if(Test-Path -LiteralPath $Target){throw 'Target already exists; preserve existing review packages.'}
$resolvedCommit=(git rev-parse --verify "$Commit^{commit}").Trim()
if($LASTEXITCODE -ne 0 -or $resolvedCommit -notmatch '^[0-9a-f]{40}$'){throw 'Invalid commit'}
git -c core.autocrlf=false archive --format=zip --prefix=source/ --output=$Target $resolvedCommit
if($LASTEXITCODE -ne 0){throw 'git archive failed'}
$zip=[IO.Compression.ZipFile]::Open($Target,[IO.Compression.ZipArchiveMode]::Update)
try {
  $rows=@();$sanitized=@()
  foreach($entry in @($zip.Entries)) {
    if($entry.FullName.EndsWith('/')){continue}
    $name=$entry.FullName
    if($name -match '(^|/)(\.env($|\.)|auth\.json$|\.credentials\.json$|\.git/|\.qa/|node_modules/|\.harness/)'){throw "Forbidden entry: $name"}
    $stream=$entry.Open();$buffer=[IO.MemoryStream]::new();$stream.CopyTo($buffer);$stream.Dispose();$bytes=$buffer.ToArray();$buffer.Dispose()
    $original=[Convert]::ToHexString([Security.Cryptography.SHA256]::HashData($bytes)).ToLower()
    if($name -match '\.(md|json|txt|ts|mjs|ps1|cs|csproj|Config|dbml)$') {
      $content=[Text.Encoding]::UTF8.GetString($bytes)
      if($name.EndsWith('/evidence/opencode-task.json')) {
        $clean=$content -replace '(ses|msg|prt)_[A-Za-z0-9]+','$1_REDACTED_TEST_ID'
        if($clean -ne $content){
          $bytes=[Text.Encoding]::UTF8.GetBytes($clean);$entry.Delete();$entry=$zip.CreateEntry($name);$out=$entry.Open();$out.Write($bytes);$out.Dispose();$content=$clean
          $sanitized+=@{path=$name;change='synthetic session/message/part IDs only; verdict unchanged';originalSha256=$original}
        }
      }
      if($content -match '(sk-(proj|ant)-[A-Za-z0-9_-]{20,}|gh[pousr]_[A-Za-z0-9]{20,}|github_pat_[A-Za-z0-9_]{20,}|-----BEGIN (RSA |OPENSSH )?PRIVATE KEY-----|Bearer [A-Za-z0-9_.-]{20,}|eyJ[A-Za-z0-9_-]{30,}\.[A-Za-z0-9_-]{20,}\.)'){throw "Sensitive pattern: $name"}
    }
    $rows+=@{path=$name.Substring(7);bytes=$bytes.Length;sha256=[Convert]::ToHexString([Security.Cryptography.SHA256]::HashData($bytes)).ToLower()}
  }
  $reader=[IO.StreamReader]::new($zip.GetEntry('source/docs/integration/evidence/source-manifest.json').Open());$manifest=$reader.ReadToEnd()|ConvertFrom-Json;$reader.Dispose()
  foreach($expected in $manifest.files){if(-not($rows|Where-Object{$_.path -eq $expected.path -and $_.sha256 -eq $expected.sha256})){throw "Source hash mismatch: $($expected.path)"}}
  $diff=(git -c core.autocrlf=false diff --no-ext-diff $Previous $resolvedCommit -- runtime evals agents skills rules workflows memory templates AGENTS.md package.json package-lock.json tsconfig.json) -join "`n"
  if($LASTEXITCODE -ne 0){throw 'diff failed'}
  $changed=(git diff --stat $Previous $resolvedCommit) -join "`n"
  $index=@"
# 최신 독립 검토 자료 — PARTIAL_FOR_REVIEW

Source commit: $resolvedCommit
Compare: $Previous

source/docs/integration/REPORT.md와 REVIEW_REQUEST.md부터 읽으십시오.
전체 추적 소스·테스트·문서·64개 최종 TAP·실제 API/Claude/Codex 증거와 전후 PNG를 포함합니다.
source/docs/followup에는 보존된 57개 검사 시점의 결과가 있습니다.
changes/source.patch는 구현 변경, changes/stat.txt는 전체 변경 목록입니다.
package-manifest.json은 모든 반출 파일의 해시와 evidence 정제 내역을 기록합니다.
소스 manifest의 $($manifest.files.Count)개 Git blob 해시는 모두 일치했습니다.
불필요한 과거 synthetic OpenCode ID만 정제했습니다. 소스/테스트/TAP/이미지는 그대로입니다.
인증·전역 설정 원문·개인 세션·.git/.qa/.harness/node_modules는 포함하지 않습니다.
환경 비교의 Codex 설정 2개 차이는 미해결입니다. 실제 실행과 mock, API 이미지 등록과 웹 렌더링을 구분하십시오.
기존 ebfaee70 ZIP과 최초 ZIP은 별도로 보존하며 이 파일이 덮어쓰지 않습니다.
"@
  $extras=@{'PACKAGE-INDEX.md'=$index;'changes/source.patch'=$diff;'changes/stat.txt'=$changed;'package-manifest.json'=(@{commit=$resolvedCommit;previous=$Previous;sourceManifestMatches=$true;sanitizedEvidence=$sanitized;files=$rows}|ConvertTo-Json -Depth 8)}
  foreach($name in $extras.Keys){$entry=$zip.CreateEntry($name);$writer=[IO.StreamWriter]::new($entry.Open(),[Text.UTF8Encoding]::new($false));$writer.Write($extras[$name]);$writer.Dispose()}
} finally {$zip.Dispose()}
[ordered]@{commit=$resolvedCommit;path=[IO.Path]::GetFullPath($Target);bytes=(Get-Item -LiteralPath $Target).Length;sha256=(Get-FileHash -LiteralPath $Target).Hash;sourceHashesMatched=$manifest.files.Count;credentialPatternScan='no matches';sanitizedEvidence=$sanitized}|ConvertTo-Json -Depth 6
