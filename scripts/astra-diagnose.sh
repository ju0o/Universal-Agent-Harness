#!/usr/bin/env bash
set -eu
source /home/uah/.local/share/uah/env.sh
cd /home/uah/src/uah-final-astra-81dfc8311bd5
mkdir -p .qa
trace=$(mktemp -d "$PWD/.qa/astra-trace-XXXXXX")
printf 'ASTRA_TRACE_DIRECTORY=%s\n' "$trace"
printf 'commit='; git rev-parse HEAD
export ASTRA_TRACE_OUTPUT="$trace"
export NODE_OPTIONS="--import=$PWD/scripts/astra-trace.mjs"
set +e
bash scripts/astra-focused.sh
result=$?
set -e
printf 'ASTRA_TEST_EXIT=%s\n' "$result"
python3 -c 'import glob,json,sys; print(json.dumps([json.load(open(p)) for p in sorted(glob.glob(sys.argv[1]+"/*.json"))],indent=2))' "$trace"
exit "$result"
