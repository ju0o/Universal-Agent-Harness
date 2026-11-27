#!/usr/bin/env bash
set -eu
source /home/uah/.local/share/uah/env.sh
cd /home/uah/src/uah-final-astra-81dfc8311bd5
printf 'commit='; git rev-parse HEAD
printf 'uptime='; cat /proc/uptime
node --test --test-concurrency=1 --test-name-pattern='independent OS processes|missing heartbeat|callback ignoring abort|decision waiting has' dist/evals/accounts.test.js dist/evals/remote-worker.test.js dist/evals/stabilization.test.js
