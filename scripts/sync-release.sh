#!/usr/bin/env bash
set -euo pipefail
bundle="${1:?local bundle path}"; sha="${2:?full commit SHA}"
[[ "$sha" =~ ^[0-9a-f]{40}$ ]]
base="$HOME/.local/share/uah"
grep -qx UAH-CLI-ENV-20261127 "$base/.uah-environment-owner"
. "$base/env.sh"
release="$base/releases/$sha"
mkdir -p "$base/releases"
if ! test -d "$release"; then git clone --quiet "$bundle" "$release"; fi
test -z "$(git -C "$release" status --porcelain)"
git -C "$release" checkout --detach "$sha" --quiet
cd "$release"
npm ci --ignore-scripts --no-audit --no-fund
npm run build
bash scripts/link-harness.sh "$release"
printf '{"commit":"%s","node":"%s","os":"%s"}\n' "$(git rev-parse HEAD)" "$(node --version)" "$(uname -s)"
