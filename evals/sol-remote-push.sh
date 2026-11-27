#!/usr/bin/env bash
# Run only in a marked UAH host test directory. The prior dirty AI fixture is read, never changed.
set -euo pipefail
host="$1"; base="$2"; mode="$3"; input="$4"
case "$host:$mode" in asus:push|mac:bundle) ;; *) exit 2;; esac
case "$base" in /home/skkse12/.local/share/uah|/Users/codeit/.local/share/uah) ;; *) exit 2;; esac
source "$base/env.sh"
root="$base/tests/sol-remote-return-4d071803"
test ! -e "$root" || { echo 'test root already exists; preserve it' >&2; exit 3; }
mkdir -m 700 "$root"
old="$base/tests/native-three-3ebf3c62-b36c-49ea-9f34-4d5bbf9a63f4/workspace"
test -f "$old/.uah-test-workspace.json" && test -f "$old/app.cjs"
old_status="$(git -C "$old" status --porcelain)"
test "$old_status" = ' M app.cjs'
old_hash="$(node -e "const f=require('fs'),c=require('crypto');process.stdout.write(c.createHash('sha256').update(f.readFileSync(process.argv[1])).digest('hex'))" "$old/app.cjs")"
test "$old_hash" = '35828d4e745d14c5f0c8220524e658a852d099108cf32c276d04a6e2a24a02e3'
GIT_CONFIG_NOSYSTEM=1 GIT_CONFIG_GLOBAL=/dev/null git clone --quiet "$input" "$root/repo"
repo="$root/repo"; ref="review/remote-$host-20261127-4d071803"
git -C "$repo" checkout --quiet -b "$ref" e4ab42e43adb73670b7dbef97ddcd338d89303ae
mkdir -p "$repo/evals/fixtures"
cp "$old/app.cjs" "$repo/evals/fixtures/sol-remote-$host-app.cjs"
node -e "const a=require('assert/strict'),m=require(process.argv[1]);a.equal(m.sum(2,3),5);a.equal(m.sum(-4,-7),-11)" "$repo/evals/fixtures/sol-remote-$host-app.cjs"
git -C "$repo" diff --check
git -C "$repo" add -- "evals/fixtures/sol-remote-$host-app.cjs"
GIT_CONFIG_NOSYSTEM=1 GIT_CONFIG_GLOBAL=/dev/null git -C "$repo" -c user.name='UAH Test' -c user.email='uah-test@invalid' -c core.hooksPath=/dev/null commit --quiet --no-gpg-sign -m '원격 AI 합계 수정 결과를 합성 검증 파일로 보존'
commit="$(git -C "$repo" rev-parse HEAD)"
test "$(git -C "$repo" status --porcelain)" = ''
test "$(git -C "$repo" diff-tree --no-commit-id --name-only -r HEAD)" = "evals/fixtures/sol-remote-$host-app.cjs"
remote_sha=''
if [ "$mode" = push ]; then
  GIT_CONFIG_NOSYSTEM=1 GIT_CONFIG_GLOBAL=/dev/null GIT_TERMINAL_PROMPT=0 git -C "$repo" -c credential.helper='!gh auth git-credential' push https://github.com/ju0o/Universal-Agent-Harness.git "HEAD:refs/heads/$ref"
  remote_sha="$(GIT_CONFIG_NOSYSTEM=1 GIT_CONFIG_GLOBAL=/dev/null GIT_TERMINAL_PROMPT=0 git -C "$repo" -c credential.helper='!gh auth git-credential' ls-remote https://github.com/ju0o/Universal-Agent-Harness.git "refs/heads/$ref" | cut -f1)"
  test "$remote_sha" = "$commit"
else
  git -C "$repo" bundle create "$root/result.bundle" "refs/heads/$ref"
fi
test "$(git -C "$old" status --porcelain)" = "$old_status"
node -e "console.log(JSON.stringify({host:process.argv[1],mode:process.argv[2],commit:process.argv[3],remoteSha:process.argv[4]||null,ref:process.argv[5],oldHash:process.argv[6],originalDirtyPreserved:true,repo:process.argv[7]}))" "$host" "$mode" "$commit" "$remote_sha" "$ref" "$old_hash" "$repo"
