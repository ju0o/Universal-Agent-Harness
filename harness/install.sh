#!/bin/sh
set -eu
TARGET_HOME="${1:---target-home}"
HARNESS_DIR="$(CDPATH= cd -- "$(dirname -- "$0")" && pwd)"
BOOTSTRAP="$HARNESS_DIR/bootstrap.md"
if [ "$1" = "--target-home" ]; then TARGET_HOME="$2"; fi
if [ ! -f "$BOOTSTRAP" ]; then echo "bootstrap not found: $BOOTSTRAP" >&2; exit 1; fi
add_line() {
  file="$1"; line="$2"
  if [ ! -f "$file" ]; then mkdir -p "$(dirname "$file")"; printf '%s\n' "$line" > "$file"; echo "created $file"; return; fi
  if grep -Fq "$line" "$file"; then echo "already-present $file"; return; fi
  cp "$file" "$file.uah-backup-$(date +%Y%m%d%H%M%S)"
  printf '\n%s\n' "$line" >> "$file"
  echo "appended $file"
}
add_line "$TARGET_HOME/.claude/CLAUDE.md" "@$BOOTSTRAP"
add_line "$TARGET_HOME/.codex/AGENTS.md" "@$BOOTSTRAP"
add_line "$TARGET_HOME/.config/opencode/AGENTS.md" "@$BOOTSTRAP"
