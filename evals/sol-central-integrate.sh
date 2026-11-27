#!/usr/bin/env bash
# Main UAH WSL: fetch actual ASUS push and Mac bundle into a new isolated integration clone.
set -euo pipefail
unset GIT_DIR GIT_WORK_TREE GIT_COMMON_DIR GIT_INDEX_FILE
source /home/uah/.local/share/uah/env.sh
cd /home/uah
export GH_CONFIG_DIR=/home/uah/.local/share/uah/accounts/profiles/github/github-personal/github
export GH_PROMPT_DISABLED=1
root=/home/uah/.local/share/uah/tests/sol-central-4d071803-r4
test ! -e "$root" || { echo 'central test root already exists; preserve it' >&2; exit 3; }
mkdir -m 700 "$root"
git clone --quiet "$1" "$root/repo"
repo="$root/repo"
git -C "$repo" checkout --quiet -b review/integration-sol-20261127-4d071803 e4ab42e43adb73670b7dbef97ddcd338d89303ae
test "$(git -C "$repo" status --porcelain)" = ''
ref=refs/heads/review/remote-asus-20261127-4d071803
remote_sha="$(GIT_TERMINAL_PROMPT=0 git -c credential.helper='!gh auth git-credential' ls-remote https://github.com/ju0o/Universal-Agent-Harness.git "$ref" | cut -f1)"
test "$remote_sha" = e8602a66d93483da8305a6891ee5c82eacd350b9
GIT_TERMINAL_PROMPT=0 git -C "$repo" -c credential.helper='!gh auth git-credential' fetch --quiet https://github.com/ju0o/Universal-Agent-Harness.git "$ref"
test "$(git -C "$repo" rev-parse FETCH_HEAD)" = "$remote_sha"
GIT_CONFIG_NOSYSTEM=1 GIT_CONFIG_GLOBAL=/dev/null git -C "$repo" -c user.name='UAH Test' -c user.email='uah-test@invalid' -c core.hooksPath=/dev/null cherry-pick --quiet --no-gpg-sign "$remote_sha"
git -C "$repo" fetch --quiet "$2" refs/heads/review/remote-mac-20261127-4d071803
mac_sha="$(git -C "$repo" rev-parse FETCH_HEAD)"
test "$mac_sha" = 42ff0436869506d935f670f2bcca4b939473b620
GIT_CONFIG_NOSYSTEM=1 GIT_CONFIG_GLOBAL=/dev/null git -C "$repo" -c user.name='UAH Test' -c user.email='uah-test@invalid' -c core.hooksPath=/dev/null cherry-pick --quiet --no-gpg-sign "$mac_sha"
for host in asus mac; do
  node -e "const a=require('assert/strict'),m=require(process.argv[1]);a.equal(m.sum(2,3),5);a.equal(m.sum(-4,-7),-11)" "$repo/evals/fixtures/sol-remote-$host-app.cjs"
done
npm --prefix "$repo" ci --ignore-scripts --silent >"$root/npm-ci.txt" 2>&1
npm --prefix "$repo" run build >"$root/build.txt" 2>&1
node --test "$repo/dist/evals/github-decisions.test.js" "$repo/dist/evals/remote-worker.test.js" >"$root/targeted-tests.txt" 2>&1
test "$(git -C "$repo" status --porcelain)" = ''
integration_sha="$(git -C "$repo" rev-parse HEAD)"
node -e "console.log(JSON.stringify({kind:'ACTUAL_ASUS_PUSH_FETCH_MAC_BUNDLE_ISOLATED_INTEGRATION',asusRemoteSha:process.argv[1],macBundleSha:process.argv[2],integrationSha:process.argv[3],repo:process.argv[4],clean:true,modelCalls:0}))" "$remote_sha" "$mac_sha" "$integration_sha" "$repo"
