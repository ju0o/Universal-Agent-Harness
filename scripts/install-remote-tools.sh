#!/usr/bin/env bash
set -euo pipefail
test "$(id -u)" != 0
base="$HOME/.local/share/uah"
mkdir -p "$base/bin" "$base/downloads" "$base/toolchain" "$base/accounts"
chmod 700 "$base" "$base/accounts"
if test -e "$base/.uah-environment-owner"; then grep -qx 'UAH-CLI-ENV-20261127' "$base/.uah-environment-owner"; else printf '%s\n' UAH-CLI-ENV-20261127 > "$base/.uah-environment-owner"; fi
export PATH="$HOME/.local/bin:/opt/homebrew/bin:/usr/local/bin:/usr/bin:/bin:/usr/sbin:/sbin"
node --version
node -e 'const [a,b]=process.versions.node.split(".").map(Number);if(a<22||(a===22&&b<22))process.exit(1)'
prefix="$base/toolchain/npm"
for spec in '@openai/codex@0.172.0' 'opencode-ai@1.19.6' 'pnpm@10.34.9'; do
  name="${spec%@*}"; cmd="${name##*/}"; test "$cmd" != opencode-ai || cmd=opencode
  if ! command -v "$cmd" >/dev/null 2>&1 && ! test -x "$prefix/bin/$cmd"; then npm install --prefix "$prefix" --global --no-audit --no-fund "$spec"; fi
done
claude_home="$base/toolchain/claude-home"
if ! command -v claude >/dev/null 2>&1 && ! test -x "$claude_home/.local/bin/claude"; then
  mkdir -p "$claude_home"
  curl --fail --location --retry 2 https://claude.ai/install.sh -o "$base/downloads/claude-install.sh"
  HOME="$claude_home" DISABLE_AUTOUPDATER=1 bash "$base/downloads/claude-install.sh" 2.1.331
fi
printf 'export UAH_HOME=%q\nexport PATH=%q:"$PATH"\nexport DISABLE_AUTOUPDATER=1\nexport OPENCODE_DISABLE_AUTOUPDATE=1\n' "$base" "$base/bin:$prefix/bin:$claude_home/.local/bin:$HOME/.local/bin:/opt/homebrew/bin:/usr/local/bin:/usr/bin:/bin" > "$base/env.sh"
. "$base/env.sh"
for cmd in node npm pnpm codex claude opencode git gh tmux; do printf '%s ' "$cmd"; command -v "$cmd"; if test "$cmd" = tmux; then tmux -V; else "$cmd" --version; fi; done
