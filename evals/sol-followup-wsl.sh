#!/usr/bin/env bash
# Isolated MainPC WSL targeted verification of the pushed Sol branch.
set -euo pipefail
unset GIT_DIR GIT_WORK_TREE GIT_COMMON_DIR GIT_INDEX_FILE
source /home/uah/.local/share/uah/env.sh
cd /home/uah
export GH_CONFIG_DIR=/home/uah/.local/share/uah/accounts/profiles/github/github-personal/github
export GH_PROMPT_DISABLED=1
root=/home/uah/.local/share/uah/tests/sol-gh-followup-b2001a568bdf
test ! -e "$root" || { echo 'test root already exists; preserve it' >&2; exit 3; }
mkdir -m 700 "$root"
GIT_TERMINAL_PROMPT=0 git -c credential.helper='!gh auth git-credential' clone --quiet --single-branch --branch ju0o/uah-final-sol-20261127 https://github.com/ju0o/Universal-Agent-Harness.git "$root/repo"
repo="$root/repo"
sha="$(git -C "$repo" rev-parse HEAD)"
test "$sha" = 865f8401f65b98135540a947f596d102b3ab1bf8
npm --prefix "$repo" ci --ignore-scripts --silent >"$root/npm-ci.txt" 2>&1
npm --prefix "$repo" run build >"$root/build.txt" 2>&1
node --test "$repo/dist/evals/github-decisions.test.js" >"$root/github-decisions.txt" 2>&1
test "$(git -C "$repo" status --porcelain)" = ''
node -e "console.log(JSON.stringify({kind:'PUSHED_SOL_WSL_TARGETED',sha:process.argv[1],repo:process.argv[2],clean:true,modelCalls:0}))" "$sha" "$repo"
