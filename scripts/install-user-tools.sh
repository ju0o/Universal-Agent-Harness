#!/usr/bin/env bash
set -euo pipefail
test "$#" -eq 0 || { test "$#" -eq 1 && test "$1" = --check; } || { echo 'Usage: install-user-tools.sh [--check]' >&2; exit 2; }
umask 077
test "$(id -u)" != 0 || { echo 'Run as the dedicated development user, not root.' >&2; exit 1; }
base="${UAH_HOME:-$HOME/.local/share/uah}"
script_root="$(cd -- "$(dirname -- "${BASH_SOURCE[0]}")" && pwd)"
python_bin="$(command -v python3)"
os="$(uname -s | tr '[:upper:]' '[:lower:]')"; arch="$(uname -m)"
case "$arch" in x86_64) arch=x64;; aarch64|arm64) arch=arm64;; *) exit 2;; esac
version=v22.23.5
node_dir="$base/toolchain/node-$version-$os-$arch"
prefix="$base/toolchain/npm"
claude_home="$base/toolchain/claude-home"
write_environment() {
  printf 'export UAH_HOME=%q\nexport PATH=%q:"$PATH"\nexport DISABLE_AUTOUPDATER=1\nexport OPENCODE_DISABLE_AUTOUPDATE=1\n' "$base" "$base/bin:$node_dir/bin:$prefix/bin:$claude_home/.local/bin"
}
# Validate all reused destinations, including env.sh, before creating or changing anything.
guard_mode=prepare; test "${1:-}" != --check || guard_mode=check
write_environment | "$python_bin" "$script_root/install-ownership.py" "$guard_mode" "$base"
test "$guard_mode" != check || exit 0
if ! test -x "$node_dir/bin/node"; then
  archive="node-$version-$os-$arch.tar.xz"
  curl --fail --location --retry 2 "https://nodejs.org/dist/$version/$archive" -o "$base/downloads/$archive"
  curl --fail --location --retry 2 "https://nodejs.org/dist/$version/SHASUMS256.txt" -o "$base/downloads/node-SHASUMS256.txt"
  expected="$(awk -v name="$archive" '$2==name {print $1}' "$base/downloads/node-SHASUMS256.txt")"
  test -n "$expected"
  actual="$(shasum -a 256 "$base/downloads/$archive" | awk '{print $1}')"
  test "$expected" = "$actual"
  tar -xJf "$base/downloads/$archive" -C "$base/toolchain"
fi
export PATH="$node_dir/bin:/usr/local/bin:/usr/bin:/bin:/usr/sbin:/sbin"
mkdir -p "$prefix"
export DISABLE_AUTOUPDATER=1
# All packages are pinned in a private prefix. No global npm prefix or shell configuration changes.
for spec in '@openai/codex@0.172.0' 'opencode-ai@1.19.6' 'pnpm@10.34.9'; do
  name="${spec%@*}"; wanted="${spec##*@}"
  current="$(node -e 'try{console.log(require(process.argv[1]).version)}catch{}' "$prefix/lib/node_modules/$name/package.json")"
  if test "$current" != "$wanted"; then npm install --prefix "$prefix" --global --no-audit --no-fund "$spec"; fi
done
# Native Claude installer gets a private HOME; existing ~/.claude and ~/.local/bin stay untouched.
mkdir -p "$claude_home"
if ! test -x "$claude_home/.local/bin/claude" || ! "$claude_home/.local/bin/claude" --version | grep -q '^2.1.331 '; then
  curl --fail --location --retry 2 https://claude.ai/install.sh -o "$base/downloads/claude-install.sh"
  HOME="$claude_home" bash "$base/downloads/claude-install.sh" 2.1.331
fi
write_environment | "$python_bin" "$script_root/install-ownership.py" write-env "$base"
. "$base/env.sh"
for cmd in node npm pnpm codex claude opencode; do printf '%s ' "$cmd"; command -v "$cmd"; "$cmd" --version; done
